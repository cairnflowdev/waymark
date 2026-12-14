export interface ResearchPreset {
  readonly id: string;
  readonly tag: string;
  readonly title: string;
  readonly subtitle: string;
  readonly prompt: string;
}

export const RESEARCH_PRESETS: readonly ResearchPreset[] = [
  {
    id: "slatedb-rocksdb",
    tag: "01 · Architecture",
    title: "SlateDB vs RocksDB",
    subtitle: "Object-storage LSM tradeoffs, write amplification & latency",
    prompt:
      "Compare SlateDB (https://slatedb.io/ and https://github.com/slatedb/slatedb) vs RocksDB (https://rocksdb.org/) on architecture, write amplification, latency, and diskless cloud tradeoffs. Extract the primary docs first, then request approval to deep-crawl extra benchmark references before finalizing.",
  },
  {
    id: "repo-audit",
    tag: "02 · Repo Audit",
    title: "Audit Cairnflow self-hosting",
    subtitle: "Review architecture, operational risks & zero-DB tradeoffs",
    prompt:
      "Audit Cairnflow (https://cairnflow.dev/docs and https://github.com/cairnflowdev/cairnflow) for self-hosting readiness, failure modes, and operational tradeoffs. Extract primary sources and propose an optional deep crawl of reference docs.",
  },
  {
    id: "wal-storage",
    tag: "03 · Cloud Storage",
    title: "R2 vs S3 Express vs Tigris",
    subtitle: "Compare object stores for WAL-heavy durable execution workloads",
    prompt:
      "Compare Cloudflare R2 (https://developers.cloudflare.com/r2/), Tigris (https://www.tigrisdata.com/docs/overview/), and AWS S3 Express One Zone (https://docs.aws.amazon.com/AmazonS3/latest/userguide/s3-express-one-zone.html) for WAL-heavy durable execution workloads. Extract their official docs and produce an engineering tradeoff matrix.",
  },
];

export interface SqlPreset {
  readonly label: string;
  readonly sql: string;
}

export const SQL_PRESETS: readonly SqlPreset[] = [
  {
    label: "Active & Recent Runs",
    sql: "SELECT id, service, handler, scope, status, range, duration_ms, journal_len FROM sys_invocation ORDER BY created_at DESC LIMIT 12",
  },
  {
    label: "Invocation Counts",
    sql: "SELECT service, handler, class, sum(count) AS total FROM sys_invocation_counts GROUP BY service, handler, class ORDER BY total DESC",
  },
  {
    label: "Handler Latency (p50/p99)",
    sql: "SELECT service, handler, turns, completed, failed, p50_ms, p99_ms, max_ms FROM sys_handler_stats ORDER BY p99_ms DESC",
  },
  {
    label: "Deployments",
    sql: "SELECT id, endpoint, protocol_mode, current_for, pinned FROM sys_deployment",
  },
  {
    label: "Durable Queues",
    sql: "SELECT name, scope, backlog, in_flight, backlog_bytes, rate_per_sec, max_in_flight, paused, last_error FROM sys_queue",
  },
  {
    label: "Live Artifact Bytes",
    sql: "SELECT tenant, bytes FROM sys_artifact_bytes",
  },
];
