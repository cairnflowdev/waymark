import crypto from "node:crypto";
import {
  fetchHandler,
  service,
  TerminalError,
  workflow,
  type Context,
  type ServiceContext,
} from "@cairnflow/sdk/fetch";
import { getCairnConfig } from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface SagaStepLog {
  readonly step: string;
  readonly status: "ok" | "failed" | "compensated";
  readonly detail: string;
}

export interface PublishWorkflowInput {
  readonly briefId: string;
  readonly workspaceId: string;
  readonly slug: string;
  readonly version: number;
  readonly title: string;
  readonly notifyWebhookUrl?: string;
  readonly simulateFail?: boolean;
  readonly snapshot: {
    readonly slug: string;
    readonly version: number;
    readonly title: string;
    readonly summary: string;
    readonly markdown: string;
    readonly chatId: string;
    readonly invocationId: string;
    readonly artifacts: ReadonlyArray<{
      readonly invocationId: string;
      readonly url: string;
      readonly title: string;
      readonly markdown?: { sha256: string; size: number; contentType: string };
      readonly visual?: { sha256: string; size: number; contentType: string };
    }>;
    readonly killCount: number;
    readonly radarSchedule?: string;
    readonly publishedAtIso: string;
  };
}

export interface PublishWorkflowResult {
  readonly status: "published" | "rolled_back" | "running";
  readonly slug: string;
  readonly version: number;
  readonly reason?: string;
  readonly steps: SagaStepLog[];
}

async function deliverSignedWebhook(
  url: string,
  payload: { slug: string; title: string; version: number; simulateFail?: boolean },
): Promise<{ delivered: boolean; statusCode: number }> {
  if (payload.simulateFail) {
    throw new TerminalError(
      "Downstream webhook returned HTTP 400 Bad Request (simulated Saga rollback test)",
      400,
    );
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new TerminalError(`Invalid webhook URL: ${url}`, 400);
  }
  if (parsed.protocol !== "https:") {
    throw new TerminalError("Webhook URL must use https://", 400);
  }

  const body = JSON.stringify({
    event: "waymark.brief.published",
    slug: payload.slug,
    title: payload.title,
    version: payload.version,
  });
  const sig = crypto
    .createHmac("sha256", getCairnConfig().clusterSecret)
    .update(body)
    .digest("hex");

  const res = await fetch(parsed.href, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-waymark-signature-256": `sha256=${sig}`,
    },
    body,
    signal: AbortSignal.timeout(6000),
  });

  if (res.status >= 400 && res.status < 500) {
    throw new TerminalError(`Webhook rejected payload with HTTP ${res.status}`, res.status);
  }
  if (!res.ok) {
    throw new Error(`Transient webhook HTTP ${res.status}`);
  }
  return { delivered: true, statusCode: res.status };
}

/**
 * PublishWorkflow — Durable Saga running on Next.js / Vercel `fetchHandler` (REQUEST_RESPONSE).
 * Demonstrates 3-step Saga orchestration across Virtual Objects with automatic reverse compensation
 * on TerminalError.
 */
const publishWorkflow = workflow(
  "PublishWorkflow",
  {
    async run(ctx: Context, input: PublishWorkflowInput): Promise<PublishWorkflowResult> {
      const steps: SagaStepLog[] = [];
      const compensations: Array<{ name: string; undo: () => Promise<void> }> = [];

      const record = (step: string, status: SagaStepLog["status"], detail: string) => {
        steps.push({ step, status, detail });
        ctx.set("steps", [...steps]);
      };

      try {
        // Step 1: Reserve workspace publish quota atomically on Virtual Object
        const quota = await ctx.call<{ used: number; limit: number }>(
          "WorkspaceQuota",
          "reservePublish",
          { briefId: input.briefId },
          { key: input.workspaceId },
        );
        record("WorkspaceQuota.reservePublish", "ok", `Reserved slot (${quota.used}/${quota.limit})`);
        compensations.push({
          name: "WorkspaceQuota.releasePublish",
          undo: async () => {
            await ctx.call(
              "WorkspaceQuota",
              "releasePublish",
              { briefId: input.briefId },
              { key: input.workspaceId },
            );
          },
        });

        // Step 2: Persist immutable public brief snapshot + update BriefDirectory
        const pub = await ctx.call<{ slug: string; version: number }>(
          "PublicBriefs",
          "publishVersion",
          input.snapshot,
          { key: input.slug },
        );
        record("PublicBriefs.publishVersion", "ok", `Published /brief/${pub.slug} (v${pub.version})`);
        compensations.push({
          name: "PublicBriefs.unpublishVersion",
          undo: async () => {
            await ctx.call(
              "PublicBriefs",
              "unpublishVersion",
              { version: pub.version },
              { key: input.slug },
            );
          },
        });

        // Step 3: Optional downstream webhook (or simulated 400 TerminalError for live rollback test)
        if (input.simulateFail || input.notifyWebhookUrl) {
          const wh = await ctx.run("deliver-webhook", () =>
            deliverSignedWebhook(input.notifyWebhookUrl || "https://example.invalid/webhook", {
              slug: pub.slug,
              title: input.title,
              version: pub.version,
              simulateFail: input.simulateFail,
            }),
          );
          record("deliver-webhook", "ok", `Delivered signed webhook (HTTP ${wh.statusCode})`);
        }

        const finalResult: PublishWorkflowResult = {
          status: "published",
          slug: pub.slug,
          version: pub.version,
          steps,
        };
        ctx.set("result", finalResult);
        return finalResult;
      } catch (err) {
        if (err instanceof TerminalError) {
          record("deliver-webhook", "failed", `TerminalError (${err.code}): ${err.message}`);
          for (const comp of [...compensations].reverse()) {
            await comp.undo();
            record(`undo:${comp.name}`, "compensated", "Compensated cleanly");
          }
          const rolledBack: PublishWorkflowResult = {
            status: "rolled_back",
            slug: input.slug,
            version: input.version,
            reason: err.message,
            steps,
          };
          ctx.set("result", rolledBack);
        }
        throw err;
      }
    },

    async getStatus(ctx: Context): Promise<PublishWorkflowResult> {
      const result = await ctx.get<PublishWorkflowResult>("result");
      if (result) return result;
      const steps = (await ctx.get<SagaStepLog[]>("steps")) ?? [];
      return { status: "running", slug: ctx.key, version: 1, steps };
    },
  },
  {
    options: {
      retryPolicy: { maxAttempts: 3, onMaxAttempts: "KILL" },
      trace: "runtime",
    },
  },
);

/**
 * WebhookIngress — Plain Service on Next.js / Vercel `fetchHandler` (REQUEST_RESPONSE).
 * Accepts GitHub Release / generic webhooks (deduplicated via Idempotency-Key) and fires a radar tick.
 */
const webhookIngress = service(
  "WebhookIngress",
  {
    async receive(
      ctx: ServiceContext,
      payload: { briefId: string; event?: string; ref?: string; simulateChange?: boolean },
    ) {
      if (!payload.briefId || !/^[a-zA-Z0-9_-]{3,80}$/.test(payload.briefId)) {
        throw new TerminalError("Invalid briefId in webhook payload", 400);
      }
      ctx.log.info("webhook-ingress", {
        briefId: payload.briefId,
        event: payload.event ?? "generic",
        ref: payload.ref ?? "",
      });
      ctx.send(
        "BriefRadar",
        "tick",
        {
          source: `webhook:${payload.event ?? "release"}`,
          simulateChange: payload.simulateChange ?? true,
          reason: payload.ref,
        },
        { key: payload.briefId },
      );
      return { accepted: true, briefId: payload.briefId, triggered: "BriefRadar.tick" };
    },
  },
  {
    type: "SERVICE",
    options: { trace: "runtime" },
  },
);

let cachedHandler: ((req: Request) => Promise<Response>) | null = null;
let cachedKid = "";

function getHandler() {
  const cfg = getCairnConfig();
  if (!cachedHandler || cachedKid !== cfg.identityKid) {
    cachedKid = cfg.identityKid;
    const hosts = [
      "host.docker.internal:3000",
      "localhost:3000",
      "127.0.0.1:3000",
      ...(process.env.VERCEL_PUBLIC_HOST ? [process.env.VERCEL_PUBLIC_HOST] : []),
    ];
    cachedHandler = fetchHandler({
      services: [publishWorkflow, webhookIngress],
      basePath: "/api/cairn",
      ...(cfg.identityKid ? { identityKeys: [cfg.identityKid], identityHosts: hosts } : {}),
    });
  }
  return cachedHandler;
}

export async function GET(req: Request) {
  return getHandler()(req);
}

export async function POST(req: Request) {
  return getHandler()(req);
}
