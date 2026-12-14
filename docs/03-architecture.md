# 03 — System Architecture & Cairnflow Contracts

## 1. Architectural Principles

1. **Zero Database, Zero Redis, Zero External Queue:** All application state, chat histories, crawl queues, schedules, artifacts, and analytics live inside **one S3-compatible object storage bucket** managed by stateless Cairnflow nodes.
2. **Match Transport Mode to Workload:**
   - Interactive streaming and multi-step agents (`ResearchChat`, `BriefRadar`) run on **Node.js `serve()` in `BIDI_STREAM` mode (HTTP/2)** for live token streaming, immediate cooperative `stop()`, and instant reconnects.
   - Workflow sagas and webhook receivers (`PublishWorkflow`, `WebhookIngress`) run on **Vercel `fetchHandler` in `REQUEST_RESPONSE` mode** with `identityKeys` and `identityHosts`, proving Cairnflow's serverless adapter in real production.
   - HTML/PDF extraction, screenshot capture, and semantic diffing (`SourceExtractor`) run on the **Python SDK (`serve()`)**, proving polyglot orchestration over Cairnflow's language-neutral wire protocol.
3. **Zero Secrets in Browser, Zero Secrets in Journal:**
   - Cairnflow API keys (`invoke`, `view`, `admin`, `cluster-admin`) never leave the Next.js server proxy.
   - BYOK user LLM keys are **never placed in handler inputs or `ctx.run` return values** (which are persisted in the S3 journal). See Section 6 for the ephemeral secret resolution design.

---

## 2. End-to-End Topology

```text
                        ┌──────────────────────────────────────────┐
                        │  Browser (Next.js App Router + React)    │
                        │  • Research Studio (useChat resume:true) │
                        │  • X-Ray Drawer + Kill Switch + SQL UI   │
                        └────────────────────┬─────────────────────┘
                                             │ HTTPS (Same-origin /api/*)
                                             ▼
                        ┌──────────────────────────────────────────┐
                        │  Next.js BFF / Secure Proxy (Vercel)     │
                        │  • Session + Turnstile + SSRF guards     │
                        │  • Injects CAIRN_* keys server-side      │
                        │  • Unbuffered SSE passthrough            │
                        │  • 3–5s SWR cache for public POST /query │
                        │  • Chaos Controller (cooldown + SIGKILL) │
                        │  • Mounts /api/cairn/* (fetchHandler)    │
                        └───────┬──────────────────────────┬───────┘
                                │                          │
        (Ingress HTTP / SSE /   │                          │ (Control: SIGKILL
         POST /query / /cluster)│                          │  via Fly API / Docker)
                                ▼                          ▼
   ┌────────────────────────────────────────────────────────────────────┐
   │           2x Stateless Cairnflow Nodes (Fly.io / 2x VPS)           │
   │    ┌───────────────────────┐        ┌───────────────────────┐      │
   │    │  cairnflow-node-a     │        │  cairnflow-node-b     │      │
   │    │  (stateless, 0 disks) │◄──CAS──►  (stateless, 0 disks) │      │
   │    └───────────┬───────────┘        └───────────┬───────────┘      │
   └────────────────┼────────────────────────────────┼──────────────────┘
                    │ (conditional PUT / GET / LIST) │
                    ▼                                ▼
   ┌────────────────────────────────────────────────────────────────────┐
   │           1x Object Storage Bucket (Tigris / Cloudflare R2 / S3)   │
   │   Shared WAL • SlateDB Ranges • Journals • Segments • Artifacts    │
   │   Durable Queues • Schedules • Timers • Metering • Audit           │
   └────────────────────────────────────────────────────────────────────┘
                    ▲
                    │ Push HTTP/2 & HTTPS turns (signed with Ed25519 identityKeys)
   ┌────────────────┼──────────────────────┬────────────────────────────┐
   │                │                      │                            │
   ▼                ▼                      ▼                            ▼
┌──────────────────────┐  ┌──────────────────────────┐  ┌────────────────────────┐
│ apps/agent-ts        │  │ apps/web (/api/cairn)    │  │ apps/extractor-py      │
│ Node 22.18+ serve()  │  │ Vercel fetchHandler      │  │ Python 3.11+ serve()   │
│ Mode: BIDI_STREAM    │  │ Mode: REQUEST_RESPONSE   │  │ Mode: REQUEST_RESPONSE │
│                      │  │                          │  │                        │
│ • ResearchChat (VO)  │  │ • PublishWorkflow (WF)   │  │ • SourceExtractor (Svc)│
│ • BriefRadar (VO)    │  │ • WebhookIngress (Svc)   │  │   HTML/PDF/Screenshot  │
│ • PublicBriefs (VO)  │  │                          │  │   + Semantic Diff      │
│ • WorkspaceQuota(VO) │  │                          │  │                        │
│ • BriefDirectory(VO) │  │                          │  │                        │
│ • CrawlMonitor (Svc) │  │                          │  │                        │
└──────────────────────┘  └──────────────────────────┘  └────────────────────────┘
```

---

## 3. Service, Virtual Object, Workflow & Queue Contracts

### 3.1. `ResearchChat` — `chatObject` (TypeScript, `serve()`, `BIDI_STREAM`)
- **Key:** `chatId` (e.g. `wm_<ulid>`), invoked under `scope: "sandbox"` (public visitors) or `scope: "ws_<id>"` (BYOK).
- **Built-in Handlers:** `send` (exclusive), `active` (shared), `messages` (shared).
- **Configuration:**
  - `model`: `wrapLanguageModel({ model, middleware: cairnMiddleware(ctx) })`
  - `tools`: `cairnTools(ctx, tools, { approve: ["runDeepCrawl", "publishAndNotify"] })`
  - `stopWhen: stepCountIs(10)`, `onError: turn.onError`
  - `options: { retryPolicy: { maxAttempts: 4, onMaxAttempts: "PAUSE" }, inactivityTimeout: "120s" }`
- **Agent Tools:**
  1. `planResearch({ question, urls, subQueries })` — records the structured research plan in trace/journal for the Studio progress card.
  2. `searchWeb({ query, maxResults })` — calls a web search API (Tavily / Brave / Exa) inside `ctx.run`, honoring `abortSignal`.
  3. `extractSources({ urls, captureScreenshot })` — **Queue + Awakeable fan-out pattern**:
     - For each URL, creates a durable `ctx.awakeable()` and enqueues `{ url, awakeableId, captureScreenshot }` into the scoped durable queue `source-fetch` (`scope: "crawl"`).
     - Awaits `ctx.all(awakeables)`. While the queue drains under `maxInFlight: 6` and `ratePerSec: 4`, the parent `ResearchChat` invocation holds **0 RAM** and resumes cleanly as soon as all sources report back.
  4. `runDeepCrawl({ urls, reason, estimatedCostUsd })` *(requires Human Approval)* — suspends on a durable promise; if approved, enqueues the expanded URL batch; if rejected, the model receives `{ denied: true, reason }` and synthesizes using existing sources.
  5. `publishAndNotify({ title, summary, notifyWebhookUrl? })` *(requires Human Approval)* — triggers `PublishWorkflow`.
  6. `enableLivingRadar({ briefId, urls, cron, timeZone })` — calls `BriefRadar.configure` and registers a server-side schedule.

### 3.2. Scoped Durable Queue `source-fetch` & `source-fetch-dlq`
Provisioned idempotently at bootstrap with an `admin` key:

```ts
// Dead-letter queue kept paused for operator & /ops inspection
await client.queues.put(
  "source-fetch-dlq",
  {
    target: { service: "CrawlMonitor", handler: "inspectDeadLetter" },
    paused: true,
  },
  { scope: "crawl" },
);

// Primary extraction queue with durable maxInFlight, rate limit, DLQ, and failure callback
await client.queues.put(
  "source-fetch",
  {
    target: { service: "SourceExtractor", handler: "extractQueued" },
    maxInFlight: 6,
    ratePerSec: 4,
    burst: 8,
    deadLetterQueue: "source-fetch-dlq",
    onFailure: { service: "CrawlMonitor", handler: "onSourceFailed" },
  },
  { scope: "crawl" },
);
```

- When a URL fails terminally (404, SSRF block, size cap → `TerminalError`), `CrawlMonitor.onSourceFailed` resolves the parent's `awakeableId` with `{ ok: false, error }` so `ResearchChat` never hangs, while the structured failure envelope lands in `source-fetch-dlq` for visibility on `/ops`.

### 3.3. `SourceExtractor` — Plain Service (Python 3.11+ SDK, `serve()`)
- **Handler:** `extractQueued(ctx, payload: { url, awakeableId?, captureScreenshot, prevHash? })`
  1. Validates URL against SSRF rules (rejects non-HTTPS, private/loopback/metadata IPs with `TerminalError(..., 400)`).
  2. `await ctx.run("fetch_and_parse", ...)` downloads the document (10s timeout, 5 MiB cap) and extracts clean Markdown (`trafilatura` / `pypdf`).
  3. If `captureScreenshot` is true: `await ctx.run("capture_screenshot", ...)` renders a PNG screenshot and stores it via `ctx.artifact.put(png_bytes, content_type="image/png")`.
  4. Stores the full extracted Markdown via `ctx.artifact.put(md_bytes, content_type="text/markdown")` to keep journal payloads tiny.
  5. Computes `contentHash` (SHA-256) and diff summary if `prevHash` was supplied.
  6. If `awakeableId` is present, resolves it with `{ ok: true, invocationId: ctx.invocation_id, title, excerpt, contentHash, artifacts }`.
- *Phased rollout:* Phase 1 starts with a minimal TypeScript `SourceExtractor` inside `apps/agent-ts` for fast shipping; Phase 3 swaps the exact same service contract to `apps/extractor-py` without changing a single line in `ResearchChat`.

### 3.4. `BriefRadar` — Virtual Object (TypeScript, `serve()`)
- **Key:** `briefId`.
- **State:**
  - `config`: `{ title, urls, cron, timeZone, scheduleName, notifyWebhookUrl? }`
  - `lastSnapshot`: `{ checkedAtMs, hashesByUrl, latestSummary, latestArtifacts }`
  - `history`: versioned diff timeline (automatically spills to Segmented Values when large).
  - `pendingUpdate`: `{ changeId, diffSummary, detectedAtMs, approved?: boolean } | null`
- **Handlers:**
  - `configure(ctx, input)` *(exclusive)*: persists config and creates/updates schedule `radar-<briefId>` targeting `BriefRadar/tick?key=<briefId>` (`overlap: "allow"` for keyed targets).
  - `tick(ctx)` *(exclusive)*:
    1. Reads `ctx.schedule?.at` as the deterministic business timestamp.
    2. Re-extracts monitored URLs and compares hashes against `lastSnapshot.hashesByUrl`.
    3. If unchanged, logs `no-change` via `ctx.log` and exits cheaply.
    4. If changed, summarizes the diff via `ctx.run`, records `pendingUpdate`, notifies the user, and waits via `ctx.race([ctx.promise("approve-" + changeId).get(), ctx.sleep(24 * 3600 * 1000)])`.
    5. If 24 hours elapse without a decision, sends one reminder and resumes waiting on `ctx.promise(...)` (0 RAM).
    6. Once approved, appends to `history` and calls `PublishWorkflow` to update the public Living Brief.
  - `getSummary(ctx)` *(shared)*: non-blocking read for UI rendering.

### 3.5. `PublishWorkflow` — Workflow (**Vercel `fetchHandler`**, `REQUEST_RESPONSE`)
- **Mount:** `apps/web/src/app/api/cairn/[...path]/route.ts`.
- **Required security options:** `identityKeys: [process.env.CAIRN_IDENTITY_KID!]`, `identityHosts: [process.env.VERCEL_PUBLIC_HOST!]`.
- **Key:** `publishId` (`<briefId>-v<version>`).
- **Handler `run(ctx, input)` (Saga with Compensation):**

```ts
const compensations: Array<() => Promise<void>> = [];
try {
  // Step 1: Reserve workspace quota atomically on Virtual Object
  await ctx.call("WorkspaceQuota", "reservePublish", { briefId }, { key: input.workspaceId });
  compensations.push(async () => {
    await ctx.call("WorkspaceQuota", "releasePublish", { briefId }, { key: input.workspaceId });
  });

  // Step 2: Persist immutable public brief snapshot + artifact references
  const slug = await ctx.call("PublicBriefs", "publishVersion", input.snapshot, { key: input.slug });
  compensations.push(async () => {
    await ctx.call("PublicBriefs", "unpublishVersion", { version: input.version }, { key: input.slug });
  });

  // Step 3: External notification (supports demo toggle to trigger TerminalError rollback)
  if (input.notifyWebhookUrl) {
    await ctx.run("deliver-webhook", () =>
      deliverSignedWebhook(input.notifyWebhookUrl!, {
        slug,
        title: input.title,
        simulateFail: input.simulateFail,
      }),
    );
  }

  await ctx.set("result", { status: "published", slug });
  return { status: "published", slug };
} catch (err) {
  if (err instanceof TerminalError) {
    for (const undo of compensations.reverse()) {
      await undo();
    }
    await ctx.set("result", { status: "rolled_back", reason: err.message });
  }
  throw err;
}
```

### 3.6. Zero-DB Data Objects (`PublicBriefs`, `WorkspaceQuota`, `BriefDirectory`)
- `PublicBriefs` (key = `slug`): stores published report Markdown, artifact links (`{ invocationId, sha256, contentType, label }`), and revision history. `get` is `shared` for fast concurrent reads.
- `WorkspaceQuota` (key = `workspaceId`): serializes quota/budget reservations without external database locks.
- `BriefDirectory` (key = `"global"`): maintains the latest 100 public briefs for the landing gallery, supplemented by `POST /query` over `sys_object` / `sys_invocation`.

---

## 4. Secure BFF Proxy & Real Chaos Controller (`apps/web`)

### 4.1. BFF Proxy Routes
Following Cairnflow's security guidelines (keys stay on the server; SSE streams are never buffered):

| Next.js Route | Upstream Cairnflow Target | Key Role | Notes |
| :--- | :--- | :--- | :--- |
| `/api/chat-proxy/[...path]` | `/invoke/ResearchChat/*`, `/promises/ResearchChat/*`, `/invocations/*/streams/ui`, `/invocations/*/cancel` | `invoke` | Strictly allowlists only the 6 `chatObject` routes; injects `x-cairn-forward: leader`; forwards `Idempotency-Key` & `Last-Event-ID`; streams SSE with `X-Accel-Buffering: no`. |
| `/api/artifacts/[invId]/[sha]` | `GET /invocations/{invId}/artifacts/{sha}` | `invoke` | Authorizes access then streams bytes with `Cache-Control: public, max-age=31536000, immutable` (content-addressed SHA-256). |
| `/api/xray/session/[chatId]` | `POST /query` + `GET /cluster` | `view` / `cluster-admin` | Aggregates journal, spans, segmented storage (`sys_value`), and active range leader for the open session. |
| `/api/xray/sql` | `POST /query` | `view` | Enforces read-only `SELECT`, 5s timeout, IP rate limit, and 3–5s SWR cache for public presets. |
| `/api/chaos/kill` | Fly Machines API / Local Docker Supervisor | Internal | Triggers real `SIGKILL` against the active range leader (Section 4.2). |

### 4.2. Safe & Real `Kill Active Node (kill -9)` Flow
The kill switch performs a **genuine `SIGKILL`** while remaining safe for public internet traffic:

1. **Pre-Flight Guards:**
   - Verifies Turnstile token + enforces a **45-second global cooldown**.
   - Polls `GET /health` across all cluster nodes (`node-a`, `node-b`) and **requires at least 2 healthy nodes** before allowing a kill.
2. **Leader Lookup:**
   - Queries `SELECT range FROM sys_invocation WHERE id = $1` via `POST /query`.
   - Calls `GET /cluster` to identify which node currently leads that range and its current `term`.
3. **Real `SIGKILL` Execution:**
   - **Local (`docker-compose.yml`):** runs `docker kill -s KILL cairnflow-node-a` and schedules `docker start cairnflow-node-a` 8 seconds later.
   - **Production (Fly.io):** calls Fly Machines API `POST /v1/apps/{app}/machines/{machine_id}/signal` with `{"signal": "SIGKILL"}` (auto-restarted after 8–10 seconds so the cluster returns to 2/2 healthy for the next visitor).
4. **Live UI Feedback:**
   - Returns `{ killedNode, range, oldTerm, killedAtMs }` immediately.
   - The browser receives Cairnflow's SSE `moved` / `reset` events and automatically reconnects to the new leader, while X-Ray polls `/cluster` every 500ms until `term > oldTerm`, displaying exact failover duration and highlighting already-committed steps as **`replayed · 0 ms · $0`**.

---

## 5. Production SQL Queries (`POST /query`)

Every query matches Cairnflow's documented `sys_*` schema:

1. **Live Journal of Active Turn:**
   ```sql
   SELECT index, name, payload_len, entry_lite
   FROM sys_journal
   WHERE id = $1
   ORDER BY index
   ```
2. **Token & Latency Spans (`llm` and `tool` calls):**
   ```sql
   SELECT name, status, input_tokens, output_tokens, step, attempt, start_ts, end_ts
   FROM sys_span
   WHERE id = $1
   ORDER BY step, attempt
   ```
3. **Segmented Storage Meter:**
   ```sql
   SELECT holder_kind, count(*) AS segment_count, sum(len) AS total_bytes
   FROM sys_value
   WHERE service = 'ResearchChat' AND key = $1
   GROUP BY holder_kind
   ```
   Paired with:
   ```sql
   SELECT state_key, value_len
   FROM sys_state
   WHERE service = 'ResearchChat' AND key = $1
   ```
4. **Pending Human Approvals:**
   ```sql
   SELECT name, waiter_id
   FROM sys_promise_waiter
   WHERE service = 'ResearchChat' AND key = $1
   ```
5. **Zero-DB `/ops` Counts (in-memory, zero storage reads):**
   ```sql
   SELECT service, handler, class, sum(count) AS total
   FROM sys_invocation_counts
   GROUP BY service, handler, class
   ORDER BY total DESC
   ```
6. **Handler Performance & Hourly Metering:**
   ```sql
   SELECT service, handler, sum(turns) AS turns, max(p50_ms) AS p50_ms, max(p99_ms) AS p99_ms
   FROM sys_handler_stats
   GROUP BY service, handler
   ORDER BY p99_ms DESC
   ```
   ```sql
   SELECT hour, invocations, steps, run_ms, input_tokens, output_tokens, units
   FROM sys_metering
   ```
7. **Queues, Schedules & Deployments:**
   ```sql
   SELECT name, scope, backlog, in_flight, backlog_bytes, rate_per_sec, max_in_flight, last_error
   FROM sys_queue
   ```
   ```sql
   SELECT name, service, handler, paused, next_at, fired, missed, skipped
   FROM sys_schedule
   ```
   ```sql
   SELECT id, endpoint, protocol_mode, current_for, pinned
   FROM sys_deployment
   ```

---

## 6. BYOK Secret Handling (Zero Secrets in Journal)

- **Hard invariant:** User LLM API keys must never enter Cairnflow invocation inputs, state, or `ctx.run` return values because journals are durably stored in the bucket and queryable via `sys_journal`.
- **Waymark pattern:**
  - BYOK keys live only in ephemeral server-side memory (never in Cairnflow invocation inputs, Virtual Object state, or S3 journals) when making outbound provider calls.

---

## 7. Production Deployment & Estimated Monthly Cost

| Component | Target Platform | Est. Cost / Month | Notes |
| :--- | :--- | :--- | :--- |
| **2x Stateless Cairnflow Nodes** | Fly.io (`shared-cpu-1x`, 512MB–1GB RAM, **0 volumes**) | ~$6 – $12 | Official `ghcr.io/cairnflowdev/cairnflow:v0.1.0-beta.0` image |
| **1x Object Storage Bucket** | Tigris (co-located with Fly.io) or Cloudflare R2 | ~$0 – $5 | Stores WAL, SlateDB ranges, segments, queues, artifacts |
| **`apps/web` + `fetchHandler`** | Vercel (Hobby / Pro) | $0 – $20 | Studio UI, BFF Proxy, `PublishWorkflow` & `WebhookIngress` |
| **`apps/agent-ts`** | Fly.io (`shared-cpu-1x`, 512MB, HTTP/2 h2c) | ~$3 – $6 | Long-running `serve()` for `BIDI_STREAM` |
| **`apps/extractor-py`** (Phase 3) | Fly.io (`shared-cpu-1x`, 512MB) | ~$3 – $6 | Python SDK `serve()` |
| **Database / Redis / Queue** | **None** | **$0** | Replaced entirely by Cairnflow + Object Storage |

**Total estimated infrastructure cost (excluding LLM usage):** **~$12 – $25 / month** for a real 2-node HA cluster capable of surviving live `kill -9` chaos.
