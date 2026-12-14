# Waymark

**Durable AI Deep-Research & Living Radar Studio — running on 1 S3 bucket, 0 databases, 0 Redis, and 0 external queues.**

Waymark is an open-source AI deep-research workspace and real-world flagship application built on [Cairnflow](https://cairnflow.dev) (`v0.1.0-beta.2`). Every multi-agent research session, human-in-the-loop plan gate, parallel specialist fan-out, S3-verified citation snapshot, deliverables canvas (Brief + Comparison Matrix + Slide Deck), weekly Living Radar schedule, publish saga, and live SQL observatory runs strictly on **stateless Cairnflow nodes backed by a single S3-compatible bucket**.

> **Why "Waymark"?** A *cairn* is a stack of stones marking a trail; a *waymark* is the sign that guarantees you never lose your progress — even when you `kill -9` the active server mid-stream.

---

## Key Capabilities

- **Plan-First Multi-Agent Research (`0 B RAM` Human Gate):** Proposes sub-queries, target URLs, and deliverables (`Brief`, `Matrix`, `Slide Deck`) and suspends on a Cairnflow Durable Promise (`ctx.promise`) holding zero compute or RAM until you edit & launch (or skip via Auto-Pilot).
- **Parallel Specialist Sub-Agents (`ctx.all`):** Fans out 4 isolated specialists (`Systems Architect`, `Benchmarks & Cost Analyst`, `Ecosystem & Production Scout`, `Risk & Failure-Mode Critic`) concurrently, each gathering live web sources and S3 evidence artifacts in a clean context window.
- **Deliverables Studio & Citation Proof Drawer:** Generates an Executive Brief, an interactive sortable/filterable **Comparison Matrix** (CSV/JSON export), and a presentation-ready **Slide Deck** (standalone HTML/PDF export). Every inline citation `[1]` opens an immutable **S3 SHA-256 Verified Evidence Drawer**.
- **Bring Your Own Sources (BYO Docs), Playbooks & Workspace Memory:** Upload private PDF/Markdown/TXT/CSV/JSON files (`SessionSources` Virtual Object + S3 Artifacts), run reusable research templates (`PlaybookLibrary` VO), and pin cross-session engineering facts (`WorkspaceMemory` VO).
- **Living Radar & Webhooks:** Turn any brief into a scheduled monitor (`Cairnflow Schedules`) with side-by-side visual diffs, impact classification (`LOW / MEDIUM / HIGH`), human approval gates (`ctx.race([ctx.promise, ctx.sleep])`), and outbound Slack / Discord / Telegram webhooks.
- **Glass-Box Cairnflow X-Ray & Real `SIGKILL` Failover:** Inspect live execution waterfalls, LLM token burn per step, S3 storage breakdown, Durable Queue & DLQ pressure, and read-only **Live SQL (`POST /query`)** — plus a real **`Kill Active Node`** control (`docker kill -s KILL`) that triggers genuine range-lease failover mid-stream while replaying completed LLM calls at `$0 / 0 ms`.
- **One-Click LLM Provider & Model Settings (Zero-Secret Journal Guarantee):** Built-in UI settings for **OpenAI, Anthropic, Google Gemini, Z.ai (GLM), OpenRouter, Ollama (local), and Custom OpenAI-compatible endpoints** with live `Test Connection`. API keys stay strictly in ephemeral server memory and are **never** written to Cairnflow journals, Virtual Objects, S3 artifacts, or browser storage.

---

## Architecture (13 Cairnflow Services · 0 Databases)

| Runtime | Protocol Mode | Services |
| :--- | :--- | :--- |
| **`apps/agent-ts`** (Node.js 22+ `serve()`) | `BIDI_STREAM` (HTTP/2) | `ResearchChat` (`chatObject`), `SpecialistAgent`, `SessionSources`, `PlaybookLibrary`, `WorkspaceMemory`, `SourceExtractor`, `CrawlMonitor`, `BriefRadar`, `WorkspaceQuota`, `PublicBriefs`, `BriefDirectory` |
| **`apps/web/src/app/api/cairn`** (Next.js App Router `fetchHandler`) | `REQUEST_RESPONSE` | `PublishWorkflow` (3-step Saga with `TerminalError` rollback), `WebhookIngress` (idempotent webhook delivery) |
| **Cairnflow Cluster (`infra/docker-compose.yml`)** | `v0.1.0-beta.2` | 2 stateless nodes (`node-a`, `node-b`, 4 ranges) + 1× SeaweedFS S3 bucket (`waymark`) + scoped Durable Queues (`crawl/source-fetch` & `crawl/source-fetch-dlq`) |

---

## Quickstart (Local 2-Node Cluster)

### Prerequisites
- **Node.js** `>= 22.18` (uses native `--experimental-strip-types`)
- **pnpm** `>= 9`
- **Docker** (with Docker Compose v2)
- An API key for any OpenAI-compatible LLM provider (**OpenAI, Anthropic, Gemini, Z.ai, OpenRouter**), or local **Ollama** (no key required)

### 1. Clone & Configure

```bash
git clone https://github.com/cairnflowdev/waymark.git
cd waymark
cp .env.example .env
pnpm install
```

Edit `.env` to set `LLM_BASE_URL`, `LLM_API_KEY`, and `LLM_MODEL` (or leave them unset and configure directly inside the **LLM Settings** modal in the browser UI).

### 2. Start the 2-Node Cairnflow Cluster + S3

```bash
pnpm infra:up
```

This starts `waymark-seaweedfs` (S3 on `:8333`) and two stateless Cairnflow `v0.1.0-beta.2` nodes (`cairnflow-node-a` on `:8080`, `cairnflow-node-b` on `:8090`).

### 3. Start the Agent Service, Bootstrap, and Launch the Web Studio

Open two terminals (or run `dev:agent` in the background):

```bash
# Terminal 1 — Start the Cairnflow BIDI_STREAM agent service (:9080 + local settings :9081)
pnpm dev:agent
```

```bash
# Terminal 2 — Register deployments, Ed25519 identity, scoped keys, Durable Queues & flow control
pnpm bootstrap

# Start the Next.js 15 Research Studio (:3000)
pnpm dev:web
```

Open **[http://localhost:3000](http://localhost:3000)**!

- **Trailhead:** `http://localhost:3000/` — Launch missions, manage Playbooks & Workspace Memory, switch LLM providers.
- **Research Studio:** `http://localhost:3000/w/<chatId>` — Plan Gate, parallel Specialists, Deliverables Canvas (`Brief / Matrix / Slides`), Citation Proof Drawer, X-Ray & `Kill Active Node`.
- **System Observatory:** `http://localhost:3000/ops` — Cluster ranges, Durable Queue/DLQ metrics, p50/p99 handler latency, deployments, schedules, and Live SQL Explorer.

> **Try the 60-second `kill -9` failover test:** Launch any research mission, open the right-hand **X-Ray** panel, and click **`Kill node-a`** (or **`Kill node-b`**) while the agent is actively streaming. Watch the surviving peer take over the range lease and resume from the S3 journal without losing a single completed LLM call.

---

## LLM Provider & Web Search Configuration

Click the **LLM Settings** button in the top bar of Trailhead or Research Studio at any time to switch providers or test connectivity:

| Provider | Base URL | Suggested Models | Notes |
| :--- | :--- | :--- | :--- |
| **OpenAI** | `https://api.openai.com/v1` | `gpt-4.1`, `gpt-4.1-mini`, `o4-mini` | Official API |
| **Anthropic** | `https://api.anthropic.com/v1` | `claude-sonnet-4-20250514`, `claude-3-5-haiku-latest` | Anthropic OpenAI-compatible endpoint |
| **Google Gemini** | `https://generativelanguage.googleapis.com/v1beta/openai` | `gemini-2.5-pro`, `gemini-2.5-flash` | Official Gemini OpenAI-compatible endpoint |
| **Z.ai (GLM)** | `https://api.z.ai/api/coding/paas/v4` | `glm-5.4`, `glm-5.3-flash`, `glm-4.7` | Also unlocks built-in Z.ai Web Search (`search-prime`), Web Reader & Zread GitHub MCP |
| **OpenRouter** | `https://openrouter.ai/api/v1` | `anthropic/claude-sonnet-4`, `openai/gpt-4.1`, `deepseek/deepseek-r1` | Unified multi-model gateway |
| **Ollama** | `http://127.0.0.1:11434/v1` | `qwen3:32b`, `llama3.3`, `deepseek-r1:14b` | Local inference, zero API key required |
| **Custom** | Any `http(s)://...` | Any model ID | Works with vLLM, LiteLLM, Groq, Together, etc. |

**Web Search priority:** `Tavily` (if `TAVILY_API_KEY` is set) → `Z.ai search-prime` (automatic when using Z.ai) → free `DuckDuckGo` HTML fallback.

---

## Repository Layout

```text
waymark/
├── apps/
│   ├── web/                   # Next.js 15 + React 19 + Tailwind CSS v4 + shadcn/ui (Radix)
│   │   ├── src/app/           # Trailhead (/), Studio (/w/[chatId]), Observatory (/ops), Public Brief (/brief/[slug]), BFF & Cairnflow fetchHandler API routes
│   │   └── src/components/    # ResearchStudio, DeliverablesCanvas, XRayDrawer, LlmSettingsModal, MemoryDrawer, CitationProofDrawer, ui/
│   └── agent-ts/              # Node.js 22+ Cairnflow BIDI_STREAM endpoint (11 services + local ephemeral LLM settings server)
├── infra/
│   ├── docker-compose.yml     # 2-node stateless Cairnflow v0.1.0-beta.2 cluster + SeaweedFS S3
│   └── bootstrap/setup.ts     # Idempotent cluster bootstrap (keys, deployments, queues, flow control)
├── docs/                      # Architecture, PRD, design system & roadmap
├── .env.example               # Multi-provider configuration template
└── LICENSE                    # MIT
```

## Documentation Map

| Document | Purpose |
| :--- | :--- |
| [`docs/01-research.md`](docs/01-research.md) | Positioning, competitive landscape, and Cairnflow capability matrix |
| [`docs/02-prd.md`](docs/02-prd.md) | Product requirements, user flows, and public launch abuse protection |
| [`docs/03-architecture.md`](docs/03-architecture.md) | Service/Object/Workflow/Queue contracts, BFF proxy, SQL queries, deployment topology |
| [`docs/04-design-system.md`](docs/04-design-system.md) | Calm Obsidian Craft visual tokens, typography, and component architecture |
| [`docs/05-roadmap.md`](docs/05-roadmap.md) | Phased build plan and launch playbook |

---

## Scripts

```bash
pnpm infra:up      # Start 2-node Cairnflow v0.1.0-beta.2 + SeaweedFS S3
pnpm infra:down    # Stop containers (keeps S3 data volume)
pnpm infra:reset   # Stop containers and wipe local S3 volume
pnpm bootstrap     # Provision scoped keys, deployments, queues & flow-control rules
pnpm dev:agent     # Run TypeScript agent backend in watch mode (:9080 / :9081)
pnpm dev:web       # Run Next.js Studio UI (:3000)
pnpm typecheck     # Type-check all workspace packages
pnpm build         # Production build across all packages
```

## License

[MIT](LICENSE)
