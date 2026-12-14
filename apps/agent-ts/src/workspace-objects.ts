import { service, type ArtifactRef, type Context } from "@cairnflow/sdk";

export interface UploadedSourceRecord {
  readonly id: string;
  readonly filename: string;
  readonly mimeType: string;
  readonly wordCount: number;
  readonly byteSize: number;
  readonly excerpt: string;
  readonly uploadedAtIso: string;
  readonly invocationId: string;
  readonly artifact: ArtifactRef;
}

export interface AddSessionSourceInput {
  readonly filename: string;
  readonly mimeType: string;
  readonly rawText: string;
  readonly byteSize?: number;
}

/**
 * SessionSources — Virtual Object (key = chatId)
 * NotebookLM-style Bring Your Own Sources stored 100% in Cairnflow S3 Artifacts + Virtual Object
 * state (Zero-DB). Attached Markdown, TXT, CSV, JSON, and extracted PDF text become content-addressed
 * SHA-256 artifacts automatically visible to both `ResearchChat` and parallel `SpecialistAgent` runs.
 */
export const sessionSources = service(
  "SessionSources",
  {
    async addSource(ctx: Context, input: AddSessionSourceInput): Promise<{ source: UploadedSourceRecord; total: number }> {
      const cleanText = String(input.rawText ?? "").replace(/\r\n/g, "\n").trim();
      const filename = String(input.filename || "untitled.txt").slice(0, 120);
      const mimeType = String(input.mimeType || "text/plain");

      const mdBody = `# ${filename}\n\n${cleanText}`;
      const artifactRef = await ctx.artifact.put(mdBody, {
        contentType: "text/markdown; charset=utf-8",
      });

      const meta = await ctx.run("source-meta", () => ({
        id: `src_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`,
        uploadedAtIso: new Date().toISOString(),
      }));

      const words = cleanText ? cleanText.split(/\s+/).filter(Boolean).length : 0;
      const excerpt = cleanText.slice(0, 3800);

      const record: UploadedSourceRecord = {
        id: meta.id,
        filename,
        mimeType,
        wordCount: words,
        byteSize: input.byteSize ?? Buffer.byteLength(cleanText, "utf8"),
        excerpt,
        uploadedAtIso: meta.uploadedAtIso,
        invocationId: ctx.invocationId,
        artifact: artifactRef,
      };

      const existing = (await ctx.get<UploadedSourceRecord[]>("sources")) ?? [];
      const next = [...existing.filter((s) => s.filename !== filename), record].slice(-10);
      ctx.set("sources", next);

      ctx.log.info("session-source-added", {
        chatId: ctx.key,
        filename,
        words,
        sha256: artifactRef.sha256.slice(0, 12),
      });

      return { source: record, total: next.length };
    },

    async removeSource(ctx: Context, input: { sourceId: string }): Promise<{ removed: boolean; total: number }> {
      const existing = (await ctx.get<UploadedSourceRecord[]>("sources")) ?? [];
      const next = existing.filter((s) => s.id !== input.sourceId);
      ctx.set("sources", next);
      return { removed: next.length < existing.length, total: next.length };
    },

    async listSources(ctx: Context): Promise<{ sources: UploadedSourceRecord[] }> {
      const sources = (await ctx.get<UploadedSourceRecord[]>("sources")) ?? [];
      return { sources };
    },
  },
  {
    type: "VIRTUAL_OBJECT",
    handlerTypes: { listSources: "SHARED" },
    options: {
      trace: "runtime",
      logFlushMs: 2_000,
    },
  },
);

export interface ResearchPlaybook {
  readonly id: string;
  readonly name: string;
  readonly category: string;
  readonly description: string;
  readonly promptTemplate: string;
  readonly instructions: string;
  readonly matrixColumns: readonly string[];
  readonly deliverables: ReadonlyArray<"brief" | "matrix" | "slides">;
  readonly builtIn: boolean;
}

export const BUILTIN_PLAYBOOKS: readonly ResearchPlaybook[] = [
  {
    id: "tech-rfc",
    name: "Tech Architecture RFC",
    category: "Systems Engineering",
    description:
      "Compare storage, compute, or distributed infra candidates with p99 latency, failover semantics, and operational risk tradeoffs.",
    promptTemplate:
      "Compare SlateDB vs RocksDB for a diskless S3-backed state engine — evaluate durable write latency, SIGKILL failover, compaction cost, and serverless fit.",
    instructions:
      "Write like a Staff Systems Architect reviewing an RFC. Prioritize write/read path mechanics, failure modes, durability semantics, and concrete operational cost over marketing copy.",
    matrixColumns: ["Storage Model", "Write Latency", "Failover", "Ops Complexity", "Best Fit"],
    deliverables: ["brief", "matrix", "slides"],
    builtIn: true,
  },
  {
    id: "competitor-teardown",
    name: "Competitor Teardown",
    category: "Product Strategy",
    description:
      "Side-by-side product & pricing teardown across competitors with moat analysis, UX gaps, and positioning verdicts.",
    promptTemplate:
      "Run a competitor teardown of modern durable workflow & AI agent platforms (Temporal, Restate, Inngest, Cairnflow) — compare pricing, storage architecture, DX, and ideal ICP.",
    instructions:
      "Evaluate product positioning, pricing traps, developer onboarding friction, architectural moat, and concrete wedge opportunities.",
    matrixColumns: ["Pricing Model", "Core Moat", "DX & Onboarding", "Key Gaps", "Target ICP"],
    deliverables: ["brief", "matrix", "slides"],
    builtIn: true,
  },
  {
    id: "oss-due-diligence",
    name: "OSS & Vendor Due Diligence",
    category: "Engineering Audit",
    description:
      "Audit open-source repos or infrastructure vendors for license risk, maintainer velocity, and production readiness.",
    promptTemplate:
      "Perform an engineering due diligence audit of Cloudflare R2 vs Tigris vs AWS S3 Express One Zone for low-latency transactional object storage workloads.",
    instructions:
      "Verify primary docs and GitHub repos. Highlight license caveats, lock-in risks, consistency guarantees, and realistic adoption readiness.",
    matrixColumns: ["Consistency", "Pricing / Egress", "Latency Profile", "Lock-in Risk", "Maturity"],
    deliverables: ["brief", "matrix", "slides"],
    builtIn: true,
  },
  {
    id: "paper-benchmark",
    name: "Paper & Benchmark Audit",
    category: "Applied AI & Research",
    description:
      "Synthesize papers, agent harnesses, or model benchmarks into reproducible findings with caveats and methodology checks.",
    promptTemplate:
      "Compare leading open-source AI agent harnesses (DeerFlow 2.0, OpenHands, LangGraph, Claude Agent SDK) on sandboxing, durable state, sub-agent parallelism, and memory design.",
    instructions:
      "Separate verified architectural capabilities from hype. Cite primary repos/docs and call out operational dependencies (Postgres, Redis, Docker).",
    matrixColumns: ["Runtime Model", "Durability", "Sub-Agents", "Memory Layer", "Infra Tax"],
    deliverables: ["brief", "matrix", "slides"],
    builtIn: true,
  },
  {
    id: "weekly-radar",
    name: "Living Market Watch",
    category: "Continuous Intelligence",
    description:
      "Baseline a fast-moving space so you can attach a Living Radar schedule and receive automatic Slack/Discord change alerts.",
    promptTemplate:
      "Create a living intelligence baseline on S3-native databases and durable execution engines (SlateDB, Turbopuffer, Cairnflow) tracking recent releases and architectural shifts.",
    instructions:
      "Focus on concrete recent releases, version milestones, and clear signals to monitor on future Living Radar checks.",
    matrixColumns: ["Core Primitive", "Latest Milestone", "Key Differentiator", "Watch Trigger"],
    deliverables: ["brief", "matrix"],
    builtIn: true,
  },
];

/**
 * PlaybookLibrary — Virtual Object (key = "global")
 * Stores reusable, Hermes/DeerFlow-style Research Playbooks (built-ins + custom user playbooks)
 * with zero external databases.
 */
export const playbookLibrary = service(
  "PlaybookLibrary",
  {
    async list(ctx: Context): Promise<{ playbooks: ResearchPlaybook[] }> {
      const custom = (await ctx.get<ResearchPlaybook[]>("customPlaybooks")) ?? [];
      return { playbooks: [...BUILTIN_PLAYBOOKS, ...custom] };
    },

    async upsert(
      ctx: Context,
      input: Omit<ResearchPlaybook, "id" | "builtIn"> & { id?: string },
    ): Promise<{ playbook: ResearchPlaybook; total: number }> {
      const id =
        input.id?.trim() ||
        (await ctx.run(
          "playbook-id",
          () => `pb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        ));

      const clean: ResearchPlaybook = {
        id: id.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 48) || "pb_custom",
        name: String(input.name || "Custom Playbook").trim().slice(0, 80),
        category: String(input.category || "Custom").trim().slice(0, 40),
        description: String(input.description || "").trim().slice(0, 260),
        promptTemplate: String(input.promptTemplate || "").trim().slice(0, 800),
        instructions: String(input.instructions || "").trim().slice(0, 800),
        matrixColumns: (Array.isArray(input.matrixColumns) ? input.matrixColumns : [])
          .map((c) => String(c).trim())
          .filter(Boolean)
          .slice(0, 6),
        deliverables:
          Array.isArray(input.deliverables) && input.deliverables.length > 0
            ? input.deliverables.filter(
                (d): d is "brief" | "matrix" | "slides" =>
                  d === "brief" || d === "matrix" || d === "slides",
              )
            : ["brief", "matrix", "slides"],
        builtIn: false,
      };

      const existing = (await ctx.get<ResearchPlaybook[]>("customPlaybooks")) ?? [];
      const next = [...existing.filter((p) => p.id !== clean.id), clean].slice(0, 30);
      ctx.set("customPlaybooks", next);
      ctx.log.info("playbook-upserted", { id: clean.id, name: clean.name });
      return { playbook: clean, total: BUILTIN_PLAYBOOKS.length + next.length };
    },

    async remove(ctx: Context, input: { id: string }): Promise<{ removed: boolean }> {
      const existing = (await ctx.get<ResearchPlaybook[]>("customPlaybooks")) ?? [];
      const next = existing.filter((p) => p.id !== input.id);
      ctx.set("customPlaybooks", next);
      return { removed: next.length < existing.length };
    },
  },
  {
    type: "VIRTUAL_OBJECT",
    handlerTypes: { list: "SHARED" },
    options: { trace: "runtime", logFlushMs: 2_000 },
  },
);

export interface PinnedMemoryFact {
  readonly id: string;
  readonly text: string;
  readonly sourceTitle?: string;
  readonly pinnedAtIso: string;
}

export interface WorkspaceMemoryState {
  readonly profile: string;
  readonly stylePreferences: string;
  readonly trustedDomains: readonly string[];
  readonly avoidDomains: readonly string[];
  readonly pinnedFacts: readonly PinnedMemoryFact[];
  readonly updatedAtIso: string;
}

const DEFAULT_MEMORY: WorkspaceMemoryState = {
  profile: "Engineering & product decision-maker evaluating distributed systems, AI infrastructure, and developer tools.",
  stylePreferences: "Lead with a concrete verdict, include numbers/tradeoffs, cite primary docs/repos, skip fluff.",
  trustedDomains: ["slatedb.io", "rocksdb.org", "github.com", "developers.cloudflare.com", "tigrisdata.com"],
  avoidDomains: [],
  pinnedFacts: [],
  updatedAtIso: "",
};

/**
 * WorkspaceMemory — Virtual Object (key = workspaceId, default "default")
 * Letta / Hermes-style persistent, human-editable memory blocks stored 100% in Cairnflow S3 state.
 * Automatically injected into every `ResearchChat` turn so the agent remembers user context & pinned takeaways.
 */
export const workspaceMemory = service(
  "WorkspaceMemory",
  {
    async get(ctx: Context): Promise<{ memory: WorkspaceMemoryState }> {
      const stored = await ctx.get<WorkspaceMemoryState>("memory");
      return { memory: stored ?? DEFAULT_MEMORY };
    },

    async update(
      ctx: Context,
      patch: Partial<Pick<WorkspaceMemoryState, "profile" | "stylePreferences" | "trustedDomains" | "avoidDomains">>,
    ): Promise<{ memory: WorkspaceMemoryState }> {
      const cur = (await ctx.get<WorkspaceMemoryState>("memory")) ?? DEFAULT_MEMORY;
      const nowIso = await ctx.run("memory-updated-ts", () => new Date().toISOString());

      const next: WorkspaceMemoryState = {
        ...cur,
        profile: typeof patch.profile === "string" ? patch.profile.trim().slice(0, 600) : cur.profile,
        stylePreferences:
          typeof patch.stylePreferences === "string"
            ? patch.stylePreferences.trim().slice(0, 600)
            : cur.stylePreferences,
        trustedDomains: Array.isArray(patch.trustedDomains)
          ? patch.trustedDomains.map((d) => String(d).trim().toLowerCase()).filter(Boolean).slice(0, 15)
          : cur.trustedDomains,
        avoidDomains: Array.isArray(patch.avoidDomains)
          ? patch.avoidDomains.map((d) => String(d).trim().toLowerCase()).filter(Boolean).slice(0, 15)
          : cur.avoidDomains,
        updatedAtIso: nowIso,
      };

      ctx.set("memory", next);
      ctx.log.info("workspace-memory-updated", { key: ctx.key });
      return { memory: next };
    },

    async pinFact(
      ctx: Context,
      input: { text: string; sourceTitle?: string },
    ): Promise<{ memory: WorkspaceMemoryState; fact: PinnedMemoryFact }> {
      const cur = (await ctx.get<WorkspaceMemoryState>("memory")) ?? DEFAULT_MEMORY;
      const meta = await ctx.run("pin-meta", () => ({
        id: `mem_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
        pinnedAtIso: new Date().toISOString(),
      }));

      const fact: PinnedMemoryFact = {
        id: meta.id,
        text: String(input.text ?? "").trim().slice(0, 500),
        sourceTitle: input.sourceTitle?.trim().slice(0, 120),
        pinnedAtIso: meta.pinnedAtIso,
      };

      const next: WorkspaceMemoryState = {
        ...cur,
        pinnedFacts: [fact, ...cur.pinnedFacts].slice(0, 25),
        updatedAtIso: meta.pinnedAtIso,
      };
      ctx.set("memory", next);
      return { memory: next, fact };
    },

    async unpinFact(ctx: Context, input: { id: string }): Promise<{ memory: WorkspaceMemoryState }> {
      const cur = (await ctx.get<WorkspaceMemoryState>("memory")) ?? DEFAULT_MEMORY;
      const nowIso = await ctx.run("unpin-ts", () => new Date().toISOString());
      const next: WorkspaceMemoryState = {
        ...cur,
        pinnedFacts: cur.pinnedFacts.filter((f) => f.id !== input.id),
        updatedAtIso: nowIso,
      };
      ctx.set("memory", next);
      return { memory: next };
    },
  },
  {
    type: "VIRTUAL_OBJECT",
    handlerTypes: { get: "SHARED" },
    options: { trace: "runtime", logFlushMs: 2_000 },
  },
);
