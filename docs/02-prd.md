# 02 — Product Requirements Document (PRD)

## 1. Product Summary

**Waymark** is an open-source **Deep Research & Living Radar Studio** for engineers, founders, and technical teams. Users can:
1. Launch a multi-step research session (from a technical question, documentation URL, or GitHub repository) where an agent plans sub-queries, fans out source extraction through a durable queue, captures visual webpage evidence as artifacts, pauses for human approval at high-impact steps, and streams a cited brief.
2. Continue asking follow-up questions across long multi-turn threads without losing context or repaying for completed LLM calls after crashes or deploys.
3. Convert any static brief into a **Living Radar** that monitors source URLs on a weekly or daily schedule, detects meaningful changes, and waits for human approval before publishing updates.
4. Toggle **X-Ray Mode** side by side to inspect the live Cairnflow runtime underneath — including clicking a real **`Kill Active Node (kill -9)`** switch mid-stream.

---

## 2. Target Personas

### Persona A — Visiting Engineer (Hacker News / X / `cairnflow.dev`)
- **Goal:** Understand in under 60 seconds how Cairnflow differs from Temporal, Restate, Inngest, and ordinary agent wrappers.
- **Behavior:** Refuses to create an account just to test a demo. Wants to click a 1-click preset, watch a real agent run, hit `Kill Active Node`, reload the tab mid-stream, and run a real SQL query against the live cluster.
- **Aha! Moment:** Watching `node-a` actually die (`SIGKILL`), `node-b` take over the lease, completed LLM steps light up as **`replayed · 0 ms · $0.00`**, and tokens keep streaming without dropping a word.

### Persona B — Builder / Technical Founder (BYOK User)
- **Goal:** Use Waymark for real work — evaluating OSS libraries, auditing GitHub repositories, comparing competitor pricing/architecture, and tracking weekly doc/release changes.
- **Behavior:** Supplies their own OpenAI/Anthropic/Gemini API key (BYOK) to unlock higher limits, runs deeper 15–30 source briefs, enables weekly Living Radars, approves updates from web or Slack links, and purges workspace data when done.
- **Aha! Moment:** Closing the laptop while an agent waits on approval for two days, clicking Approve from another device, and seeing it finish cleanly with zero lost context and zero idle server cost.

### Persona C — Cairnflow Maintainer (Dogfooder)
- **Goal:** Uncover every real-world DX edge case across `@cairnflow/sdk`, Python SDK, Vercel `fetchHandler`, HTTP/2 `BIDI_STREAM`, SSE proxies, deployment versioning, and object-storage economics.

---

## 3. Core User Flows

### Flow 1 — Instant Deep Research Workspace (`chatObject` + Vercel AI SDK)
1. **Zero-Friction Entry (`/`):** Prompt input plus **3 one-click live presets** (no login required):
   - *“Compare SlateDB vs RocksDB architecture, write amplification, and cloud tradeoffs”*
   - *“Audit a GitHub repository's self-hosting readiness & operational risks”*
   - *“Compare Cloudflare R2 vs AWS S3 Express vs Tigris for WAL-heavy workloads”*
2. **Planning & Scoped Queue Fan-Out:**
   - The agent generates a structured research plan (`planResearch`) with 3–6 sub-questions and target URLs.
   - Target URLs are enqueued into the **Scoped Durable Queue (`source-fetch`)** for parallel extraction and screenshot capture (`ctx.artifact.put`).
   - The UI shows live per-source progress (`queued` → `extracting` → `captured` / `dlq`) and a clickable **Evidence Strip** of captured PNG screenshots and raw Markdown snapshots.
3. **Human-in-the-Loop Approval Gate:**
   - Before running an expensive deep-crawl expansion or publishing externally, the agent suspends via `cairnTools({ approve })`.
   - The UI renders an inline **Approval Card** displaying:
     - Exact action summary and estimated step/token cost.
     - **Approve** and **Reject (with reason)** buttons.
     - A **`Copy approve cURL`** button (with a short-lived scoped approval token) so developers can resolve the durable promise from their terminal and watch the browser resume live.
     - Status badge: `Suspended in S3 · 0 B RAM · waiting since ...`.
4. **Resumable Synthesis & Multi-Turn Follow-Ups:**
   - The final brief streams token-by-token (`useChat({ resume: true })`) with inline citations linking directly to evidence artifacts.
   - Users can hit **Stop** (cooperative cancel preserving partial text) or **Reload / switch devices** mid-stream and pick up where it left off.
   - Users can continue chatting for dozens of turns on the same `chatObject` while **Segmented Values** keep per-turn journal writes flat.

---

### Flow 2 — X-Ray Mode & Real Chaos Switch (Viral Core)
A collapsible right-hand telemetry panel (toggleable with `X`, open by default on desktop):

1. **Cluster & Chaos Bar (pinned at the top):**
   - Live cluster topology from `GET /cluster`: `node-a (LEADER · range …)`, `node-b (standby)`, connected to the live S3/R2/Tigris bucket.
   - **`⚡ Kill Active Node (kill -9)` button:**
     - Sends a real `SIGKILL` to the node currently leading the range for this chat session.
     - Protected by a 45-second global cooldown and a `>= 2 healthy nodes` pre-check.
     - Displays a live **Failover Telemetry Banner**: takeover latency, term increment (`term 14 → 15`), and cumulative LLM spend saved via journal replay.
2. **Tab 1 — Live Journal & Token Spans:**
   - Reads `sys_journal` and `sys_span` for the active invocation.
   - Shows step index, kind (`Input`, `Run: llm`, `Run: tool`, `Promise`, `Artifact`), duration, state (`journaled`, `replayed`, `waiting`, `failed`), and `input_tokens / output_tokens`.
3. **Tab 2 — Segmented Storage Meter:**
   - Reads `sys_state` and `sys_value` for `ResearchChat/<chatId>`.
   - Displays total history bytes, immutable segment count in object storage, and a per-turn write bar chart proving flat writes as conversation history grows.
4. **Tab 3 — Live SQL Explorer (`POST /query`):**
   - 5 one-click preset queries plus an editable read-only `SELECT` box running directly against the live Cairnflow cluster.

---

### Flow 3 — Living Radar (`VirtualObject` + `Schedule` + `ctx.sleep`)
1. On any completed brief, users click **"Turn into Living Radar"**.
2. Choose cadence (**Daily** or **Weekly** + IANA **Time Zone**) and monitored URLs.
3. Waymark stores state in Virtual Object `BriefRadar/<briefId>` and creates a **Server-side Schedule** targeting `BriefRadar/tick` (plus a **"Trigger check now"** button calling `schedules.trigger` for instant testing).
4. On each tick:
   - Re-extracts monitored sources and compares content hashes against `lastSnapshot`.
   - If meaningful changes are detected: captures new evidence artifacts, summarizes the diff, opens an approval promise, and runs `ctx.sleep(24h)` — sending a gentle reminder if unanswered after 24 hours while holding zero processes.
5. **Incoming Webhooks (`Idempotency-Key`):** Supports GitHub Release webhooks (or generic webhooks) to trigger an immediate radar tick safely across retries.

---

### Flow 4 — Publish & Distribute Saga (`Workflow` on Vercel `fetchHandler`)
1. Clicking **"Publish & Share Brief"** triggers `PublishWorkflow` mounted on **Vercel `fetchHandler`**:
   - Step 1: Reserve publish slot in `WorkspaceQuota` (Virtual Object).
   - Step 2: Freeze snapshot & artifact links into `PublicBriefs` (`/brief/<slug>`).
   - Step 3: Deliver optional Slack/Discord/generic webhook or email digest.
   - **Saga Compensation:** If Step 2 or Step 3 throws `TerminalError`, compensation handlers automatically unpublish the draft and refund the quota slot. Includes a developer checkbox ***"Simulate downstream webhook 400 TerminalError"*** so visitors can watch saga rollback live in X-Ray!
2. Public share page `/brief/<slug>` renders the clean report alongside **Evidence Gallery** and **Inspect Cairnflow Journal & Trace** tabs, ready to share on HN/X/Slack.

---

### Flow 5 — Zero-DB System Observatory (`/ops`)
A public read-only operations dashboard powered 100% by `POST /query` (no Grafana, no Postgres):
- Cluster overview and multi-runtime deployments (`agent-ts` `BIDI_STREAM`, `web-serverless` Vercel `REQUEST_RESPONSE`, `extractor-py` Python SDK) from `sys_deployment`.
- Live Durable Queues and DLQ depth from `sys_queue`.
- Active Living Radar schedules from `sys_schedule`.
- Handler p50/p99 latency (`sys_handler_stats`), hourly metering & billing units (`sys_metering`, `sys_handler_history`), and live artifact storage (`sys_artifact_bytes`).
- Interactive read-only SQL playground.

---

## 4. Public Launch Abuse & Cost Protection

Because Waymark is open to live HN/X traffic without mandatory signup, cost and abuse controls are built directly on Cairnflow primitives:

| Defense Layer | Mechanism |
| :--- | :--- |
| **Bot protection** | Cloudflare Turnstile (interaction-only) on new session creation and `Kill Node` actions. |
| **Sandbox Flow Control** | Anonymous visitors run inside Cairnflow scope `sandbox` with `limit-key` derived from session/IP hash (`concurrency: 4` globally in sandbox, `concurrency: 1` per visitor, plus CU/s rate cap). |
| **LLM spend bounds** | Sandbox defaults to fast, low-cost models (e.g., Gemini Flash / Claude Haiku / GPT-4o-mini), capped at 5 sources per run and `stepCountIs(8)`. |
| **BYOK (Bring Your Own Key)** | Users supply their own LLM API key for stronger models, deeper crawls, and persistent radars. Keys are **never written to a database or Cairnflow journal**. |
| **Chaos (`kill -9`) safety** | 45-second global cooldown; refuses kill if fewer than 2 Cairnflow nodes report `GET /health` OK; auto-restarts killed node after 8–10 seconds; cannot affect bucket durability. |
| **Crawl SSRF protection** | `SourceExtractor` blocks private, loopback, link-local, and metadata IP ranges; enforces `https://` on port 443, 5 MiB body limit, and 10-second timeout. |
| **`POST /query` protection** | Next.js BFF caches public aggregate queries for 3–5 seconds (stale-while-revalidate) so traffic spikes never exhaust Cairnflow's 4 concurrent queries/node cap. |

---

## 5. Non-Goals

- No heavy SaaS auth, RBAC orgs, or Stripe billing in Phases 1–3 — keep entry friction at zero with anonymous sandbox sessions + optional BYOK workspace tokens.
- No sprawling connector catalog (Notion, Jira, Salesforce, etc.) — focus tightly on Web URLs, GitHub public repos/releases, and generic/Slack webhooks.
- No Postgres or Redis in Phase 1 or Phase 2 — solve state, queues, schedules, and analytics purely with Cairnflow primitives and S3.
