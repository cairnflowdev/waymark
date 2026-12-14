import {
  checkNodesHealth,
  fetchCairnResilient,
  getCairnConfig,
  getChaosState,
  rowsToObjects,
  runCairnSql,
} from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ClusterRange {
  range: number;
  start: string;
  end: string;
  leader: string;
  address: string;
  term: number;
}

export async function GET(
  _req: Request,
  context: { params: Promise<{ chatId: string }> },
) {
  const { chatId } = await context.params;
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(chatId)) {
    return Response.json({ error: "Invalid chatId" }, { status: 400 });
  }

  const cfg = getCairnConfig();
  const chaos = getChaosState();
  const nowMs = Date.now();
  const elapsedSec = Math.floor((nowMs - chaos.lastKillAtMs) / 1000);
  const cooldownRemainingSec = Math.max(0, cfg.chaosCooldownSec - elapsedSec);

  const [nodes, clusterRes] = await Promise.all([
    checkNodesHealth(),
    fetchCairnResilient("/cluster", { role: "admin", timeoutMs: 4000 })
      .then(async ({ response }) => (response.ok ? ((await response.json()) as { version?: number; ranges?: ClusterRange[] }) : null))
      .catch(() => null),
  ]);

  const healthyNodeCount = nodes.filter((n) => n.healthy).length;
  const ranges = clusterRes?.ranges ?? [];

  // Look up latest ResearchChat invocation for this chatId (inside sandbox scope)
  let invocation: Record<string, unknown> | null = null;
  let invocationsList: Array<Record<string, unknown>> = [];
  let journal: Array<Record<string, unknown>> = [];
  let spans: Array<Record<string, unknown>> = [];
  let stateRows: Array<Record<string, unknown>> = [];
  let segmentRows: Array<Record<string, unknown>> = [];
  let pendingApprovals: Array<Record<string, unknown>> = [];
  let childInvocations: Array<Record<string, unknown>> = [];
  let artifacts: Array<Record<string, unknown>> = [];
  let queues: Array<Record<string, unknown>> = [];
  let queryError: string | null = null;
  let partial = false;
  const partialReasons: string[] = [];

  const trackPartial = (res: { partial?: boolean; warnings?: unknown[] } | null) => {
    if (!res?.partial) return;
    partial = true;
    for (const w of res.warnings ?? []) {
      const msg =
        typeof w === "string"
          ? w
          : typeof w === "object" && w !== null && "reason" in w
            ? String((w as { reason: unknown }).reason)
            : JSON.stringify(w);
      if (msg && !partialReasons.includes(msg)) partialReasons.push(msg);
    }
  };

  try {
    const [invRes, stateRes, segRes, waitRes, queueRes] = await Promise.all([
      runCairnSql(
        `SELECT id, status, class, scope, range, attempt, journal_len, created_at, ended_at, duration_ms, failure_message
         FROM sys_invocation
         WHERE service = 'ResearchChat' AND handler = 'send' AND key = $1
         ORDER BY created_at DESC
         LIMIT 8`,
        [chatId],
      ),
      runCairnSql(
        `SELECT state_key, value_len
         FROM sys_state
         WHERE service = 'ResearchChat' AND key = $1 AND scope = 'sandbox'`,
        [chatId],
      ),
      runCairnSql(
        `SELECT holder_kind, count(*) AS segment_count, sum(len) AS total_bytes
         FROM sys_value
         WHERE service = 'ResearchChat' AND key = $1 AND scope = 'sandbox'
         GROUP BY holder_kind`,
        [chatId],
      ),
      runCairnSql(
        `SELECT name, waiter_id
         FROM sys_promise_waiter
         WHERE service = 'ResearchChat' AND key = $1 AND scope = 'sandbox'`,
        [chatId],
      ),
      runCairnSql(
        `SELECT name, scope, backlog, in_flight, backlog_bytes, rate_per_sec, max_in_flight, paused, last_error
         FROM sys_queue`,
      ).catch(() => null),
    ]);

    trackPartial(invRes);
    trackPartial(stateRes);
    trackPartial(segRes);
    trackPartial(waitRes);
    trackPartial(queueRes);

    invocationsList = rowsToObjects(invRes);
    invocation = invocationsList[0] ?? null;
    stateRows = rowsToObjects(stateRes);
    segmentRows = rowsToObjects(segRes);
    pendingApprovals = rowsToObjects(waitRes);
    if (queueRes) queues = rowsToObjects(queueRes);

    const invId = typeof invocation?.id === "string" ? invocation.id : null;
    if (invId) {
      const [jRes, sRes, childrenRes] = await Promise.all([
        runCairnSql(
          `SELECT index, name, payload_len, entry_lite
           FROM sys_journal
           WHERE id = $1
           ORDER BY index
           LIMIT 200`,
          [invId],
        ),
        runCairnSql(
          `SELECT span_id, name, status, input_tokens, output_tokens, step, attempt, start_ts, end_ts, unfinished
           FROM sys_span
           WHERE id = $1
           ORDER BY step, attempt`,
          [invId],
        ),
        runCairnSql(
          `SELECT id, service, handler, scope, status, class, duration_ms, range, created_at
           FROM sys_invocation
           WHERE root_id = $1
           ORDER BY created_at DESC
           LIMIT 25`,
          [invId],
        ),
      ]);

      trackPartial(jRes);
      trackPartial(sRes);
      trackPartial(childrenRes);

      journal = rowsToObjects(jRes);
      spans = rowsToObjects(sRes);
      childInvocations = rowsToObjects(childrenRes);

      // Fetch artifacts belonging to child SourceExtractor invocations
      const extractorIds = childInvocations
        .filter((c) => c.service === "SourceExtractor" && typeof c.id === "string")
        .map((c) => c.id as string)
        .slice(0, 12);

      if (extractorIds.length > 0) {
        const artResults = await Promise.all(
          extractorIds.map((cid) =>
            runCairnSql(
              `SELECT id, sha256, size, content_type
               FROM sys_artifact
               WHERE id = $1`,
              [cid],
            )
              .then((r) => rowsToObjects(r))
              .catch(() => []),
          ),
        );
        artifacts = artResults.flat();
      }
    }
  } catch (err) {
    queryError = err instanceof Error ? err.message : String(err);
  }

  const activeRangeNum = typeof invocation?.range === "number" ? invocation.range : ranges[0]?.range ?? 0;
  const activeRange = ranges.find((r) => r.range === activeRangeNum) ?? ranges[0] ?? null;

  // Token & replay totals
  let totalInputTokens = 0;
  let totalOutputTokens = 0;
  let maxAttempt = 1;
  for (const sp of spans) {
    if (typeof sp.input_tokens === "number") totalInputTokens += sp.input_tokens;
    if (typeof sp.output_tokens === "number") totalOutputTokens += sp.output_tokens;
    if (typeof sp.attempt === "number" && sp.attempt > maxAttempt) maxAttempt = sp.attempt;
  }

  return Response.json({
    chatId,
    timestampMs: nowMs,
    cluster: {
      version: clusterRes?.version ?? 0,
      nodes,
      healthyNodeCount,
      ranges,
      activeRange,
    },
    chaos: {
      canKill: healthyNodeCount >= 2 && cooldownRemainingSec === 0,
      cooldownRemainingSec,
      cooldownTotalSec: cfg.chaosCooldownSec,
      totalKills: chaos.totalKills,
      lastKillEvent: chaos.lastKillEvent,
    },
    invocation,
    turnCount: invocationsList.length,
    journal,
    spans,
    tokens: {
      input: totalInputTokens,
      output: totalOutputTokens,
      maxAttempt,
    },
    storage: {
      stateRows,
      segmentRows,
    },
    pendingApprovals,
    childInvocations,
    artifacts,
    queues,
    partial,
    partialReasons,
    queryError,
  });
}
