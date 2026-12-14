# 04 — UI/UX Design System & Wireframe Specifications

## 1. Visual Direction: **“Trailhead Editorial × Mission Control”**

Waymark avoids both generic purple-gradient AI chatbot templates and cluttered infrastructure dashboards. It pairs **two intentional visual planes on a single screen**:

1. **Left Plane — Calm Editorial Studio (62% width):** Focused reading and research feel (*Linear Docs × Perplexity Pro*). Generous breathing room, crisp editorial typography, inline citations, and clickable evidence thumbnails.
2. **Right Plane — Live Mission-Control X-Ray (38% width):** Precision developer telemetry (*Warp × Vercel Logs × Cairnflow Console*). Monospace numbers with `tabular-nums`, crisp hairline borders, millisecond-accurate state indicators, and a deliberate, tactile **`⚡ Kill Active Node`** switch.

---

## 2. Design Tokens (Aligned with Cairnflow's **Night Trail** Family)

Inherits the high-contrast **Night Trail** palette from `cairnflow.dev` (all body text meets >= 4.5:1 contrast against `--wm-bg`):

```css
:root {
  /* Surfaces */
  --wm-bg: #0b0c0e;           /* Primary obsidian canvas */
  --wm-bg-alt: #0d0f12;       /* Subtle shift for X-Ray panel */
  --wm-panel: #0e1013;        /* Elevated container tier 1 */
  --wm-surface: #131519;      /* Cards, inputs, evidence tiles */
  --wm-surface-hover: #181b21;

  /* Hairline Borders (1px solid — no muddy drop shadows) */
  --wm-line: #1c1f24;
  --wm-line-strong: #24272e;
  --wm-line-max: #2c3038;

  /* Typography */
  --wm-ink: #ecedef;          /* Headings & primary copy */
  --wm-text: #a3a8b0;         /* Secondary prose */
  --wm-muted: #8a8f98;        /* Labels & timestamps */
  --wm-faint: #6b717a;        /* Placeholders & faint metadata */
  --wm-code: #d5d8dd;

  /* Semantic Accents */
  --wm-accent: #f2a93b;       /* Cairn Amber — primary CTA, approvals, active focus */
  --wm-accent-ink: #14100a;
  --wm-ok: #3fcf8e;           /* Emerald — journaled, healthy leader, $0 saved */
  --wm-fail: #f0524f;         /* Crimson — Kill Active Node, SIGKILL, DLQ errors */
  --wm-wait: #7aa2f7;         /* Glacier Blue — suspended in S3 (0 B RAM) */
  --wm-replay: #c3a6f5;       /* Soft Violet — replayed from journal (0 ms) */

  /* Font Families */
  --wm-font-sans: "Geist Variable", system-ui, -apple-system, sans-serif;
  --wm-font-mono: "Geist Mono Variable", ui-monospace, Menlo, monospace;

  /* Radii */
  --wm-radius-sm: 6px;
  --wm-radius-md: 10px;
  --wm-radius-lg: 14px;
}
```

### Typography & Semantic Status Badges
- **Editorial Report Copy:** `Geist Variable`, max-width `68ch`, tight heading tracking (`-0.025em`) for effortless long-form reading.
- **Telemetry / IDs / Timings / Bytes / SQL:** Always `Geist Mono Variable` with `font-variant-numeric: tabular-nums` so live counters never cause layout jitter.
- **Consistent Semantic Badges:**
  - `● running` (`--wm-ok`)
  - `◐ suspended · 0 B RAM` (`--wm-wait`)
  - `↺ replayed · 0 ms · $0` (`--wm-replay`)
  - `✕ killed · failover` (`--wm-fail`)
  - `◎ queued · scoped` (`--wm-accent`)

---

## 3. Core Screen Wireframes

### Screen 1 — Trailhead Landing / Quick-Start Studio (`/`)
*Goal: Within 5 seconds, visitors grasp the Zero-DB thesis and can trigger a real multi-step run in 1 click — zero login gate.*

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ [△] WAYMARK   powered by cairnflow     [Ops & SQL] [Public Briefs] [BYOK 🔑] │
├──────────────────────────────────────────────────────────────────────────────┤
│                                                                              │
│         ● 2 stateless nodes · 1 R2/S3 bucket · 0 databases · 0 Redis         │
│                                                                              │
│                 Deep research that outlives your servers.                    │
│      Multi-source AI research, visual evidence, human approvals, and         │
│      weekly radars — try killing our live server mid-run.                    │
│                                                                              │
│  ┌────────────────────────────────────────────────────────────────────────┐  │
│  │ Ask a research question or paste a GitHub repo / URL...                │  │
│  │                                                                        │  │
│  │ [Mode: Deep Research ▾]  [Sandbox: Free]        [Start Research →]     │  │
│  └────────────────────────────────────────────────────────────────────────┘  │
│                                                                              │
│  Try a live run (no signup):                                                 │
│  ┌──────────────────────┐ ┌──────────────────────┐ ┌──────────────────────┐  │
│  │ 01 · Architecture    │ │ 02 · Repo Audit      │ │ 03 · Cloud Storage   │  │
│  │ SlateDB vs RocksDB   │ │ Audit a GitHub repo  │ │ R2 vs S3 Express vs  │  │
│  │ tradeoffs & latency  │ │ for self-hosting     │ │ Tigris for WAL logs  │  │
│  └──────────────────────┘ └──────────────────────┘ └──────────────────────┘  │
│                                                                              │
│  Recent Public Briefs (clickable with full Cairnflow trace):                 │
│  • [Live Radar: Weekly] Durable Execution Engines 2026  · 6 sources · Trace→ │
│  • [Published · 2h ago] Postgres vs S3 for Agent State  · 5 sources · Trace→ │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

### Screen 2 — Active Research Workspace + X-Ray Drawer (`/w/[chatId]`)
*62/38 split on Desktop (`>= 1100px`). On Mobile (`375px`), X-Ray collapses into a bottom sheet while keeping a sticky top Chaos Pill (`● node-a | ⚡ Kill`) always reachable.*

```text
┌──────────────────────────────────────────────────────────────────────────────────────┐
│ [△] WAYMARK  /  SlateDB vs RocksDB   [↻ Living Radar] [↗ Publish] [X-Ray: ON ▌]      │
├───────────────────────────────────────────────┬──────────────────────────────────────┤
│  CALM EDITORIAL STUDIO (62%)                  │  MISSION CONTROL X-RAY (38%)         │
│                                               │ ┌──────────────────────────────────┐ │
│  USER                                         │ │ CLUSTER TOPOLOGY (live /cluster) │ │
│  Compare SlateDB vs RocksDB architecture...   │ │ [● node-a LEADER]  [○ node-b]    │ │
│                                               │ │  range 40–7f · term 14 → [S3]    │ │
│  WAYMARK AGENT                 [■ Stop]       │ │                                  │ │
│  ┌─────────────────────────────────────────┐  │ │ [ ⚡ KILL node-a (kill -9) ]     │ │
│  │ Research Plan · 5 sources via Queue     │  │ │  Ready · 2/2 healthy · saved $0  │ │
│  │ ✓ slatedb.io/docs        [PNG · 142 KB] │  │ └──────────────────────────────────┘ │
│  │ ✓ github.com/slatedb/... [MD  ·  38 KB] │  │                                      │
│  │ ● rocksdb.org/wiki       extracting...  │  │ [Journal & Spans] [Segments] [SQL]   │
│  │ ◎ aws.amazon.com/s3      queued (4/6)   │  │ ──────────────────────────────────── │
│  └─────────────────────────────────────────┘  │  #0 Input     chat.send        84 B  │
│                                               │  #1 Run       llm plan      ✓ 1.2s   │
│  Evidence Artifacts (click to inspect):       │               in:840 out:210 tok     │
│  [🖼 slatedb-arch.png] [🖼 rocksdb-lsm.png]   │  #2 Run       queue.enqueue ✓ 42ms   │
│                                               │  #3 Awakeable 5/5 sources   ✓ 4.1s   │
│  ┌─────────────────────────────────────────┐  │  #4 Promise   approve_crawl          │
│  │ ◐ HUMAN APPROVAL REQUIRED               │  │               ◐ waiting (0 B RAM)    │
│  │ Suspended in S3 · 0 B RAM · 2m 14s      │  │                                      │
│  │                                         │  │ ──────────────────────────────────── │
│  │ Agent wants to deep-crawl 4 benchmark   │  │ Segmented State Preview:             │
│  │ papers before writing final synthesis.  │  │ History: 1.84 MiB (6 segments)       │
│  │                                         │  │ Last turn write: 186 KiB (flat)      │
│  │ [ Approve & Continue ] [ Skip & Write ] │  │ ──────────────────────────────────── │
│  │ [ Copy cURL approve ]  [ Share link ]   │  │ Invocation: 4c6a89… · BIDI_STREAM    │
│  └─────────────────────────────────────────┘  │ Storage: Tigris S3 · 0 DBs           │
│                                               │                                      │
│  ┌─────────────────────────────────────────┐  │                                      │
│  │ Ask a follow-up to continue this trail… │  │                                      │
│  └─────────────────────────────────────────┘  │                                      │
└───────────────────────────────────────────────┴──────────────────────────────────────┘
```

---

### Screen 3 — Public Shareable Brief + Replay Inspector (`/brief/[slug]`)
*The destination page shared on X, Hacker News, or team Slack channels.*

```text
┌──────────────────────────────────────────────────────────────────────────────┐
│ [△] WAYMARK   Published Brief · Verified on Cairnflow       [Start your own] │
├──────────────────────────────────────────────────────────────────────────────┤
│  LIVING BRIEF · Updated Weekly (Mon 09:00 UTC) · 1 Kill-9 Survived           │
│                                                                              │
│  # SlateDB vs RocksDB: Diskless LSM Tradeoffs in 2026                        │
│  Sources: 7 captured · Artifacts: 5 PNGs, 7 MDs · Total LLM Cost: $0.014     │
│                                                                              │
│  [ Report ]   [ Evidence Gallery (12) ]   [ ✦ Cairnflow Journal & Trace ]    │
│  ──────────────────────────────────────────────────────────────────────────  │
│  (Clean editorial Markdown report with inline citations linked directly to   │
│   immutable SHA-256 artifacts served via /api/artifacts/{invId}/{sha256})    │
│                                                                              │
│  Footer Callout:                                                             │
│  "This brief was generated with 0 databases and survived 1 real SIGKILL.     │
│   [Inspect the exact journal →]  [Fork into your own workspace →]"           │
└──────────────────────────────────────────────────────────────────────────────┘
```

---

### Screen 4 — Zero-DB System Observatory (`/ops`)
*Public read-only operations dashboard proving `POST /query` replaces a separate admin database.*

- **Row 1 — 4 Live KPI Cards (`sys_invocation_counts`, `sys_metering`, `sys_artifact_bytes`):**
  1. `Active / Suspended Runs` (sublabel: `0 B RAM while waiting`)
  2. `Durable Steps (Current Hour)` + `Billing Units`
  3. `Handler Latency (p50 / p99)` on real object storage
  4. `Live Artifact Bytes & Queue Depth`
- **Row 2 — Live Runtime Tables:**
  - **Deployments (`sys_deployment`)**: shows all three runtimes side by side (`agent-ts · BIDI_STREAM`, `web-serverless · Vercel REQUEST_RESPONSE`, `extractor-py · Python SDK`) plus `pinned` invocation counts.
  - **Durable Queues & Schedules (`sys_queue` + `sys_schedule`)**: `backlog`, `in_flight`, `rate_per_sec`, DLQ count, `next_at`, `fired`.
- **Row 3 — Interactive Read-Only SQL Explorer:**
  - 5 preset SQL chips + monospace editor + `⌘ ↵ Run Query` showing exact `ms` and `read` units returned by `POST /query`.

---

## 4. Signature Micro-Interactions

### 4.1. `⚡ Kill Active Node (kill -9)` Sequence
This is the signature 45-second viral moment — crisp, honest, and unmistakable:
1. **T = 0.0s (Click):** Button reads `Sending SIGKILL to node-a…`. The `node-a` card switches to `--wm-fail` border and `✕ KILLED (SIGKILL)`.
2. **T = 0.5–3s (Lease Takeover):** Status banner slides in at the top of X-Ray: `node-a lost lease · waiting for peer takeover…`. In the report pane, a subtle inline indicator reads `Reconnecting stream via node-b…` (no jarring layout jump, completed text stays intact).
3. **T = 2–5s (Recovery & Replay):**
   - `node-b` lights up `--wm-ok`: `● LEADER · took over range 40–7f (term 14 → 15)`.
   - Previously committed steps in the Journal briefly pulse `--wm-replay` with **`↺ replayed · 0 ms · $0`**.
   - The in-flight step resumes streaming seamlessly.
   - Chaos Bar counter increments: **`Survived 1 kill · Saved $0.008 in LLM calls`**.
4. **T = 10s:** `node-a` restarts cleanly as `○ standby` (no disk recovery, no manual intervention), while the cooldown ring counts down for the next test.

### 4.2. Human Approval Card
- Left accent stripe (`3px solid --wm-wait`) with a live elapsed timer (`Waiting 00:04:12 · holding 0 processes`).
- **`Copy approve cURL`** generates a ready-to-run `curl` command targeting a short-lived signed proxy endpoint so developers can paste it into their terminal and watch the browser immediately resume.

### 4.3. Graceful `429 Throttled` Banner (Showcasing Flow Control)
Instead of an opaque error toast, turn saturation into a product proof:
> `Queued by Cairnflow Flow Control (sandbox concurrency cap reached) — invocation #4c6a89 is durable in S3 and will start automatically in ~12s. Supply your own API key (BYOK) to bypass sandbox limits.`

### 4.4. Publish Saga Rollback Toggle
The Publish modal includes a developer checkbox: `[ ] Simulate downstream webhook 400 TerminalError (test Saga rollback)`. When enabled, X-Ray displays the live compensation sequence:
`reservePublish ✓` → `publishVersion ✓` → `deliver-webhook ✕ TerminalError` → `undo: unpublishVersion ✓` → `undo: releasePublish ✓`.

---

## 5. Responsive & Accessibility Standards
- **Desktop (`1280px–1440px`):** Stable 62/38 split; toggle X-Ray with `X`.
- **Mobile (`375px`):** Sticky Chaos Pill (`● node-a | ⚡ Kill`) in the header; X-Ray opens as an 80vh bottom drawer so mobile visitors can kill the node, toggle airplane mode / reload, and verify stream resume.
- **Accessibility:** Semantic landmarks, `aria-live="polite"` on streaming regions and failover banners, keyboard shortcuts (`⌘K` presets, `⌘↵` run SQL, `X` toggle X-Ray), and icon + text labels on every status badge (never color alone).
