import {
  connect,
  service,
  TerminalError,
  type ArtifactRef,
  type Context,
} from "@cairnflow/sdk";
import { generateText } from "ai";
import { config } from "./env.ts";
import { createSpecialistChatModel, getActiveLlmConfig } from "./llm-config.ts";
import { assertSafeHttpsUrl } from "./ssrf.ts";
import type { SourceExtractOutcome } from "./services.ts";

export interface BriefArtifactLink {
  readonly invocationId: string;
  readonly url: string;
  readonly title: string;
  readonly markdown?: ArtifactRef;
  readonly visual?: ArtifactRef;
}

export interface PublishedBriefSnapshot {
  readonly slug: string;
  readonly version: number;
  readonly title: string;
  readonly summary: string;
  readonly markdown: string;
  readonly chatId: string;
  readonly invocationId: string;
  readonly artifacts: readonly BriefArtifactLink[];
  readonly killCount: number;
  readonly radarSchedule?: string;
  readonly publishedAtIso: string;
}

export interface BriefDirectoryEntry {
  readonly slug: string;
  readonly title: string;
  readonly summary: string;
  readonly version: number;
  readonly sourceCount: number;
  readonly killCount: number;
  readonly radarSchedule?: string;
  readonly publishedAtIso: string;
  readonly chatId: string;
  readonly invocationId: string;
}

interface QuotaState {
  readonly limit: number;
  readonly reservedIds: string[];
  readonly rollbackCount: number;
}

function getCairnClient() {
  return connect({
    urls: config.cairnNodeUrls,
    apiKey: config.cairnInvokeKey,
    headers: { "x-cairn-forward": "leader" },
  });
}

/**
 * WorkspaceQuota — Virtual Object (key = workspaceId)
 * Serializes publish quota reservations without external DB locks; supports Saga compensation.
 */
export const workspaceQuota = service(
  "WorkspaceQuota",
  {
    async reservePublish(ctx: Context, input: { briefId: string }) {
      const state: QuotaState = (await ctx.get<QuotaState>("quota")) ?? {
        limit: 50,
        reservedIds: [],
        rollbackCount: 0,
      };
      if (state.reservedIds.includes(input.briefId)) {
        return { reserved: true, used: state.reservedIds.length, limit: state.limit };
      }
      if (state.reservedIds.length >= state.limit) {
        throw new TerminalError(`Workspace publish quota exceeded (${state.limit})`, 402);
      }
      const next: QuotaState = {
        ...state,
        reservedIds: [...state.reservedIds, input.briefId],
      };
      ctx.set("quota", next);
      ctx.log.info("quota-reserved", { briefId: input.briefId, used: next.reservedIds.length });
      return { reserved: true, used: next.reservedIds.length, limit: next.limit };
    },

    async releasePublish(ctx: Context, input: { briefId: string }) {
      const state: QuotaState = (await ctx.get<QuotaState>("quota")) ?? {
        limit: 50,
        reservedIds: [],
        rollbackCount: 0,
      };
      const filtered = state.reservedIds.filter((id) => id !== input.briefId);
      const next: QuotaState = {
        ...state,
        reservedIds: filtered,
        rollbackCount: state.rollbackCount + 1,
      };
      ctx.set("quota", next);
      ctx.log.warn("quota-released-compensation", {
        briefId: input.briefId,
        used: next.reservedIds.length,
        rollbackCount: next.rollbackCount,
      });
      return { released: true, used: next.reservedIds.length, rollbackCount: next.rollbackCount };
    },

    async getQuota(ctx: Context) {
      const state: QuotaState = (await ctx.get<QuotaState>("quota")) ?? {
        limit: 50,
        reservedIds: [],
        rollbackCount: 0,
      };
      return {
        used: state.reservedIds.length,
        limit: state.limit,
        reservedIds: state.reservedIds,
        rollbackCount: state.rollbackCount,
      };
    },
  },
  {
    type: "VIRTUAL_OBJECT",
    handlerTypes: { getQuota: "SHARED" },
    options: { trace: "runtime" },
  },
);

/**
 * BriefDirectory — Virtual Object (key = "global")
 * Zero-DB index of the latest 100 published briefs for `/` landing gallery.
 */
export const briefDirectory = service(
  "BriefDirectory",
  {
    async upsert(ctx: Context, entry: BriefDirectoryEntry) {
      const existing = (await ctx.get<BriefDirectoryEntry[]>("briefs")) ?? [];
      const next = [entry, ...existing.filter((b) => b.slug !== entry.slug)].slice(0, 100);
      ctx.set("briefs", next);
      return { count: next.length };
    },

    async remove(ctx: Context, input: { slug: string }) {
      const existing = (await ctx.get<BriefDirectoryEntry[]>("briefs")) ?? [];
      const next = existing.filter((b) => b.slug !== input.slug);
      ctx.set("briefs", next);
      return { count: next.length };
    },

    async list(ctx: Context): Promise<{ briefs: BriefDirectoryEntry[] }> {
      const briefs = (await ctx.get<BriefDirectoryEntry[]>("briefs")) ?? [];
      return { briefs };
    },
  },
  {
    type: "VIRTUAL_OBJECT",
    handlerTypes: { list: "SHARED" },
    options: { trace: "runtime" },
  },
);

/**
 * PublicBriefs — Virtual Object (key = slug)
 * Stores immutable published research brief snapshots + revision history + Saga rollback support.
 */
export const publicBriefs = service(
  "PublicBriefs",
  {
    async publishVersion(ctx: Context, snapshot: PublishedBriefSnapshot): Promise<{ slug: string; version: number }> {
      const revisions = (await ctx.get<PublishedBriefSnapshot[]>("revisions")) ?? [];
      const version = snapshot.version > 0 ? snapshot.version : revisions.length + 1;
      const stamped: PublishedBriefSnapshot = { ...snapshot, version };
      const nextRevisions = [stamped, ...revisions.filter((r) => r.version !== version)].slice(0, 30);

      ctx.set("latest", stamped);
      ctx.set("revisions", nextRevisions);

      await ctx.call(
        "BriefDirectory",
        "upsert",
        {
          slug: stamped.slug,
          title: stamped.title,
          summary: stamped.summary,
          version: stamped.version,
          sourceCount: stamped.artifacts.length,
          killCount: stamped.killCount,
          radarSchedule: stamped.radarSchedule,
          publishedAtIso: stamped.publishedAtIso,
          chatId: stamped.chatId,
          invocationId: stamped.invocationId,
        } satisfies BriefDirectoryEntry,
        { key: "global" },
      );

      ctx.log.info("brief-published", { slug: stamped.slug, version: stamped.version });
      return { slug: stamped.slug, version: stamped.version };
    },

    async unpublishVersion(ctx: Context, input: { version: number }) {
      const revisions = (await ctx.get<PublishedBriefSnapshot[]>("revisions")) ?? [];
      const remaining = revisions.filter((r) => r.version !== input.version);
      ctx.set("revisions", remaining);

      const previous = remaining[0] ?? null;
      if (previous) {
        ctx.set("latest", previous);
        await ctx.call(
          "BriefDirectory",
          "upsert",
          {
            slug: previous.slug,
            title: previous.title,
            summary: previous.summary,
            version: previous.version,
            sourceCount: previous.artifacts.length,
            killCount: previous.killCount,
            radarSchedule: previous.radarSchedule,
            publishedAtIso: previous.publishedAtIso,
            chatId: previous.chatId,
            invocationId: previous.invocationId,
          } satisfies BriefDirectoryEntry,
          { key: "global" },
        );
      } else {
        ctx.clear("latest");
        await ctx.call("BriefDirectory", "remove", { slug: ctx.key }, { key: "global" });
      }

      ctx.log.warn("brief-unpublished-compensation", { slug: ctx.key, version: input.version });
      return { unpublished: true, remainingVersions: remaining.length };
    },

    async get(ctx: Context): Promise<{
      latest: PublishedBriefSnapshot | null;
      revisions: PublishedBriefSnapshot[];
    }> {
      const latest = await ctx.get<PublishedBriefSnapshot>("latest");
      const revisions = (await ctx.get<PublishedBriefSnapshot[]>("revisions")) ?? [];
      return { latest, revisions };
    },
  },
  {
    type: "VIRTUAL_OBJECT",
    handlerTypes: { get: "SHARED" },
    options: { trace: "runtime" },
  },
);

export interface RadarConfig {
  readonly briefId: string;
  readonly slug?: string;
  readonly title: string;
  readonly urls: readonly string[];
  readonly cron: string;
  readonly timeZone: string;
  readonly scheduleName: string;
  readonly notifyWebhookUrl?: string;
}

export interface RadarSourceDiff {
  readonly url: string;
  readonly title: string;
  readonly beforeExcerpt: string;
  readonly afterExcerpt: string;
}

export interface RadarWebhookDelivery {
  readonly attempted: boolean;
  readonly ok: boolean;
  readonly provider: string;
  readonly statusCode?: number;
  readonly error?: string;
}

export interface RadarSnapshot {
  readonly checkedAtMs: number;
  readonly hashesByUrl: Record<string, string>;
  readonly excerptsByUrl?: Record<string, string>;
  readonly latestSummary: string;
  readonly latestArtifacts: readonly BriefArtifactLink[];
}

export interface RadarHistoryEntry {
  readonly changeId: string;
  readonly detectedAtMs: number;
  readonly approvedAtMs: number;
  readonly diffSummary: string;
  readonly impactLevel?: "low" | "medium" | "high";
  readonly changedUrls: readonly string[];
  readonly outcome: "approved" | "rejected";
}

export interface RadarPendingUpdate {
  readonly changeId: string;
  readonly approvalPromiseName: string;
  readonly detectedAtMs: number;
  readonly diffSummary: string;
  readonly impactLevel?: "low" | "medium" | "high";
  readonly diffs?: readonly RadarSourceDiff[];
  readonly webhookDelivery?: RadarWebhookDelivery;
  readonly changedUrls: readonly string[];
  readonly artifacts: readonly BriefArtifactLink[];
  readonly reminderSent: boolean;
}

function detectWebhookProvider(url?: string): string {
  if (!url) return "none";
  const lower = url.toLowerCase();
  if (lower.includes("discord.com/api/webhooks") || lower.includes("discordapp.com/api/webhooks")) {
    return "Discord";
  }
  if (lower.includes("hooks.slack.com")) return "Slack";
  if (lower.includes("api.telegram.org")) return "Telegram";
  return "Webhook";
}

interface RadarApproval {
  readonly approved: boolean;
  readonly reason?: string;
}

/**
 * BriefRadar — Virtual Object (key = briefId)
 * Turns any static research brief into a Living Radar backed by server-side Cairnflow Schedules,
 * durable hash change detection, `ctx.race([ctx.promise, ctx.sleep(24h)])` reminders, and 0 B RAM waits.
 */
export const briefRadar = service(
  "BriefRadar",
  {
    async configure(
      ctx: Context,
      input: {
        title: string;
        urls: string[];
        cron: string;
        timeZone: string;
        slug?: string;
        notifyWebhookUrl?: string;
        initialHashes?: Record<string, string>;
      },
    ) {
      const cleanUrls = [...new Set(input.urls.filter((u) => u.startsWith("https://")))].slice(0, 6);
      if (cleanUrls.length === 0) {
        throw new TerminalError("At least one valid HTTPS URL is required for a Living Radar", 400);
      }

      const scheduleName = `radar-${ctx.key.replace(/[^A-Za-z0-9._-]/g, "-")}`.slice(0, 120);
      const radarConfig: RadarConfig = {
        briefId: ctx.key,
        slug: input.slug,
        title: input.title,
        urls: cleanUrls,
        cron: input.cron,
        timeZone: input.timeZone || "UTC",
        scheduleName,
        notifyWebhookUrl: input.notifyWebhookUrl,
      };

      ctx.set("config", radarConfig);

      const existingSnap = await ctx.get<RadarSnapshot>("lastSnapshot");
      if (!existingSnap) {
        const nowMs = await ctx.run("radar-init-ts", () => Date.now());
        ctx.set("lastSnapshot", {
          checkedAtMs: nowMs,
          hashesByUrl: input.initialHashes ?? {},
          latestSummary: "Radar initialized; awaiting first scheduled check.",
          latestArtifacts: [],
        } satisfies RadarSnapshot);
      }

      const scheduleView = await ctx.run("upsert-cairn-schedule", async () => {
        const client = getCairnClient();
        return client.schedules.put(scheduleName, {
          cron: radarConfig.cron,
          timeZone: radarConfig.timeZone,
          target: { service: "BriefRadar", handler: "tick", key: ctx.key },
          input: { source: "schedule" },
          overlap: "allow",
        });
      });

      ctx.log.info("radar-configured", {
        briefId: ctx.key,
        scheduleName,
        cron: radarConfig.cron,
        timeZone: radarConfig.timeZone,
      });

      return { config: radarConfig, schedule: scheduleView };
    },

    async tick(
      ctx: Context,
      input?: { source?: string; simulateChange?: boolean; reason?: string },
    ) {
      const cfg = await ctx.get<RadarConfig>("config");
      if (!cfg) {
        throw new TerminalError(`BriefRadar/${ctx.key} is not configured`, 404);
      }

      const atMs = ctx.schedule?.at ?? (await ctx.run("tick-timestamp", () => Date.now()));
      const prevSnap = await ctx.get<RadarSnapshot>("lastSnapshot");
      const prevHashes = prevSnap?.hashesByUrl ?? {};

      ctx.log.info("radar-tick-start", {
        briefId: ctx.key,
        source: input?.source ?? (ctx.schedule ? "schedule" : "manual"),
        urls: cfg.urls.length,
      });

      const scoped = ctx.scoped("crawl");
      const futures = cfg.urls.map((url) =>
        scoped.call<SourceExtractOutcome>("SourceExtractor", "extractQueued", {
          url,
          captureVisual: true,
        }),
      );
      const results = await ctx.all(futures);

      const newHashes: Record<string, string> = { ...prevHashes };
      const changedUrls: string[] = [];
      const artifacts: BriefArtifactLink[] = [];

      for (const r of results) {
        if (!r.ok || !r.contentHash) continue;
        if (prevHashes[r.url] && prevHashes[r.url] !== r.contentHash) {
          changedUrls.push(r.url);
        } else if (!prevHashes[r.url]) {
          // Baseline capture on first check (treat as change only when simulateChange is set)
          if (input?.simulateChange) changedUrls.push(r.url);
        }
        newHashes[r.url] = r.contentHash;
        if (r.artifacts) {
          artifacts.push({
            invocationId: r.invocationId,
            url: r.url,
            title: r.title ?? r.url,
            markdown: r.artifacts.markdown,
            visual: r.artifacts.visual,
          });
        }
      }

      if (input?.simulateChange && changedUrls.length === 0 && cfg.urls.length > 0) {
        changedUrls.push(cfg.urls[0]);
      }

      const newExcerpts: Record<string, string> = {};
      for (const r of results) {
        if (r.ok && r.excerpt) {
          newExcerpts[r.url] = r.excerpt.slice(0, 1200);
        }
      }

      const prevExcerpts = prevSnap?.excerptsByUrl ?? {};

      if (changedUrls.length === 0) {
        ctx.set("lastSnapshot", {
          checkedAtMs: atMs,
          hashesByUrl: newHashes,
          excerptsByUrl: Object.keys(newExcerpts).length > 0 ? newExcerpts : prevExcerpts,
          latestSummary: prevSnap?.latestSummary ?? "No source changes detected.",
          latestArtifacts: artifacts.length > 0 ? artifacts : (prevSnap?.latestArtifacts ?? []),
        } satisfies RadarSnapshot);
        ctx.log.info("radar-no-change", { briefId: ctx.key, checkedAtMs: atMs });
        return { status: "no-change", checkedAtMs: atMs, sourcesChecked: results.length };
      }

      const diffs: RadarSourceDiff[] = results
        .filter((r) => r.ok && changedUrls.includes(r.url))
        .map((r) => ({
          url: r.url,
          title: r.title ?? r.url,
          beforeExcerpt:
            prevExcerpts[r.url] ||
            "(Initial baseline — no prior text excerpt captured before this check.)",
          afterExcerpt: (r.excerpt ?? "").slice(0, 1000),
        }));

      const diffAnalysis = await ctx.run("summarize-radar-diff", async () => {
        const excerpts = diffs
          .map(
            (d) =>
              `- ${d.title} (${d.url})\n  BEFORE: ${d.beforeExcerpt.slice(0, 320)}\n  AFTER: ${d.afterExcerpt.slice(0, 480)}`,
          )
          .join("\n");

        const activeLlm = getActiveLlmConfig();
        if (!activeLlm.apiKey && activeLlm.providerId !== "ollama" && activeLlm.providerId !== "custom") {
          return {
            impactLevel: "medium" as const,
            summary: `Detected source updates on ${changedUrls.join(", ")}. Review the fresh evidence snapshots before updating the Living Brief.`,
          };
        }

        const { chatModel: radarModel } = createSpecialistChatModel();
        const out = await generateText({
          model: radarModel,
          temperature: 0.3,
          maxOutputTokens: 380,
          prompt: `You are Waymark Living Radar monitoring "${cfg.title}".
The following monitored URLs changed${input?.simulateChange ? " (live change-detection drill)" : ""}: ${changedUrls.join(", ")}.
Source diffs:
${excerpts}

Start your first line with EXACTLY one tag: [IMPACT: HIGH], [IMPACT: MEDIUM], or [IMPACT: LOW].
Then write a concise 3-bullet executive change summary explaining what changed and whether the Living Brief should be refreshed.`,
        });
        const raw = out.text.trim();
        const impactMatch = raw.match(/\[IMPACT:\s*(HIGH|MEDIUM|LOW)\]/i);
        const impactLevel = (impactMatch?.[1]?.toLowerCase() ?? "medium") as "low" | "medium" | "high";
        const summary =
          raw.replace(/\[IMPACT:\s*(HIGH|MEDIUM|LOW)\]/i, "").trim() ||
          `Detected updates across ${changedUrls.length} monitored source(s).`;
        return { impactLevel, summary };
      });

      const diffSummary = diffAnalysis.summary;
      const impactLevel = diffAnalysis.impactLevel;

      // Real proactive push to Slack / Discord / Telegram webhook (SSRF-validated, inside ctx.run)
      let webhookDelivery: RadarWebhookDelivery | undefined;
      if (cfg.notifyWebhookUrl) {
        webhookDelivery = await ctx.run("push-radar-webhook", async (): Promise<RadarWebhookDelivery> => {
          const provider = detectWebhookProvider(cfg.notifyWebhookUrl);
          try {
            const safeUrl = await assertSafeHttpsUrl(cfg.notifyWebhookUrl!);
            const headline = `Waymark Living Radar [${impactLevel.toUpperCase()}]: ${cfg.title}`;
            const bodyText = `${headline}\nChanged sources: ${changedUrls.join(", ")}\n\n${diffSummary}`;

            const payload =
              provider === "Discord"
                ? {
                    content: `**${headline}**`,
                    embeds: [
                      {
                        title: cfg.title,
                        description: diffSummary.slice(0, 1800),
                        color: impactLevel === "high" ? 0xf45b5b : impactLevel === "medium" ? 0xf5a623 : 0x34d399,
                        fields: [
                          { name: "Impact", value: impactLevel.toUpperCase(), inline: true },
                          { name: "Changed URLs", value: changedUrls.join("\n").slice(0, 900) },
                        ],
                      },
                    ],
                  }
                : { text: bodyText };

            const res = await fetch(safeUrl.toString(), {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify(payload),
              signal: AbortSignal.timeout(8_000),
            });
            return {
              attempted: true,
              ok: res.ok,
              provider,
              statusCode: res.status,
              ...(res.ok ? {} : { error: `HTTP ${res.status}` }),
            };
          } catch (err) {
            return {
              attempted: true,
              ok: false,
              provider,
              error: err instanceof Error ? err.message : "Webhook delivery failed",
            };
          }
        });
      }

      const changeId = `chg_${atMs}`;
      const approvalPromiseName = `approve-${changeId}`;

      const pending: RadarPendingUpdate = {
        changeId,
        approvalPromiseName,
        detectedAtMs: atMs,
        diffSummary,
        impactLevel,
        diffs,
        webhookDelivery,
        changedUrls,
        artifacts,
        reminderSent: false,
      };
      ctx.set("pendingUpdate", pending);

      // Durable wait: race human approval promise against a 24-hour sleep reminder (0 B RAM while waiting)
      const approvalFuture = ctx.promise<RadarApproval>(approvalPromiseName).get();
      const firstResult = await ctx.race([
        approvalFuture,
        ctx.sleep(24 * 3600 * 1000, "radar-24h-reminder"),
      ]);

      let decision: RadarApproval;
      if (firstResult && typeof firstResult === "object" && "approved" in firstResult) {
        decision = firstResult as RadarApproval;
      } else {
        ctx.log.info("radar-24h-reminder-sent", { briefId: ctx.key, changeId });
        ctx.set("pendingUpdate", { ...pending, reminderSent: true } satisfies RadarPendingUpdate);
        decision = await ctx.promise<RadarApproval>(approvalPromiseName).get();
      }

      const decidedAtMs = await ctx.run("radar-decided-ts", () => Date.now());
      ctx.clear("pendingUpdate");

      const history = (await ctx.get<RadarHistoryEntry[]>("history")) ?? [];
      const nextHistory: RadarHistoryEntry[] = [
        {
          changeId,
          detectedAtMs: atMs,
          approvedAtMs: decidedAtMs,
          diffSummary,
          impactLevel,
          changedUrls,
          outcome: decision.approved ? ("approved" as const) : ("rejected" as const),
        },
        ...history,
      ].slice(0, 50);
      ctx.set("history", nextHistory);

      ctx.set("lastSnapshot", {
        checkedAtMs: decidedAtMs,
        hashesByUrl: newHashes,
        excerptsByUrl: newExcerpts,
        latestSummary: diffSummary,
        latestArtifacts: artifacts,
      } satisfies RadarSnapshot);

      // If approved and linked to a public brief slug, publish a refreshed revision automatically
      if (decision.approved && cfg.slug) {
        const existingBrief = await ctx.call<{
          latest: PublishedBriefSnapshot | null;
          revisions: PublishedBriefSnapshot[];
        }>("PublicBriefs", "get", {}, { key: cfg.slug });

        if (existingBrief.latest) {
          const updatedMarkdown = `${existingBrief.latest.markdown}\n\n---\n\n## Living Radar Update (${new Date(decidedAtMs).toISOString().slice(0, 10)})\n\n${diffSummary}`;
          await ctx.call(
            "PublicBriefs",
            "publishVersion",
            {
              ...existingBrief.latest,
              version: existingBrief.latest.version + 1,
              summary: diffSummary.slice(0, 220),
              markdown: updatedMarkdown,
              artifacts: artifacts.length > 0 ? artifacts : existingBrief.latest.artifacts,
              radarSchedule: `${cfg.cron} (${cfg.timeZone})`,
              publishedAtIso: new Date(decidedAtMs).toISOString(),
            } satisfies PublishedBriefSnapshot,
            { key: cfg.slug },
          );
        }
      }

      return {
        status: decision.approved ? "updated" : "dismissed",
        changeId,
        changedUrls,
      };
    },

    async getSummary(ctx: Context) {
      const [radarConfig, lastSnapshot, history, pendingUpdate] = await Promise.all([
        ctx.get<RadarConfig>("config"),
        ctx.get<RadarSnapshot>("lastSnapshot"),
        ctx.get<RadarHistoryEntry[]>("history"),
        ctx.get<RadarPendingUpdate>("pendingUpdate"),
      ]);
      // Never leak raw webhook secrets back to the browser
      const sanitizedConfig = radarConfig
        ? {
            briefId: radarConfig.briefId,
            slug: radarConfig.slug,
            title: radarConfig.title,
            urls: radarConfig.urls,
            cron: radarConfig.cron,
            timeZone: radarConfig.timeZone,
            scheduleName: radarConfig.scheduleName,
            webhookConfigured: Boolean(radarConfig.notifyWebhookUrl),
            webhookProvider: detectWebhookProvider(radarConfig.notifyWebhookUrl),
          }
        : null;
      return {
        config: sanitizedConfig,
        lastSnapshot,
        history: history ?? [],
        pendingUpdate,
      };
    },
  },
  {
    type: "VIRTUAL_OBJECT",
    handlerTypes: { getSummary: "SHARED" },
    options: {
      inactivityTimeout: 120_000,
      retryPolicy: { maxAttempts: 3, onMaxAttempts: "PAUSE" },
      trace: "runtime",
      logFlushMs: 2_000,
    },
  },
);
