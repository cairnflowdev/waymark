import { fetchCairnResilient, getChaosState, rowsToObjects, runCairnSql } from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function slugify(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 64) || `brief-${Date.now().toString(36)}`
  );
}

async function invokeCairnJson(
  path: string,
  body: unknown,
): Promise<{ ok: boolean; status: number; id?: string; output?: unknown; raw?: unknown }> {
  const { response } = await fetchCairnResilient(path, {
    method: "POST",
    role: "invoke",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    timeoutMs: 25_000,
  });
  const text = await response.text();
  let parsed: Record<string, unknown> = {};
  try {
    parsed = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    parsed = { error: text };
  }
  let output: unknown = undefined;
  if (typeof parsed.output === "string") {
    try {
      output = JSON.parse(parsed.output);
    } catch {
      output = parsed.output;
    }
  }
  return {
    ok: response.ok,
    status: response.status,
    id: typeof parsed.id === "string" ? parsed.id : undefined,
    output,
    raw: parsed,
  };
}

export async function POST(req: Request) {
  let body: {
    chatId?: string;
    slug?: string;
    title?: string;
    summary?: string;
    markdown?: string;
    artifacts?: unknown[];
    notifyWebhookUrl?: string;
    simulateFail?: boolean;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const chatId = (body.chatId ?? "").trim();
  const title = (body.title ?? "Waymark Research Brief").trim().slice(0, 140);
  const markdown = (body.markdown ?? "").trim();
  if (!chatId || !markdown) {
    return Response.json({ error: "chatId and markdown content are required" }, { status: 400 });
  }

  const slug = slugify(body.slug?.trim() || title);
  const summary =
    (body.summary ?? "").trim() ||
    markdown
      .replace(/^#+\s*/gm, "")
      .replace(/[*_`[\]()]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 220);

  // Look up latest ResearchChat/send invocation id for trace attribution
  let invocationId = "";
  try {
    const invRes = await runCairnSql(
      `SELECT id FROM sys_invocation WHERE service = 'ResearchChat' AND handler = 'send' AND key = $1 ORDER BY created_at DESC LIMIT 1`,
      [chatId],
    );
    const rows = rowsToObjects(invRes);
    if (typeof rows[0]?.id === "string") invocationId = rows[0].id;
  } catch {
    // optional
  }

  // Check existing version for this slug
  let nextVersion = 1;
  try {
    const existing = await invokeCairnJson(
      `/invoke/PublicBriefs/get?key=${encodeURIComponent(slug)}`,
      {},
    );
    const latest = (existing.output as { latest?: { version?: number } | null } | undefined)?.latest;
    if (latest?.version) nextVersion = latest.version + 1;
  } catch {
    // first version
  }

  const workflowKey = `${slug}-v${nextVersion}-${Date.now().toString(36)}`;
  const briefId = `${slug}-v${nextVersion}`;
  const chaos = getChaosState();

  const wfInput = {
    briefId,
    workspaceId: "public-sandbox",
    slug,
    version: nextVersion,
    title,
    notifyWebhookUrl: body.notifyWebhookUrl?.trim() || undefined,
    simulateFail: Boolean(body.simulateFail),
    snapshot: {
      slug,
      version: nextVersion,
      title,
      summary,
      markdown,
      chatId,
      invocationId,
      artifacts: Array.isArray(body.artifacts) ? body.artifacts : [],
      killCount: chaos.totalKills,
      publishedAtIso: new Date().toISOString(),
    },
  };

  // Run PublishWorkflow (mounted on Next.js /api/cairn fetchHandler)
  const runRes = await invokeCairnJson(
    `/invoke/PublishWorkflow/run?key=${encodeURIComponent(workflowKey)}`,
    wfInput,
  );

  // Always inspect workflow status + WorkspaceQuota to prove live publish OR Saga compensation rollback
  const [statusRes, quotaRes] = await Promise.all([
    invokeCairnJson(`/invoke/PublishWorkflow/getStatus?key=${encodeURIComponent(workflowKey)}`, {}),
    invokeCairnJson(`/invoke/WorkspaceQuota/getQuota?key=public-sandbox`, {}),
  ]);

  return Response.json({
    ok: runRes.ok,
    workflowKey,
    invocationId: runRes.id,
    slug,
    result: statusRes.output ?? runRes.output ?? runRes.raw,
    quota: quotaRes.output ?? null,
  });
}
