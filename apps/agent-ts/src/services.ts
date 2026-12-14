import {
  cairnMiddleware,
  cairnTools,
  chatObject,
  connect,
  service,
  TerminalError,
  type ArtifactRef,
  type Context,
  type ServiceContext,
} from "@cairnflow/sdk";
import { convertToModelMessages, stepCountIs, streamText, tool, wrapLanguageModel } from "ai";
import { z } from "zod";
import { config } from "./env.ts";
import { fetchAndExtractUrl } from "./extractor.ts";
import { createResearchChatModel, getActiveLlmConfig } from "./llm-config.ts";
import { runWebSearch } from "./search.ts";
import { inspectGithubRepo } from "./zread.ts";
import type { SpecialistReport, SpecialistRequest } from "./specialist-agent.ts";
import type {
  ResearchPlaybook,
  UploadedSourceRecord,
  WorkspaceMemoryState,
} from "./workspace-objects.ts";

export interface PromiseTarget {
  readonly service: string;
  readonly key: string;
  readonly name: string;
  readonly scope?: string;
}

export interface SourceExtractInput {
  readonly url: string;
  readonly awakeableId?: string;
  readonly promiseTarget?: PromiseTarget;
  readonly captureVisual?: boolean;
}

export interface SourceExtractOutcome {
  readonly ok: boolean;
  readonly url: string;
  readonly invocationId: string;
  readonly title?: string;
  readonly excerpt?: string;
  readonly wordCount?: number;
  readonly contentHash?: string;
  readonly fetchedAtIso?: string;
  readonly artifacts?: {
    readonly markdown: ArtifactRef;
    readonly visual?: ArtifactRef;
  };
  readonly error?: string;
  readonly statusCode?: number;
}

export interface FailureRecord {
  readonly url: string;
  readonly error: string;
  readonly statusCode?: number;
  readonly invocationId: string;
  readonly recordedAtIso: string;
}

function getCairnClient() {
  return connect({
    urls: config.cairnNodeUrls,
    apiKey: config.cairnInvokeKey,
    headers: { "x-cairn-forward": "leader" },
    followLeader: false,
  });
}

async function getInvocationStatus(invocationId: string): Promise<string | null> {
  for (const baseUrl of config.cairnNodeUrls) {
    try {
      const res = await fetch(`${baseUrl}/invocations/${encodeURIComponent(invocationId)}`, {
        headers: {
          Authorization: `Bearer ${config.cairnInvokeKey}`,
          "x-cairn-forward": "leader",
        },
        signal: AbortSignal.timeout(2_000),
      });
      if (res.ok) {
        const data = (await res.json()) as { status?: string };
        return typeof data.status === "string" ? data.status : null;
      }
    } catch {
      // Try next cluster node
    }
  }
  return null;
}

async function waitUntilInvocationSuspended(invocationId: string, maxWaitMs = 15_000): Promise<void> {
  const deadline = Date.now() + maxWaitMs;
  while (Date.now() < deadline) {
    const status = await getInvocationStatus(invocationId);
    if (status && status !== "running") {
      return;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
}

/**
 * Safely resolves a legacy awakeable callback by staggering sibling workers and
 * ensuring the target invocation has finished its current turn before resolving.
 */
async function resolveAwakeableSafely(
  awakeableId: string,
  outcome: SourceExtractOutcome,
): Promise<void> {
  const isStandardAwk = awakeableId.startsWith("awk_") && awakeableId.length >= 60;
  const parentId = isStandardAwk ? awakeableId.slice(4, 52) : null;
  const signalIdx = isStandardAwk ? Number.parseInt(awakeableId.slice(52, 60), 16) : 0;

  if (parentId) {
    // Stagger concurrent queue workers so sibling resolves don't collide on the parent's wakeup turn
    const staggerMs = Number.isFinite(signalIdx) ? (signalIdx % 5) * 180 : 0;
    if (staggerMs > 0) {
      await new Promise((r) => setTimeout(r, staggerMs));
    }
    await waitUntilInvocationSuspended(parentId, 15_000);
  }

  const startedAt = Date.now();
  await getCairnClient().awakeable(awakeableId).resolve(outcome);
  const elapsedMs = Date.now() - startedAt;

  // If Cairnflow hit its ~10s in-flight race window, wait for suspension and idempotently re-resolve once
  if (parentId && elapsedMs >= 8_500) {
    await waitUntilInvocationSuspended(parentId, 10_000);
    await getCairnClient().awakeable(awakeableId).resolve(outcome);
  }
}

function extractQueueFailureDetails(envelope: unknown): {
  url: string;
  awakeableId?: string;
  promiseTarget?: PromiseTarget;
  error: string;
  statusCode?: number;
  invocationId: string;
} {
  const obj = (envelope && typeof envelope === "object" ? envelope : {}) as Record<string, unknown>;
  const rawBody = obj.body ?? obj.input ?? obj.payload ?? obj.message ?? obj;
  let parsedBody: Record<string, unknown> = {};
  if (typeof rawBody === "string") {
    try {
      parsedBody = JSON.parse(rawBody) as Record<string, unknown>;
    } catch {
      parsedBody = {};
    }
  } else if (rawBody && typeof rawBody === "object") {
    parsedBody = rawBody as Record<string, unknown>;
  }

  const rawPt = parsedBody.promiseTarget;
  const promiseTarget =
    rawPt &&
    typeof rawPt === "object" &&
    typeof (rawPt as Record<string, unknown>).service === "string" &&
    typeof (rawPt as Record<string, unknown>).key === "string" &&
    typeof (rawPt as Record<string, unknown>).name === "string"
      ? ({
          service: String((rawPt as Record<string, unknown>).service),
          key: String((rawPt as Record<string, unknown>).key),
          name: String((rawPt as Record<string, unknown>).name),
          scope:
            typeof (rawPt as Record<string, unknown>).scope === "string"
              ? String((rawPt as Record<string, unknown>).scope)
              : undefined,
        } satisfies PromiseTarget)
      : undefined;

  return {
    url: typeof parsedBody.url === "string" ? parsedBody.url : String(obj.url ?? "unknown"),
    awakeableId: typeof parsedBody.awakeableId === "string" ? parsedBody.awakeableId : undefined,
    promiseTarget,
    error:
      typeof obj.error === "string"
        ? obj.error
        : typeof obj.message === "string"
          ? obj.message
          : "Source extraction failed terminally",
    statusCode: typeof obj.code === "number" ? obj.code : typeof obj.statusCode === "number" ? obj.statusCode : undefined,
    invocationId: typeof obj.invocationId === "string" ? obj.invocationId : String(obj.id ?? ""),
  };
}

/**
 * CrawlMonitor — Virtual Object (key = "global")
 * Handles `onFailure` callbacks and `source-fetch-dlq` inspection for the `source-fetch`
 * Durable Queue, ensuring parent `ResearchChat` awakeables never hang on terminal errors.
 */
export const crawlMonitor = service(
  "CrawlMonitor",
  {
    async recordFailure(ctx: Context, entry: FailureRecord) {
      const existing = (await ctx.get<FailureRecord[]>("dlq")) ?? [];
      const next = [entry, ...existing].slice(0, 100);
      ctx.set("dlq", next);
      ctx.log.warn("source-dlq", { url: entry.url, error: entry.error });
      return { count: next.length };
    },

    async onSourceFailed(ctx: Context, envelope: unknown) {
      const details = extractQueueFailureDetails(envelope);
      const recordedAtIso = await ctx.run("dlq-ts", () => new Date().toISOString());
      const entry: FailureRecord = {
        url: details.url,
        error: details.error,
        statusCode: details.statusCode,
        invocationId: details.invocationId || ctx.invocationId,
        recordedAtIso,
      };
      const existing = (await ctx.get<FailureRecord[]>("dlq")) ?? [];
      const next = [entry, ...existing].slice(0, 100);
      ctx.set("dlq", next);

      const failedOutcome: SourceExtractOutcome = {
        ok: false,
        url: details.url,
        invocationId: entry.invocationId,
        error: details.error,
        statusCode: details.statusCode,
      };

      if (details.promiseTarget) {
        const pt = details.promiseTarget;
        await ctx.run("resolve-failed-promise", async () => {
          await getCairnClient()
            .promise(pt.service, pt.key, pt.name, pt.scope ? { scope: pt.scope } : undefined)
            .resolve(failedOutcome);
        });
      } else if (details.awakeableId) {
        await ctx.run("resolve-failed-awakeable", async () => {
          await resolveAwakeableSafely(details.awakeableId!, failedOutcome);
        });
      }

      ctx.log.warn("queue-on-failure", { url: details.url, error: details.error });
      return { recorded: true, count: next.length };
    },

    async inspectDeadLetter(ctx: Context, envelope: unknown) {
      const details = extractQueueFailureDetails(envelope);
      ctx.log.info("dlq-inspected", { url: details.url, error: details.error });
      return { inspected: true, url: details.url };
    },

    async listFailures(ctx: Context): Promise<{ failures: FailureRecord[] }> {
      const failures = (await ctx.get<FailureRecord[]>("dlq")) ?? [];
      return { failures };
    },
  },
  {
    type: "VIRTUAL_OBJECT",
    handlerTypes: { listFailures: "SHARED" },
    options: { trace: "runtime" },
  },
);

/**
 * SourceExtractor — Plain Service driven by the `crawl/source-fetch` Durable Queue
 * (`maxInFlight: 6, ratePerSec: 4, burst: 8, deadLetterQueue: "source-fetch-dlq"`).
 */
export const sourceExtractor = service(
  "SourceExtractor",
  {
    async extractQueued(ctx: ServiceContext, payload: SourceExtractInput): Promise<SourceExtractOutcome> {
      const captureVisual = payload.captureVisual ?? true;
      const isQueued = Boolean(payload.promiseTarget || payload.awakeableId);
      ctx.log.info("extract-start", { url: payload.url, queued: isQueued });

      let doc;
      try {
        doc = await ctx.run(
          "fetch-and-parse",
          async () => fetchAndExtractUrl(payload.url),
          { cancellable: true },
        );
      } catch (err) {
        if (err instanceof TerminalError) {
          // When invoked via the `source-fetch` Durable Queue, rethrowing TerminalError routes the
          // message into `source-fetch-dlq` and invokes `CrawlMonitor.onSourceFailed` (which resolves
          // the parent's promise/awakeable cleanly). For direct RPC calls, return structured failure.
          if (isQueued) {
            throw err;
          }
          const recordedAtIso = await ctx.run("dlq-timestamp", () => new Date().toISOString());
          ctx.send(
            "CrawlMonitor",
            "recordFailure",
            {
              url: payload.url,
              error: err.message,
              statusCode: err.code,
              invocationId: ctx.invocationId,
              recordedAtIso,
            } satisfies FailureRecord,
            { key: "global" },
          );
          return {
            ok: false,
            url: payload.url,
            invocationId: ctx.invocationId,
            error: err.message,
            statusCode: err.code,
          };
        }
        throw err;
      }

      const mdRef = await ctx.artifact.put(doc.markdown, {
        contentType: "text/markdown; charset=utf-8",
      });

      const visualRef = captureVisual
        ? await ctx.artifact.put(doc.evidenceSvg, {
            contentType: "image/svg+xml; charset=utf-8",
          })
        : undefined;

      const outcome: SourceExtractOutcome = {
        ok: true,
        url: doc.url,
        invocationId: ctx.invocationId,
        title: doc.title,
        excerpt: doc.excerpt,
        wordCount: doc.wordCount,
        contentHash: doc.contentHash,
        fetchedAtIso: doc.fetchedAtIso,
        artifacts: {
          markdown: mdRef,
          visual: visualRef,
        },
      };

      if (payload.promiseTarget) {
        const pt = payload.promiseTarget;
        await ctx.run("resolve-promise", async () => {
          await getCairnClient()
            .promise(pt.service, pt.key, pt.name, pt.scope ? { scope: pt.scope } : undefined)
            .resolve(outcome);
        });
      } else if (payload.awakeableId) {
        await ctx.run("resolve-awakeable", async () => {
          await resolveAwakeableSafely(payload.awakeableId!, outcome);
        });
      }

      ctx.log.info("extract-done", {
        url: doc.url,
        words: doc.wordCount,
        mdSha: mdRef.sha256.slice(0, 12),
      });

      return outcome;
    },
  },
  {
    type: "SERVICE",
    options: {
      inactivityTimeout: 60_000,
      retryPolicy: { maxAttempts: 3, initialInterval: 500, onMaxAttempts: "KILL" },
      trace: "runtime",
      logFlushMs: 2_000,
    },
  },
);

export interface PlanConfirmationPayload {
  readonly approved: boolean;
  readonly question?: string;
  readonly subQueries?: string[];
  readonly targetUrls?: string[];
  readonly deliverables?: Array<"brief" | "matrix" | "slides">;
  readonly steeringNote?: string;
}

const SYSTEM_PROMPT = `You are Waymark, an expert engineering deep-research coordinator running on Cairnflow (a diskless durable execution engine backed by S3 object storage with zero databases).

Follow this disciplined multi-agent research workflow for every new research question:
1. First, call \`confirmResearchPlan\` with a crisp research question, 2-4 focused sub-queries, \`targetUrls\` containing ONLY URLs explicitly given by the user or 100%-certain root domains (NEVER guess GitHub \`owner/repo\` slugs or deep \`/docs/...\` paths — leave \`targetUrls: []\` when unsure so specialists discover verified URLs via live search), and \`deliverables: ["brief", "matrix", "slides"]\`. This pauses at 0 B RAM so the user can edit sub-queries, add URLs, add a steering note, or choose deliverables before execution (or proceeds immediately in Auto-Pilot mode). Respect every edit, steering note, and deliverable selection returned by \`confirmResearchPlan\`. If the user cancels the plan, stop immediately and acknowledge.
2. Next, call \`dispatchSpecialists\` ONCE to fan out 3-4 parallel Specialist Sub-Agents (\`architect\`, \`benchmarks\`, \`ecosystem\`, \`critic\`) via Cairnflow \`ctx.all()\`. For each specialist, provide BOTH \`focusQuery\` (their analytical mandate) AND a concise English keyword \`searchQuery\` (4-8 technical keywords including exact project/domain names, e.g. \`"cairnflow durable execution github releases"\` — never a long sentence and never ambiguous words like \`"ecosystem"\` without technical context). Only pass verified \`targetUrls\`. Each specialist runs in an isolated context window, searches via Z.ai \`search-prime\`, inspects GitHub repos via Zread, extracts authoritative sources through the \`crawl/source-fetch\` Durable Queue, cross-references any User Uploaded Sources, and returns structured findings + S3 artifacts.
3. Only call \`searchWeb\`, \`inspectGithubRepo\` (powered by Z.ai Zread MCP for reading public GitHub repo architecture, docs, directory trees, and source files), or \`extractSources\` directly if you need 1 quick follow-up lookup after specialists return, and only call \`runDeepCrawl\` if the user explicitly asks for an expanded deep audit.
4. Before writing the final Markdown brief, generate the structured deliverables requested in the confirmed plan:
   - If \`"matrix"\` is in the confirmed \`deliverables\`, call \`buildComparisonMatrix\` ONCE with crisp, factual comparison rows, typed columns, and \`citationUrl\` pointing to extracted sources.
   - If \`"slides"\` is in the confirmed \`deliverables\`, call \`buildSlideDeck\` ONCE with 5-6 presentation-ready slides (\`cover\`, \`verdict\`, \`metrics\`, \`comparison\`, \`bullets\`, \`risks\`).
5. Finally, synthesize a crisp, structured, engineering-grade Markdown Executive Brief:
   - Executive Verdict (TL;DR with concrete engineering tradeoffs)
   - Architecture & Technical Analysis (explicitly cross-referencing User Uploaded Sources if attached!)
   - Key Findings with inline clickable citations \`[Source Title](url)\` referencing ONLY facts backed by extracted sources, uploaded user docs, or well-established engineering fundamentals
   - Operational Risks & Recommendations

Keep your prose sharp, factual, and scannable. Always respond in the exact language of the user's prompt without mixing in stray characters from other languages. Never invent URLs or fake benchmark numbers. Only pass URLs to \`extractSources\` that were returned by \`searchWeb\`, provided by the user, or linked verbatim inside an extracted page — never guess or retry guessed URL paths after a 404/DLQ failure.`;

/**
 * ResearchChat — chatObject Virtual Object (key = chatId)
 * Uses `@cairnflow/sdk@0.1.0-beta.1` native `cairnTools(..., { approve, durable })` so durable
 * queue fan-out tools (`extractSources`) get automatic trace spans & UI chunks outside `ctx.run`.
 */
export const researchChat = chatObject(
  "ResearchChat",
  async (ctx, turn) => {
    const turnBody = (turn.body ?? {}) as {
      model?: unknown;
      autoPilot?: unknown;
      deliverables?: unknown;
      playbookId?: unknown;
    };
    const autoPilot = Boolean(turnBody.autoPilot);
    const requestedPlaybookId =
      typeof turnBody.playbookId === "string" && turnBody.playbookId.trim()
        ? turnBody.playbookId.trim()
        : null;
    const defaultDeliverables: Array<"brief" | "matrix" | "slides"> =
      Array.isArray(turnBody.deliverables) && turnBody.deliverables.length > 0
        ? (turnBody.deliverables.filter(
            (d): d is "brief" | "matrix" | "slides" =>
              d === "brief" || d === "matrix" || d === "slides",
          ) as Array<"brief" | "matrix" | "slides">)
        : ["brief", "matrix", "slides"];

    const activeLlm = getActiveLlmConfig();
    const requestedModel =
      typeof turnBody.model === "string" && turnBody.model.trim().length > 0
        ? turnBody.model.trim()
        : activeLlm.model;
    const { chatModel, modelId: resolvedModelId } = createResearchChatModel(requestedModel);

    // Load Bring-Your-Own-Sources, WorkspaceMemory, and optional Research Playbook (all Zero-DB Virtual Objects)
    let attachedUserSources: UploadedSourceRecord[] = [];
    try {
      const res = await ctx.call<{ sources?: UploadedSourceRecord[] }>(
        "SessionSources",
        "listSources",
        {},
        { key: ctx.key },
      );
      attachedUserSources = Array.isArray(res?.sources) ? res.sources : [];
    } catch {
      attachedUserSources = [];
    }

    let memory: WorkspaceMemoryState | undefined;
    try {
      const res = await ctx.call<{ memory?: WorkspaceMemoryState }>(
        "WorkspaceMemory",
        "get",
        {},
        { key: "default" },
      );
      memory = res?.memory;
    } catch {
      memory = undefined;
    }

    let activePlaybook: ResearchPlaybook | null = null;
    if (requestedPlaybookId) {
      try {
        const res = await ctx.call<{ playbooks?: ResearchPlaybook[] }>(
          "PlaybookLibrary",
          "list",
          {},
          { key: "global" },
        );
        activePlaybook =
          (res?.playbooks ?? []).find((p) => p.id === requestedPlaybookId) ?? null;
      } catch {
        activePlaybook = null;
      }
    }

    const memorySystemBlock = memory
      ? `\n\n=== PERSISTENT WORKSPACE MEMORY ===\n` +
        `User Profile: ${memory.profile}\n` +
        `Style Preferences: ${memory.stylePreferences}\n` +
        (memory.trustedDomains.length > 0
          ? `Preferred Domains: ${memory.trustedDomains.join(", ")}\n`
          : "") +
        (memory.avoidDomains.length > 0
          ? `Avoid Domains: ${memory.avoidDomains.join(", ")}\n`
          : "") +
        (memory.pinnedFacts.length > 0
          ? `Pinned Takeaways:\n${memory.pinnedFacts
              .slice(0, 6)
              .map((f) => `- ${f.text}${f.sourceTitle ? ` (${f.sourceTitle})` : ""}`)
              .join("\n")}\n`
          : "")
      : "";

    const playbookSystemBlock = activePlaybook
      ? `\n\n=== ACTIVE RESEARCH PLAYBOOK: ${activePlaybook.name} (${activePlaybook.category}) ===\n` +
        `Playbook Instructions: ${activePlaybook.instructions}\n` +
        (activePlaybook.matrixColumns.length > 0
          ? `Preferred Comparison Matrix Columns: ${activePlaybook.matrixColumns.join(", ")}\n`
          : "") +
        `Default Deliverables: ${activePlaybook.deliverables.join(", ")}\n`
      : "";

    const userSourcesSystemBlock =
      attachedUserSources.length > 0
        ? `\n\n=== ATTACHED USER SOURCES (${attachedUserSources.length} private docs stored in S3) ===\n` +
          attachedUserSources
            .map(
              (s, idx) =>
                `[User Doc #${idx + 1}: ${s.filename} (${s.wordCount} words, sha256=${s.artifact.sha256.slice(0, 10)})]\n${s.excerpt.slice(0, 2200)}`,
            )
            .join("\n\n") +
          `\nAlways analyze and cross-reference these attached user documents alongside live web sources.`
        : "";

    const tools = cairnTools(
      ctx,
      {
        confirmResearchPlan: tool({
          description:
            "Propose a structured research plan (question, sub-queries, target URLs, and deliverables) and pause at 0 B RAM on a Cairnflow Durable Promise so the user can edit & launch the mission (or auto-confirm in Auto-Pilot mode).",
          inputSchema: z.object({
            question: z.string().describe("Refined engineering research question"),
            subQueries: z.array(z.string()).min(1).max(6).describe("Focused sub-questions to investigate"),
            targetUrls: z
              .array(z.string())
              .max(6)
              .default([])
              .describe(
                "ONLY URLs explicitly provided by the user or 100%-verified root URLs. NEVER guess GitHub owner/repo paths or deep /docs/... paths; leave empty [] if unsure.",
              ),
            deliverables: z
              .array(z.enum(["brief", "matrix", "slides"]))
              .min(1)
              .default(["brief", "matrix", "slides"])
              .describe("Structured deliverables to generate for the Deliverables Canvas"),
          }),
          execute: async (plan, options) => {
            const initialDeliverables =
              plan.deliverables.length > 0 ? plan.deliverables : defaultDeliverables;

            if (autoPilot) {
              return {
                status: "confirmed",
                mode: "auto-pilot",
                approved: true,
                question: plan.question,
                subQueries: plan.subQueries,
                targetUrls: plan.targetUrls,
                deliverables: initialDeliverables,
                steeringNote: "",
              };
            }

            const promiseName = `plan:${options.toolCallId}`;
            ctx.log.info("plan-gate-suspended", { promiseName, chatId: ctx.key });
            const decision = await ctx.promise<PlanConfirmationPayload>(promiseName).get();

            if (!decision || decision.approved === false) {
              return {
                status: "cancelled",
                mode: "interactive",
                approved: false,
                question: plan.question,
                subQueries: plan.subQueries,
                targetUrls: plan.targetUrls,
                deliverables: initialDeliverables,
                steeringNote: decision?.steeringNote ?? "Cancelled by user at plan gate.",
              };
            }

            return {
              status: "confirmed",
              mode: "interactive",
              approved: true,
              question: decision.question?.trim() || plan.question,
              subQueries:
                Array.isArray(decision.subQueries) && decision.subQueries.length > 0
                  ? decision.subQueries
                  : plan.subQueries,
              targetUrls: Array.isArray(decision.targetUrls) ? decision.targetUrls : plan.targetUrls,
              deliverables:
                Array.isArray(decision.deliverables) && decision.deliverables.length > 0
                  ? decision.deliverables
                  : initialDeliverables,
              steeringNote: decision.steeringNote?.trim() ?? "",
            };
          },
        }),

        planResearch: tool({
          description:
            "Legacy plan recorder (prefer confirmResearchPlan for new missions).",
          inputSchema: z.object({
            question: z.string().describe("Refined engineering research question"),
            subQueries: z.array(z.string()).min(1).max(5).describe("Focused sub-questions to investigate"),
            targetUrls: z
              .array(z.string())
              .max(5)
              .default([])
              .describe("Initial authoritative HTTPS URLs to inspect"),
          }),
          execute: async (plan) => ({
            status: "planned",
            question: plan.question,
            subQueries: plan.subQueries,
            targetUrls: plan.targetUrls,
          }),
        }),

        dispatchSpecialists: tool({
          description:
            "Fan out 2-4 parallel Specialist Sub-Agents (`architect`, `benchmarks`, `ecosystem`, `critic`) via Cairnflow `ctx.all()`. Each specialist runs in an isolated invocation with its own clean context window and extracts S3 evidence via `crawl/source-fetch`.",
          inputSchema: z.object({
            question: z.string().describe("Overall research question"),
            steeringNote: z.string().optional().describe("User steering note if provided"),
            assignments: z
              .array(
                z.object({
                  role: z.enum(["architect", "benchmarks", "ecosystem", "critic"]),
                  focusQuery: z.string().describe("Specific analytical mandate for this specialist"),
                  searchQuery: z
                    .string()
                    .optional()
                    .describe(
                      'Concise 4-8 word English web search query with exact product/domain names (e.g. "cairnflow durable execution github stars"). Avoid long sentences or ambiguous words like "ecosystem" alone.',
                    ),
                  targetUrls: z
                    .array(z.string())
                    .max(2)
                    .optional()
                    .describe("Optional verified HTTPS URLs only (never guessed paths)"),
                }),
              )
              .min(2)
              .max(4),
          }),
          execute: async (input) => {
            const userDocs = attachedUserSources.map((s) => ({
              filename: s.filename,
              excerpt: s.excerpt,
            }));

            const reports = await ctx.all(
              input.assignments.map((a) =>
                ctx.call<SpecialistReport>("SpecialistAgent", "investigate", {
                  role: a.role,
                  question: input.question,
                  focusQuery: a.focusQuery,
                  searchQuery: a.searchQuery,
                  targetUrls: a.targetUrls,
                  steeringNote: input.steeringNote,
                  userDocs,
                  model: activeLlm.specialistModel || resolvedModelId,
                } satisfies SpecialistRequest),
              ),
            );

            // Dedupe captured S3 sources across all parallel specialists so Studio evidence & citations work seamlessly
            const seenUrls = new Set<string>();
            const allSources: SourceExtractOutcome[] = [];
            for (const rep of reports) {
              for (const src of rep.sources ?? []) {
                if (!seenUrls.has(src.url)) {
                  seenUrls.add(src.url);
                  allSources.push(src);
                }
              }
            }

            return {
              parallelCount: reports.length,
              capturedSources: allSources.filter((s) => s.ok).length,
              reports,
              sources: allSources,
            };
          },
        }),

        searchWeb: tool({
          description:
            "Search the web for authoritative technical documentation, benchmarks, and GitHub repositories.",
          inputSchema: z.object({
            query: z.string().describe("Focused technical search query"),
            maxResults: z.number().int().min(1).max(5).default(4),
          }),
          execute: async ({ query, maxResults }, options) => {
            return runWebSearch(query, maxResults, options.abortSignal);
          },
        }),

        inspectGithubRepo: tool({
          description:
            "Inspect any public GitHub repository directly via Z.ai Zread MCP without cloning: search repo docs/issues/commits (`search_doc`), list directory tree (`get_repo_structure`), or read exact source files (`read_file`).",
          inputSchema: z.object({
            repoName: z
              .string()
              .describe('Public GitHub repository in "owner/repo" format (e.g. "slatedb/slatedb")'),
            action: z
              .enum(["search_doc", "get_repo_structure", "read_file"])
              .default("search_doc")
              .describe("Zread operation to run on the GitHub repository"),
            query: z
              .string()
              .optional()
              .describe("Search query or technical question (used when action is search_doc)"),
            filePath: z
              .string()
              .optional()
              .describe('Relative file path inside repo (used when action is read_file, e.g. "README.md")'),
            dirPath: z
              .string()
              .optional()
              .describe("Optional subdirectory path (used when action is get_repo_structure)"),
          }),
          execute: async (input, options) => {
            return inspectGithubRepo(input, options.abortSignal);
          },
        }),

        extractSources: tool({
          description:
            "Fan out parallel SSRF-safe source extraction & visual evidence capture through Cairnflow's scoped `source-fetch` Durable Queue (maxInFlight=6, ratePerSec=4).",
          inputSchema: z.object({
            urls: z
              .array(z.string())
              .min(1)
              .max(5)
              .describe("Authoritative HTTPS URLs to extract (max 5 per batch)"),
            captureVisual: z.boolean().default(true),
          }),
          execute: async (input, options) => {
            const uniqueUrls = [...new Set(input.urls)].slice(0, 5);
            const entries = uniqueUrls.map((url, idx) => ({
              url,
              promiseName: `sf:${options.toolCallId}:${idx}`,
            }));

            await ctx.run(`enqueue-source-fetch:${options.toolCallId}`, async () => {
              const queue = getCairnClient().queue("source-fetch", { scope: "crawl" });
              await queue.enqueue(
                entries.map((e) => ({
                  body: {
                    url: e.url,
                    promiseTarget: {
                      service: "ResearchChat",
                      key: ctx.key,
                      name: e.promiseName,
                      scope: "sandbox",
                    },
                    captureVisual: input.captureVisual,
                  } satisfies SourceExtractInput,
                })),
                { idempotencyKey: `sf:${ctx.invocationId}:${options.toolCallId}` },
              );
              return entries.length;
            });

            // Parent ResearchChat holds 0 B RAM on durable `ctx.promise` while the queue drains
            const sources = await ctx.all(
              entries.map((e) => ctx.promise<SourceExtractOutcome>(e.promiseName).get()),
            );
            return {
              queue: "crawl/source-fetch",
              capturedCount: sources.filter((s) => s.ok).length,
              failedCount: sources.filter((s) => !s.ok).length,
              sources,
            };
          },
        }),

        runDeepCrawl: tool({
          description:
            "Requires human approval. Expand the research by crawling additional secondary/benchmark HTTPS URLs and storing new evidence artifacts.",
          inputSchema: z.object({
            urls: z
              .array(z.string())
              .min(1)
              .max(4)
              .describe("Additional HTTPS URLs to crawl once approved by the human"),
            reason: z.string().describe("Why these extra sources improve the brief"),
            estimatedCostUsd: z.number().min(0).max(1).default(0.004),
          }),
          execute: async ({ urls, reason }, options) => {
            const uniqueUrls = [...new Set(urls)].slice(0, 4);
            const entries = uniqueUrls.map((url, idx) => ({
              url,
              promiseName: `dc:${options.toolCallId}:${idx}`,
            }));

            await ctx.run(`enqueue-deep-crawl:${options.toolCallId}`, async () => {
              const queue = getCairnClient().queue("source-fetch", { scope: "crawl" });
              await queue.enqueue(
                entries.map((e) => ({
                  body: {
                    url: e.url,
                    promiseTarget: {
                      service: "ResearchChat",
                      key: ctx.key,
                      name: e.promiseName,
                      scope: "sandbox",
                    },
                    captureVisual: true,
                  } satisfies SourceExtractInput,
                })),
                { idempotencyKey: `dc:${ctx.invocationId}:${options.toolCallId}` },
              );
              return entries.length;
            });

            const sources = await ctx.all(
              entries.map((e) => ctx.promise<SourceExtractOutcome>(e.promiseName).get()),
            );
            return {
              reason,
              queue: "crawl/source-fetch",
              capturedCount: sources.filter((s) => s.ok).length,
              failedCount: sources.filter((s) => !s.ok).length,
              sources,
            };
          },
        }),

        buildComparisonMatrix: tool({
          description:
            "Build a structured, interactive Elicit-style comparison matrix rendered in the Waymark Deliverables Canvas (sortable, filterable, CSV-exportable).",
          inputSchema: z.object({
            title: z.string().describe("Concise matrix title"),
            subtitle: z.string().optional().default("").describe("One-line framing of what is being compared"),
            columns: z
              .array(
                z.object({
                  key: z.string().describe("Short camelCase column key"),
                  label: z.string().describe("Human-readable column header"),
                  kind: z.enum(["text", "metric", "badge"]).default("text"),
                }),
              )
              .min(2)
              .max(6),
            rows: z
              .array(
                z.object({
                  entity: z.string().describe("System, vendor, architecture, or paper name"),
                  tagline: z.string().optional().describe("Short 3-6 word descriptor"),
                  highlight: z.boolean().optional().describe("True for the top recommended option"),
                  cells: z.record(
                    z.string(),
                    z.object({
                      value: z.string().describe("Concise cell value (<= 90 chars)"),
                      sentiment: z.enum(["positive", "neutral", "caution"]).optional(),
                      citationUrl: z.string().optional().describe("Exact extracted source URL backing this cell"),
                    }),
                  ),
                }),
              )
              .min(2)
              .max(8),
            verdict: z.string().optional().default("").describe("1-2 sentence bottom-line decision rule"),
          }),
          execute: async (matrix) => ({
            status: "ready",
            ...matrix,
          }),
        }),

        buildSlideDeck: tool({
          description:
            "Build a presentation-ready 5-6 slide executive deck rendered in the Waymark Deliverables Canvas with standalone HTML/PDF export.",
          inputSchema: z.object({
            deckTitle: z.string().describe("Presentation deck title"),
            subtitle: z.string().optional().default("").describe("Concise deck subtitle"),
            slides: z
              .array(
                z.object({
                  layout: z.enum(["cover", "verdict", "metrics", "comparison", "bullets", "risks"]),
                  kicker: z.string().optional().default("RESEARCH BRIEF").describe("Short uppercase eyebrow label, e.g. EXECUTIVE VERDICT"),
                  title: z.string().describe("Slide headline"),
                  summary: z.string().optional().describe("1-2 sentence lead takeaway"),
                  bullets: z.array(z.string()).max(5).optional(),
                  metrics: z
                    .array(
                      z.object({
                        label: z.string(),
                        value: z.string(),
                        note: z.string().optional(),
                      }),
                    )
                    .max(4)
                    .optional(),
                  callout: z.string().optional().describe("Highlighted bottom takeaway box"),
                  citationUrls: z.array(z.string()).max(4).optional(),
                }),
              )
              .min(3)
              .max(7),
          }),
          execute: async (deck) => ({
            status: "ready",
            ...deck,
          }),
        }),
      },
      {
        approve: ["runDeepCrawl"],
        durable: ["confirmResearchPlan", "dispatchSpecialists", "extractSources", "runDeepCrawl"],
      },
    );

    const MAX_STEPS = 200;
    const baseSystemPrompt = `${SYSTEM_PROMPT}${memorySystemBlock}${playbookSystemBlock}${userSourcesSystemBlock}`;
    const finalSynthesisInstruction = `${baseSystemPrompt}

[FINAL SYNTHESIS STEP — TOOLS DISABLED]
You have no remaining tool calls in this turn. Write the complete, publication-grade final Markdown Executive Brief RIGHT NOW using all evidence gathered so far. Do NOT output a short status update or say you are fetching more pages.`;

    return streamText({
      model: wrapLanguageModel({
        model: chatModel,
        middleware: cairnMiddleware(ctx),
      }),
      temperature: 0.5,
      system: baseSystemPrompt,
      tools,
      messages: await convertToModelMessages(turn.messages),
      stopWhen: stepCountIs(MAX_STEPS),
      prepareStep: ({ stepNumber, steps }) => {
        if (stepNumber >= MAX_STEPS - 1) {
          return {
            activeTools: [],
            instructions: finalSynthesisInstruction,
          };
        }
        const hasSucceededDeliverable = (toolName: string) =>
          steps.some((s) =>
            s.toolResults.some(
              (tr) =>
                tr.toolName === toolName &&
                Boolean(tr.output) &&
                typeof tr.output === "object" &&
                (tr.output as { status?: unknown }).status === "ready",
            ),
          );
        const finishedDeepCrawl = steps.some((s) =>
          s.toolResults.some((tr) => tr.toolName === "runDeepCrawl"),
        );
        const dispatchedSpecialists = steps.some((s) =>
          s.toolResults.some((tr) => tr.toolName === "dispatchSpecialists"),
        );
        const builtMatrix = hasSucceededDeliverable("buildComparisonMatrix");
        const builtSlides = hasSucceededDeliverable("buildSlideDeck");
        if (builtMatrix && builtSlides) {
          return {
            activeTools: [],
            instructions: finalSynthesisInstruction,
          };
        }
        if (finishedDeepCrawl || dispatchedSpecialists) {
          const remaining: Array<
            | "searchWeb"
            | "inspectGithubRepo"
            | "extractSources"
            | "buildComparisonMatrix"
            | "buildSlideDeck"
          > = ["searchWeb", "inspectGithubRepo", "extractSources"];
          if (!builtMatrix) remaining.push("buildComparisonMatrix");
          if (!builtSlides) remaining.push("buildSlideDeck");
          return { activeTools: remaining };
        }
        return {};
      },
      onError: turn.onError,
    });
  },
  {
    options: {
      inactivityTimeout: 120_000,
      retryPolicy: {
        maxAttempts: 4,
        initialInterval: 1_000,
        maxInterval: 10_000,
        onMaxAttempts: "PAUSE",
      },
      trace: "runtime",
      logFlushMs: 2_000,
    },
  },
);
