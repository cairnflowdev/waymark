# 05 — Phased Build Roadmap & Launch Playbook

## 1. Execution Strategy: Ship in 3 Public Waves

Rather than building everything silently for months, each phase ends with a **live production milestone** and a **dedicated public engineering narrative** that sustains momentum across 3–4 weeks.

---

## Phase 1 (Week 1) — Core Viral MVP: *“Research + Live `kill -9` on Real Object Storage”*

### Engineering Scope
1. **Local & Production Infrastructure:**
   - `infra/docker-compose.yml`: 2 stateless Cairnflow nodes (`ghcr.io/cairnflowdev/cairnflow:v0.1.0-beta.0`) + local SeaweedFS/MinIO.
   - `infra/fly/`: 2 stateless Fly.io nodes (**0 attached volumes**) backed by **one real Tigris or Cloudflare R2 bucket**.
   - `infra/bootstrap/setup.ts`: idempotent registration of deployments, scoped durable queues (`source-fetch`, `source-fetch-dlq`), and `sandbox` flow-control rules.
2. **Agent Backend (`apps/agent-ts` — Node.js 22.18+, `serve()`, `BIDI_STREAM`):**
   - `ResearchChat` (`chatObject`) with `cairnMiddleware` + `cairnTools` (`planResearch`, `searchWeb`, `extractSources`, `runDeepCrawl` [approve]).
   - Initial TypeScript `SourceExtractor` (SSRF-safe fetch, Markdown extraction, screenshot/HTML capture via `ctx.artifact.put`) wired to the `source-fetch` scoped queue (`maxInFlight: 6`, `ratePerSec: 4`) + `CrawlMonitor` failure callback.
3. **Web Studio & X-Ray (`apps/web` — Next.js App Router):**
   - Trailhead landing `/` with 3 one-click live presets (no login) + Cloudflare Turnstile.
   - Workspace `/w/[chatId]` using `useChat({ transport: cairnChatTransport(...), resume: true })`, `Stop` button, Evidence Artifact Strip, and Approval Card (with `Copy approve cURL`).
   - Hardened BFF Proxy (strict 6-route allowlist for `chatObject`, unbuffered SSE passthrough, content-addressed `/api/artifacts/[invId]/[sha]` route).
   - **X-Ray Drawer** with live `/cluster` topology, real **`⚡ Kill Active Node (kill -9)`** switch (45s cooldown, `>= 2` healthy node guard), Journal & Token Spans tab (`sys_journal`, `sys_span`), and Segmented Storage Meter (`sys_value`, `sys_state`).

### Phase 1 Ship Gate
- [ ] Click `Kill Active Node` mid-research: `node-a` receives real `SIGKILL`, `node-b` takes over lease, completed steps display `replayed · 0 ms`, and the browser stream recovers cleanly.
- [ ] Reload the page and open the session on mobile 3+ minutes after entering approval wait: approval buttons render cleanly from `transport.messages()`.
- [ ] Click `Stop` mid-generation: provider request aborts immediately and partial text stays in chat history.
- [ ] Fire 20 concurrent sandbox requests: Cairnflow Flow Control caps spend cleanly and UI displays the `429 throttled` queued state gracefully.

### Marketing Wave #1 — **Show HN + X Launch**
- **Title idea:** `Show HN: Waymark – Deep research agents on 1 S3 bucket, 0 DBs (try killing our server)`
- **45-Second Launch Video Script (X / GitHub README / Show HN comment):**
  - `0:00–0:08`: Open Waymark, click the *"SlateDB vs RocksDB"* preset. Highlight pill: *"2 stateless nodes · 1 S3 bucket · 0 databases"*.
  - `0:08–0:18`: Agent fans out 5 sources through the scoped Durable Queue; evidence PNGs appear; report starts streaming token-by-token.
  - `0:18–0:28`: Cursor clicks **`⚡ Kill node-a (kill -9)`**. `node-a` flashes red `KILLED` → `node-b` takes over the range lease → prior LLM calls flash **`↺ replayed · 0 ms · $0`** → stream resumes seamlessly.
  - `0:28–0:38`: Agent suspends on Human Approval (`0 B RAM`); paste `Copy approve cURL` into a terminal → browser immediately resumes and finishes.
  - `0:38–0:45`: Show live demo URL + GitHub repo + `cairnflow.dev`.

---

## Phase 2 (Week 2) — Long-Lived Radars, Vercel `fetchHandler` & Zero-DB Observatory

### Engineering Scope
1. **Production Vercel `fetchHandler` (closing a major verification gap on `cairnflow.dev`):**
   - Mount `apps/web/src/app/api/cairn/[...path]/route.ts` with `@cairnflow/sdk/fetch`, `identityKeys`, and `identityHosts`.
   - Implement **`PublishWorkflow`** (3-step Saga with `TerminalError` compensation + interactive rollback demo toggle) and **`WebhookIngress`** (GitHub Release / Slack button webhooks with `Idempotency-Key`).
2. **Living Radar (`BriefRadar` Virtual Object + Server-Side Schedules + `ctx.sleep`):**
   - *"Turn into Living Radar"* modal with cron + IANA timezone picker + *"Trigger check now"* button.
   - Change detection → diff summary → approval promise + `ctx.sleep(24h)` reminder → auto-publish on approval.
3. **Public Shareable Briefs (`/brief/[slug]`) & Zero-DB Directory:**
   - Virtual Objects `PublicBriefs`, `WorkspaceQuota`, and `BriefDirectory`.
   - Shareable `/brief/[slug]` page with **Report**, **Evidence Gallery**, and **Cairnflow Journal & Trace** tabs.
4. **Zero-DB System Observatory (`/ops`):**
   - 100% powered by cached `POST /query`: `sys_invocation_counts`, `sys_deployment`, `sys_queue`, `sys_schedule`, `sys_handler_stats`, `sys_metering`, `sys_artifact_bytes` + interactive read-only SQL Explorer.

### Marketing Wave #2 — **Deep Technical Architecture Post**
- **Article:** *“Running a multi-agent AI app on 1 S3 bucket with zero databases: real latency, real bills, and where Zero-DB breaks”*
- **Key Proof Points:**
  - Real p50/p95 step latency on Tigris/R2.
  - Real first-week object storage bill under live Show HN traffic.
  - Side-by-side comparison in one live cluster: `serve()` `BIDI_STREAM` vs **Vercel `fetchHandler`** `REQUEST_RESPONSE` (enabling removal of the *"not yet tested on Vercel"* note on `cairnflow.dev`).
  - Candid analysis of where Virtual Objects + `POST /query` shine versus where a relational database still wins.

---

## Phase 3 (Week 3) — Polyglot Python SDK, Live Versioning Drill & BYOK

### Engineering Scope
1. **Move `SourceExtractor` to Python SDK (`apps/extractor-py`):**
   - Implement with `pip install cairnflow` (Python 3.11+, `serve()`), using `trafilatura`/`pypdf`, Playwright screenshots, and `ctx.artifact.put`.
   - Register the Python deployment onto the **same Cairnflow cluster** — proving TypeScript `ResearchChat` invokes Python `SourceExtractor` through a Durable Queue with zero caller changes.
2. **Live Production Versioning Drill (`replay-check`, `pinnedInvocations`, `migrate`):**
   - With real sleeping `BriefRadar` schedules and pending approvals on `dp_v1`, deploy `agent-ts` `v2` to a new URL.
   - Run `POST /deployments/{dp_v2}/replay-check`, inspect `pinned` counts in `sys_deployment`, and migrate a live invocation with `POST /invocations/{id}/migrate`.
3. **BYOK Mode & One-Click Data Purge:**
   - Allow users to supply their own LLM API key for stronger models and personal Living Radars without storing secrets in journals.
   - Add **"Purge all my workspace data"** wired to Cairnflow purge APIs.

### Marketing Wave #3 — **Honest Dogfooding Postmortem**
- **Article:** *“30 days dogfooding my own durable execution engine — what felt magical and every rough edge I fixed”*
- **Why it works:** Engineers trust maintainers who publish real warts alongside the commits and release notes that fixed them.

---

## 2. Launch & Showcase Checklist

After each phase:
1. Publish verified production benchmarks, Vercel `fetchHandler` deployment guides, and Zero-DB architecture walkthroughs.
2. Link **Waymark** directly from `cairnflow.dev` as the interactive live showcase where anyone can test `kill -9` in 10 seconds.
