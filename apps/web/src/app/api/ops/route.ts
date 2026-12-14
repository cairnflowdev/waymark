import {
  checkNodesHealth,
  fetchCairnResilient,
  rowsToObjects,
  runCairnSql,
} from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let opsCache: { expiresAt: number; payload: unknown } | null = null;
const OPS_CACHE_MS = 3_000;

export async function GET() {
  if (opsCache && opsCache.expiresAt > Date.now()) {
    return Response.json({ ...(opsCache.payload as object), cached: true });
  }

  const [
    nodes,
    clusterRes,
    countsRes,
    deploymentsRes,
    queuesRes,
    schedulesRes,
    handlerStatsRes,
    meteringRes,
    artifactBytesRes,
    dlqRes,
  ] = await Promise.all([
    checkNodesHealth(),
    fetchCairnResilient("/cluster", { role: "admin", timeoutMs: 4000 })
      .then(async ({ response }) => (response.ok ? await response.json() : null))
      .catch(() => null),
    runCairnSql(
      `SELECT service, handler, class, sum(count) AS total
       FROM sys_invocation_counts
       GROUP BY service, handler, class
       ORDER BY total DESC`,
    ).catch(() => null),
    runCairnSql(
      `SELECT id, endpoint, protocol_mode, current_for, pinned
       FROM sys_deployment`,
    ).catch(() => null),
    runCairnSql(
      `SELECT name, scope, backlog, in_flight, backlog_bytes, rate_per_sec, max_in_flight, paused, last_error
       FROM sys_queue`,
    ).catch(() => null),
    runCairnSql(
      `SELECT name, service, handler, paused, next_at, fired, missed, skipped
       FROM sys_schedule`,
    ).catch(() => null),
    runCairnSql(
      `SELECT service, handler, sum(turns) AS turns, sum(completed) AS completed, sum(failed) AS failed, max(p50_ms) AS p50_ms, max(p99_ms) AS p99_ms, max(max_ms) AS max_ms
       FROM sys_handler_stats
       GROUP BY service, handler
       ORDER BY p99_ms DESC`,
    ).catch(() => null),
    runCairnSql(
      `SELECT hour, invocations, steps, run_ms, input_tokens, output_tokens, units
       FROM sys_metering
       ORDER BY hour DESC
       LIMIT 24`,
    ).catch(() => null),
    runCairnSql(`SELECT tenant, bytes FROM sys_artifact_bytes`).catch(() => null),
    fetchCairnResilient("/scope/crawl/invoke/CrawlMonitor/listFailures?key=global", {
      method: "POST",
      role: "invoke",
      headers: { "content-type": "application/json" },
      body: "{}",
      timeoutMs: 4000,
    })
      .then(async ({ response }) => {
        if (!response.ok) return [];
        const d = (await response.json()) as { output?: string };
        const parsed = d.output ? (JSON.parse(d.output) as { failures?: unknown[] }) : { failures: [] };
        return parsed.failures ?? [];
      })
      .catch(() => []),
  ]);

  const counts = countsRes ? rowsToObjects(countsRes) : [];
  const deployments = deploymentsRes ? rowsToObjects(deploymentsRes) : [];
  const queues = queuesRes ? rowsToObjects(queuesRes) : [];
  const schedules = schedulesRes ? rowsToObjects(schedulesRes) : [];
  const handlerStats = handlerStatsRes ? rowsToObjects(handlerStatsRes) : [];
  const metering = meteringRes ? rowsToObjects(meteringRes) : [];
  const artifactBytes = artifactBytesRes ? rowsToObjects(artifactBytesRes) : [];

  const payload = {
    generatedAtMs: Date.now(),
    nodes,
    ranges: (clusterRes as { ranges?: unknown[] } | null)?.ranges ?? [],
    counts,
    deployments,
    queues,
    schedules,
    handlerStats,
    metering,
    artifactBytes,
    dlq: dlqRes,
  };

  opsCache = { expiresAt: Date.now() + OPS_CACHE_MS, payload };
  return Response.json({ ...payload, cached: false });
}
