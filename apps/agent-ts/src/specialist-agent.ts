import { cairnMiddleware, service, type ServiceContext } from "@cairnflow/sdk";
import { generateText, wrapLanguageModel } from "ai";
import { createSpecialistChatModel } from "./llm-config.ts";
import { runWebSearch } from "./search.ts";
import { inspectGithubRepo, normalizeGithubRepoName } from "./zread.ts";
import type { SourceExtractInput, SourceExtractOutcome } from "./services.ts";

export type SpecialistRole = "architect" | "benchmarks" | "ecosystem" | "critic";

export interface SpecialistUserDoc {
  readonly filename: string;
  readonly excerpt: string;
}

export interface SpecialistRequest {
  readonly role: SpecialistRole;
  readonly question: string;
  readonly focusQuery: string;
  readonly searchQuery?: string;
  readonly targetUrls?: readonly string[];
  readonly steeringNote?: string;
  readonly userDocs?: readonly SpecialistUserDoc[];
  readonly model?: string;
}

export interface SpecialistMetric {
  readonly label: string;
  readonly value: string;
  readonly sourceUrl?: string;
}

export interface SpecialistReport {
  readonly role: SpecialistRole;
  readonly title: string;
  readonly focusQuery: string;
  readonly headline: string;
  readonly findings: readonly string[];
  readonly metrics: readonly SpecialistMetric[];
  readonly risks: readonly string[];
  readonly sources: readonly SourceExtractOutcome[];
  readonly invocationId: string;
  readonly durationMs: number;
}

const ROLE_META: Record<
  SpecialistRole,
  { title: string; instructions: string }
> = {
  architect: {
    title: "Systems Architect",
    instructions:
      "Focus on storage/compute internals, write/read path mechanics, consistency models, compaction, failover semantics, and structural tradeoffs.",
  },
  benchmarks: {
    title: "Benchmarks & Cost Analyst",
    instructions:
      "Focus on concrete latency (p50/p99), throughput, write amplification, cold-start behavior, and cloud/S3 cost structure. Never fabricate numbers; report only sourced figures or clear architectural bounds.",
  },
  ecosystem: {
    title: "Ecosystem & Production Scout",
    instructions:
      "Focus on production maturity, GitHub activity, operational tooling, SDK ergonomics, community adoption, and real-world deployment stories.",
  },
  critic: {
    title: "Risk & Failure-Mode Critic",
    instructions:
      "Focus on edge cases, failure modes, lock-in, operational hazards, migration pitfalls, and scenarios where each candidate is the WRONG choice.",
  },
};

function parseSpecialistJson(rawText: string, fallbackHeadline: string): {
  headline: string;
  findings: string[];
  metrics: SpecialistMetric[];
  risks: string[];
} {
  const cleaned = rawText.trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1].trim() : cleaned;
  const firstBrace = candidate.indexOf("{");
  const lastBrace = candidate.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    try {
      const parsed = JSON.parse(candidate.slice(firstBrace, lastBrace + 1)) as {
        headline?: unknown;
        findings?: unknown;
        metrics?: unknown;
        risks?: unknown;
      };
      const headline =
        typeof parsed.headline === "string" && parsed.headline.trim()
          ? parsed.headline.trim()
          : fallbackHeadline;
      const findings = Array.isArray(parsed.findings)
        ? parsed.findings.filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, 6)
        : [];
      const metrics = Array.isArray(parsed.metrics)
        ? parsed.metrics
            .filter(
              (m): m is SpecialistMetric =>
                Boolean(m) &&
                typeof m === "object" &&
                typeof (m as { label?: unknown }).label === "string" &&
                typeof (m as { value?: unknown }).value === "string",
            )
            .slice(0, 5)
        : [];
      const risks = Array.isArray(parsed.risks)
        ? parsed.risks.filter((x): x is string => typeof x === "string" && x.trim().length > 0).slice(0, 4)
        : [];
      if (findings.length > 0 || risks.length > 0) {
        return { headline, findings, metrics, risks };
      }
    } catch {
      // fall through to bullet parser
    }
  }

  const lines = cleaned
    .split("\n")
    .map((l) => l.replace(/^[-*•\d.)\s]+/, "").trim())
    .filter((l) => l.length > 15);
  return {
    headline: lines[0]?.slice(0, 140) || fallbackHeadline,
    findings: lines.slice(0, 5),
    metrics: [],
    risks: [],
  };
}

const ROLE_SEARCH_HINTS: Record<SpecialistRole, string> = {
  architect: "architecture design internals",
  benchmarks: "benchmarks latency performance cost",
  ecosystem: "github repository releases adoption sdk",
  critic: "limitations tradeoffs failure modes production",
};

function buildCleanSearchQuery(input: SpecialistRequest): string {
  const explicit = (input.searchQuery ?? "").replace(/\s+/g, " ").trim();
  if (explicit.length >= 6) {
    return explicit.slice(0, 96);
  }

  // Extract high-signal ASCII/technical tokens (domains, product names, protocols) to avoid
  // long non-English prose sentences polluting search engines with off-topic hits (e.g. biology "ecosystem").
  const combined = `${input.question} ${input.focusQuery}`;
  const techTokens = combined.match(/[A-Za-z][A-Za-z0-9._/-]{1,}/g) ?? [];
  const stopWords = new Set([
    "ecosystem",
    "the",
    "and",
    "for",
    "with",
    "from",
    "that",
    "this",
    "into",
    "over",
    "about",
    "through",
    "what",
    "how",
    "why",
    "are",
    "not",
    "using",
    "based",
    "system",
    "systems",
    "analysis",
    "evaluation",
    "comparison",
  ]);
  const uniqueTech: string[] = [];
  const seen = new Set<string>();
  for (const raw of techTokens) {
    const clean = raw.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9]+$/g, "");
    const lower = clean.toLowerCase();
    if (clean.length < 2 || stopWords.has(lower) || seen.has(lower)) continue;
    seen.add(lower);
    uniqueTech.push(clean);
    if (uniqueTech.length >= 5) break;
  }

  if (uniqueTech.length >= 2) {
    return `${uniqueTech.join(" ")} ${ROLE_SEARCH_HINTS[input.role]}`.slice(0, 96);
  }
  return input.focusQuery
    .replace(/\becosystem\b/gi, "github sdk adoption")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 96);
}

/**
 * SpecialistAgent — Plain Service fanned out in parallel via `ctx.all()` from `ResearchChat`.
 * Each specialist runs in an isolated Cairnflow invocation with a clean context window, optional
 * `crawl/source-fetch` Durable Queue extraction, and durable `cairnMiddleware` LLM synthesis.
 */
export const specialistAgent = service(
  "SpecialistAgent",
  {
    async investigate(ctx: ServiceContext, input: SpecialistRequest): Promise<SpecialistReport> {
      const startedMs = await ctx.run("specialist-start-ts", () => Date.now());
      const roleMeta = ROLE_META[input.role] ?? ROLE_META.architect;
      ctx.log.info("specialist-start", { role: input.role, query: input.focusQuery });

      // 1. Always run a concise, cleaned live web search (Z.ai search-prime) so specialists
      // never stall on guessed/404 seed URLs or long noisy prose queries.
      const seedUrls = [...new Set((input.targetUrls ?? []).filter((u) => /^https:\/\//i.test(u)))].slice(0, 2);
      const cleanSearchQuery = buildCleanSearchQuery(input);

      const searchOut = await ctx.run("specialist-web-search", async () =>
        runWebSearch(cleanSearchQuery, 4),
      );
      const results = Array.isArray(searchOut)
        ? searchOut
        : Array.isArray(searchOut?.hits)
          ? searchOut.hits
          : [];
      const discoveredUrls = results
        .map((r) => r.url)
        .filter((u) => /^https:\/\//i.test(u) && !seedUrls.includes(u));
      const searchSnippets = results
        .map((r) => `- ${r.title} (${r.url}): ${r.snippet}`)
        .join("\n");

      // Prefer 1 seed URL + 1 freshly discovered URL (or 2 discovered URLs when no seeds), max 2 extracts
      const urlsToExtract = [
        ...seedUrls.slice(0, 1),
        ...discoveredUrls,
        ...seedUrls.slice(1),
      ].slice(0, 2);

      // 1b. If any seed or search result points to a public GitHub repo, enrich with Z.ai Zread MCP repo docs
      let githubRepoContext = "";
      const firstGithubRepo = [...urlsToExtract, ...discoveredUrls]
        .map((u) => (/github\.com\//i.test(u) ? normalizeGithubRepoName(u) : null))
        .find((r): r is string => Boolean(r));
      if (firstGithubRepo) {
        const zreadRes = await ctx.run("specialist-zread-repo", async () =>
          inspectGithubRepo({
            repoName: firstGithubRepo,
            action: "search_doc",
            query: cleanSearchQuery,
            language: "en",
          }),
        );
        if (zreadRes.ok && zreadRes.content) {
          githubRepoContext = `### GitHub Repository Intelligence via Zread (${firstGithubRepo})\n${zreadRes.content.slice(0, 2400)}`;
        }
      }

      // 2. Fan out parallel SSRF-safe source extraction via durable Cairnflow RPC (`ctx.all` + `ctx.call`)
      // keeping 100% durable S3 evidence artifacts.
      let sources: SourceExtractOutcome[] = [];
      if (urlsToExtract.length > 0) {
        sources = await ctx.all(
          urlsToExtract.map((url) =>
            ctx.call<SourceExtractOutcome>("SourceExtractor", "extractQueued", {
              url,
              captureVisual: true,
            } satisfies SourceExtractInput),
          ),
        );
      }

      // 3. Synthesize isolated specialist dossier using durable cairnMiddleware
      const { chatModel: specialistChatModel } = createSpecialistChatModel(input.model);

      const evidenceContext = [
        ...sources
          .filter((s) => s.ok)
          .map(
            (s) =>
              `### Source: ${s.title ?? s.url} (${s.url})\n${(s.excerpt ?? "").slice(0, 2000)}`,
          ),
        ...(githubRepoContext ? [githubRepoContext] : []),
      ].join("\n\n");

      const userDocsContext = (input.userDocs ?? [])
        .map((d) => `### User Attached Document: ${d.filename}\n${d.excerpt.slice(0, 1800)}`)
        .join("\n\n");

      const prompt = `You are Waymark's "${roleMeta.title}" specialist sub-agent.
Role focus: ${roleMeta.instructions}

Research Question: ${input.question}
Assigned Sub-Query: ${input.focusQuery}
${input.steeringNote ? `User Steering Note: ${input.steeringNote}` : ""}

${userDocsContext ? `=== USER UPLOADED SOURCES ===\n${userDocsContext}\n` : ""}
${evidenceContext ? `=== EXTRACTED WEB SOURCES ===\n${evidenceContext}\n` : ""}
${searchSnippets ? `=== SEARCH SNIPPETS ===\n${searchSnippets}\n` : ""}

Return ONLY valid JSON (no markdown commentary outside JSON) with this exact shape:
{
  "headline": "One sharp sentence summarizing your specialist takeaway",
  "findings": ["3-5 concrete, factual findings citing exact source URLs in parentheses when applicable"],
  "metrics": [{"label": "Short metric name", "value": "Concrete value or bound", "sourceUrl": "https://..."}],
  "risks": ["2-3 concrete engineering risks or caveats"]
}
Respond in the same language as the Research Question. Never fabricate URLs or benchmark numbers.`;

      const llmRes = await generateText({
        model: wrapLanguageModel({
          model: specialistChatModel,
          middleware: cairnMiddleware(ctx),
        }),
        temperature: 0.3,
        maxOutputTokens: 2000,
        prompt,
      });

      const parsed = parseSpecialistJson(
        llmRes.text,
        `${roleMeta.title} investigation completed for ${input.focusQuery}`,
      );

      const endedMs = await ctx.run("specialist-end-ts", () => Date.now());
      const durationMs = Math.max(1, endedMs - startedMs);

      ctx.log.info("specialist-done", {
        role: input.role,
        findings: parsed.findings.length,
        sourcesOk: sources.filter((s) => s.ok).length,
        durationMs,
      });

      return {
        role: input.role,
        title: roleMeta.title,
        focusQuery: input.focusQuery,
        headline: parsed.headline,
        findings: parsed.findings,
        metrics: parsed.metrics,
        risks: parsed.risks,
        sources,
        invocationId: ctx.invocationId,
        durationMs,
      };
    },
  },
  {
    type: "SERVICE",
    options: {
      inactivityTimeout: 120_000,
      retryPolicy: { maxAttempts: 3, initialInterval: 800, onMaxAttempts: "KILL" },
      trace: "runtime",
      logFlushMs: 2_000,
    },
  },
);
