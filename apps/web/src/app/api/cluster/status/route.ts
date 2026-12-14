import { checkNodesHealth, fetchCairnResilient, rowsToObjects, runCairnSql } from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const [nodes, clusterRes] = await Promise.all([
    checkNodesHealth(),
    fetchCairnResilient("/cluster", { role: "admin", timeoutMs: 3000 })
      .then(async ({ response }) => (response.ok ? await response.json() : null))
      .catch(() => null),
  ]);

  let recentSessions: Array<Record<string, unknown>> = [];
  let counts: Array<Record<string, unknown>> = [];
  try {
    const [sessRes, cntRes] = await Promise.all([
      runCairnSql(
        `SELECT key, id, status, class, duration_ms, created_at, range
         FROM sys_invocation
         WHERE service = 'ResearchChat' AND handler = 'send'
         ORDER BY created_at DESC
         LIMIT 10`,
      ),
      runCairnSql(
        `SELECT service, handler, class, sum(count) AS total
         FROM sys_invocation_counts
         GROUP BY service, handler, class`,
      ),
    ]);
    recentSessions = rowsToObjects(sessRes);
    counts = rowsToObjects(cntRes);
  } catch {
    // Cluster may still be booting
  }

  return Response.json({
    nodes,
    healthyNodeCount: nodes.filter((n) => n.healthy).length,
    rangeCount: (clusterRes as { ranges?: unknown[] } | null)?.ranges?.length ?? 0,
    recentSessions,
    counts,
  });
}
