# 01 — Research, Positioning & Viral Strategy

## 1. Dual Purpose of Waymark

Waymark is neither a throwaway toy demo nor an unrelated side SaaS. It serves **two tightly coupled goals** for [Cairnflow](https://cairnflow.dev) at `v0.1.0-beta.0`:

1. **Real-World Dogfooding & Refinement**
   - Build and operate a production application strictly as an **external user** of Cairnflow (`ghcr.io/cairnflowdev/cairnflow`, `npm install @cairnflow/sdk`, `pip install cairnflow`) using only the public documentation.
   - Close the concrete real-world verification gaps currently noted on `cairnflow.dev`:
     - Run `fetchHandler` in production on **Vercel** (and verify Cloudflare Workers behavior).
     - Run `BIDI_STREAM` (HTTP/2) in production on **Fly.io**.
     - Measure real p50/p95 step latency and monthly PUT/GET bills on **real object storage** (Tigris / Cloudflare R2 / AWS S3).
     - Exercise the hardest operational workflow in durable execution: **deploying breaking code while approvals and schedules are sleeping** (`replay-check`, `pinnedInvocations`, `migrate`).
     - Map the exact **Zero-DB boundary**: where Cairnflow Virtual Objects + `POST /query` completely replace a database, and where a sidecar database becomes necessary.
2. **High-Leverage Open-Source Developer Marketing**
   - Turn abstract runtime guarantees (*diskless durable execution, CAS lease takeover, segmented state values, zero-RAM human approvals, S3-only state*) into a **30-second visceral experience** that engineers can touch, break on purpose (`kill -9`), share with teammates, and debate on Hacker News, X, and Reddit.

---

## 2. Why Most Durable Execution Demos Don't Go Viral

Looking at typical showcases across Temporal, Restate, Inngest, and agent frameworks:

| Common Demo Pattern | Marketing Weakness | Dogfooding Weakness |
| :--- | :--- | :--- |
| **Order / Payment / Flight Booking toy** | Overused textbook example; no reason for a developer to use it for real work. | Never exercises token streaming, multi-megabyte chat state, or real LLM latency/cost. |
| **Local `docker compose up` repo only** | High friction — >95% of HN/X readers bounce before cloning a repo. | Never tests real proxies, TLS/HTTP2, cold starts, or real S3 latency. |
| **Standard AI app that hides the engine** | Looks identical to hundreds of ChatGPT/Perplexity wrappers; users never *see* durability happen. | Fails to create an unforgettable "aha!" moment for the underlying runtime. |

### The 4-Part Formula Behind Viral Infrastructure Showcases

Infrastructure showcases that catch fire on Hacker News and X (live cluster chaos demos, SQLite/Litestream showcases, zero-DB architecture deep dives) share four traits:

1. **Immediate visceral proof in under 30 seconds (no signup wall):** Land on the page, trigger a real multi-step run in one click, and **personally hit `kill -9`** to watch the system survive live.
2. **A sharp, falsifiable architectural thesis:** *"0 databases, 0 Redis, 0 external queues — an entire multi-agent studio running on 2 stateless nodes and 1 S3/R2 bucket for ~$15/month."* This sparks serious engineering debate.
3. **Genuine standalone utility:** Visitors walk away with something useful — a real **citation-backed Deep Research brief with visual webpage evidence** (e.g., auditing a GitHub repo or comparing storage engines) that can become an **automated weekly Living Radar**.
4. **Radical telemetry & honesty:** Expose live journals, token spans, segmented-state bytes, read-only SQL queries, and follow up with public write-ups showing real object-store bills and every rough edge encountered.

---

## 3. Market Gap & Positioning

| Category / Examples | Strength | Gap Waymark Exploits |
| :--- | :--- | :--- |
| **Perplexity Deep Research / OpenAI Deep Research** | Polished research synthesis | Closed source, expensive, no automated weekly "living brief" updates, no self-hosting, no webhook/Slack approval integration. |
| **Open-Source Deep Research (STORM, GPT-Researcher, Firecrawl starters)** | Open source, easy local scripts | Fragile: a crash on step 8 of 12 restarts from scratch and **pays for every LLM call twice**; no multi-day zero-RAM approvals; requires Postgres + Redis + Celery/BullMQ for production. |
| **Temporal / Restate / Inngest AI demos** | Proven durable execution | None combine "1 S3 bucket, 0 DBs" + built-in SQL over invocations + automatic segmented values for huge chat histories + a live public `kill -9` chaos button in a real AI studio. |

**One-sentence positioning:**
> *Waymark is an open-source AI Deep-Research & Living Radar studio backed by a single object-storage bucket — where every research run survives `kill -9`, sleeps on human approvals with 0 RAM, and keeps itself up to date every week.*

---

## 4. 100% Cairnflow Capability Coverage Matrix

Every major Cairnflow primitive plays an **essential product role** in Waymark:

| # | Cairnflow Capability | Natural Product Role in Waymark | Real-World Question to Answer |
| :--- | :--- | :--- | :--- |
| 1 | **Diskless / S3-only (Zero DB, Zero Redis)** | All state, chat history, queues, schedules, artifacts, and analytics live in one R2/Tigris/S3 bucket | What is real p50/p95 latency and monthly PUT/GET cost? Where does Zero-DB start to hurt? |
| 2 | **Stateless Failover (`kill -9` + CAS lease)** | 2 stateless Cairnflow nodes + a real **`Kill Active Node`** button in the UI | How fast is end-to-end lease takeover and stream recovery in production? |
| 3 | **Vercel AI SDK (`chatObject`, `cairnMiddleware`)** | Interactive research workspace; every LLM and tool call is a durable step | How smooth is AI SDK v7 with real providers (OpenAI / Anthropic / Gemini) instead of mock models? |
| 4 | **Reconnecting SSE Streams (`useChat`, `stop()`)** | Live token streaming; reload/mobile switch/node kill reconnects seamlessly; `stop()` aborts cleanly | How does SSE behave through Cloudflare/Vercel proxies and mobile Safari? |
| 5 | **Segmented Values (Large State)** | Multi-turn research threads with megabytes of evidence without trimming history | Verify via `sys_value` that per-turn journal writes stay flat at 2–8 MiB history. |
| 6 | **Human-in-the-Loop (`cairnTools` approve)** | Pause before expensive deep crawls or external publishing; approve from web, Slack, or cURL | Does approval UI recover cleanly from `transport.messages()` hours later after temporary streams expire? |
| 7 | **Scoped Durable Queues + DLQ + `onFailure`** | `source-fetch` queue (`scope: "crawl"`, `maxInFlight: 6`, `ratePerSec: 4`) + `source-fetch-dlq` | How clean is backpressure, DLQ inspection, and live `sys_queue` monitoring? |
| 8 | **Artifacts (`ctx.artifact.put`)** | Webpage PNG screenshots, raw Markdown snapshots, and exported PDF reports | How ergonomic is serving content-addressed artifacts safely through an app proxy? |
| 9 | **Virtual Objects + Schedules + `ctx.sleep`** | `BriefRadar` stores prior snapshots, runs timezone-aware cron, sleeps 24h before approval reminder | How reliable are `ctx.schedule.at`, pause/resume, trigger-now, and missed-tick handling? |
| 10 | **Durable Workflows + Sagas (`TerminalError`)** | `PublishWorkflow` reserves quota → publishes brief → sends webhook/email (compensates on terminal failure) | How clean is saga compensation code in practice? |
| 11 | **Webhooks + `Idempotency-Key`** | GitHub Release / Slack interactive webhooks wake radars or resolve approvals safely | How smooth is deduplication and webhook signature handling? |
| 12 | **SQL over Invocations (`POST /query`) + Spans** | Live SQL Explorer, `/ops` observatory, and token/cost telemetry (`sys_span`, `sys_metering`, `sys_handler_stats`) | How well does `POST /query` (capped at 4 concurrent/node) hold up behind a 3–5s proxy cache? |
| 13 | **Serverless (`fetchHandler`) + Polyglot SDK** | Publish & Webhook handlers on **Vercel `fetchHandler`**; content extractor on the **Python SDK** | **First production proof of Vercel `fetchHandler`** (`identityKeys`, `identityHosts`) and TS ↔ Python interop on one cluster. |
| 14 | **Multi-Tenant + Flow Control + Versioning + Purge** | `sandbox` scope rate/concurrency caps; BYOK isolated workspaces + purge; live v1 → v2 deploy drill | How ergonomic are `replay-check`, `pinnedInvocations`, `migrate`, and `429 throttled` UX? |

---

## 5. Success Criteria

### Engineering Criteria (Primary)
- **Zero Postgres / Zero Redis** throughout Phase 1 and Phase 2.
- **100% built on public Cairnflow releases** (no private patches).
- **Published production measurements:**
  - Real p50/p95 step latency on Tigris or R2.
  - Real `kill -9` failover recovery time.
  - Real object-storage cost per 1,000 research turns.
  - Verified Vercel `fetchHandler` deployment (enabling removal of the *"not yet tested"* disclaimer on `cairnflow.dev`).

### Community & Marketing Criteria
- **Hands-on engagement:** >25% of landing visitors launch a preset run or click `Kill Active Node`.
- **Distribution waves:**
  - Show HN launch + 45s demo video driving deep architectural discussion.
  - Three transparent technical blog posts driving organic GitHub stars and Cairnflow Cloud waitlist signups.
- **Reference value:** Clean, MIT/Apache-2.0 open-source repository serving as Cairnflow's flagship production reference architecture.
