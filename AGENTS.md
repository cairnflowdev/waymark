# AGENTS.md — Working Rules for Waymark

Waymark is an open-source **Durable AI Deep-Research & Living Radar Studio** built as a real-world flagship showcase and dogfooding application for [Cairnflow](https://cairnflow.dev).

**Everything in this repository is strictly in English** — code, identifiers, comments, documentation, UI copy, config, and commit messages. Never commit internal notes, private Cairnflow planning docs, or non-English text.

## 1. Non-Negotiable Rules

1. **Public & Open-Source Only.** Never copy internal runbooks, unreleased plans, or private measurements from other repositories. Every benchmark, latency figure, or cost claim published here must come from real, reproducible measurements of Waymark itself (placeholders stay visibly marked `[TBD]`).
2. **Public Release Discipline.** Always run Cairnflow from public releases (`ghcr.io/cairnflowdev/cairnflow` or GitHub Releases) and install SDKs from public registries (`@cairnflow/sdk`, `cairnflow` on PyPI).
3. **Zero Secrets in Browser, Zero Secrets in Cairnflow Journals.**
   - Cairnflow API keys (`invoke`, `view`, `admin`, `cluster-admin`) live exclusively in server-side BFF routes (`apps/web`).
   - User BYOK LLM keys must never be passed inside Cairnflow invocation inputs, Virtual Object state, or `ctx.run` return values.
4. **Cairnflow Determinism Rules Apply Everywhere.**
   - Wrap every side effect (LLM calls, HTTP fetches, search APIs, screenshots, webhooks) in `cairnMiddleware`, `cairnTools`, or `ctx.run`.
   - Never call `Date.now()`, `Math.random()`, or random UUID generators outside `ctx.run` (or Cairnflow's deterministic context helpers).
   - Never catch and swallow Cairnflow control-flow errors (`Suspend`); keep `TerminalError` strictly for non-retryable failures and saga rollbacks.
5. **Real Chaos, Never Faked.** The `Kill Active Node` control must trigger a genuine `SIGKILL` against the live range leader (protected by a `>= 2` healthy node guard and global cooldown). Never mock failover animations.
6. **Zero-DB Constraint Through Phase 2.** Do not add Postgres, SQLite, Redis, or external queue brokers during Phase 1 or Phase 2. Solve state, queues, schedules, and analytics with Cairnflow primitives first.

## 2. Documentation Map

- `docs/01-research.md` — Positioning, viral strategy, and 100% Cairnflow capability matrix
- `docs/02-prd.md` — Product requirements, user flows, and public launch abuse protection
- `docs/03-architecture.md` — Service/Object/Workflow/Queue contracts, BFF proxy, SQL queries, deployment
- `docs/04-design-system.md` — Night Trail visual tokens, screen wireframes, and micro-interactions
- `docs/05-roadmap.md` — 3-phase build plan and launch playbook
