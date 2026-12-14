"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  ChevronDown,
  Database,
  PauseCircle,
  ShieldAlert,
  Terminal,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SqlExplorer } from "./SqlExplorer";
import {
  ExecutionWaterfallChart,
  QueuePressureCard,
  S3StorageDonutChart,
  TokenBurnChart,
  type TimelineMilestone,
} from "./XRayCharts";

export interface XRaySessionData {
  chatId: string;
  timestampMs: number;
  cluster: {
    version: number;
    nodes: Array<{ id: string; container: string; healthy: boolean; latencyMs: number | null }>;
    healthyNodeCount: number;
    ranges: Array<{ range: number; start: string; end: string; leader: string; term: number }>;
    activeRange: { range: number; start: string; end: string; leader: string; term: number } | null;
  };
  chaos: {
    canKill: boolean;
    cooldownRemainingSec: number;
    cooldownTotalSec: number;
    totalKills: number;
    lastKillEvent: {
      killedNode: string;
      range: number;
      oldTerm: number;
      killedAtMs: number;
      autoRestartAfterSec: number;
    } | null;
  };
  invocation: {
    id?: string;
    status?: string;
    class?: string;
    scope?: string;
    range?: number;
    attempt?: number;
    journal_len?: number;
    duration_ms?: number | null;
    failure_message?: string | null;
  } | null;
  turnCount: number;
  journal: Array<{
    index: number;
    name: string;
    payload_len: number;
    entry_lite: string | null;
  }>;
  spans: Array<{
    span_id: string;
    name: string;
    status: string | null;
    input_tokens: number | null;
    output_tokens: number | null;
    step: number | null;
    attempt: number | null;
    start_ts: string | null;
    end_ts: string | null;
    unfinished: boolean | null;
  }>;
  tokens: {
    input: number;
    output: number;
    maxAttempt: number;
  };
  storage: {
    stateRows: Array<{ state_key: string; value_len: number }>;
    segmentRows: Array<{ holder_kind: string; segment_count: number; total_bytes: number }>;
  };
  pendingApprovals: Array<{ name: string; waiter_id: string }>;
  childInvocations: Array<{
    id: string;
    service: string;
    handler: string;
    scope: string | null;
    status: string;
    duration_ms: number | null;
    created_at?: string | number | null;
  }>;
  artifacts: Array<{
    id: string;
    sha256: string;
    size: number;
    content_type: string;
  }>;
  queues?: Array<{
    name: string;
    scope: string | null;
    backlog: number;
    in_flight: number;
    backlog_bytes: number;
    rate_per_sec: number;
    max_in_flight: number;
    paused: boolean;
    last_error: string | null;
  }>;
  partial?: boolean;
  partialReasons?: string[];
  queryError: string | null;
}

interface FailoverBanner {
  killedNode: string;
  range: number;
  oldTerm: number;
  newLeader?: string;
  newTerm?: number;
  killedAtMs: number;
  recoveredMs?: number;
}

function formatBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function parseEntryName(entryLite: string | null): string {
  if (!entryLite) return "";
  try {
    const obj = JSON.parse(entryLite) as {
      name?: string;
      stateKey?: string;
      promise?: string;
      service?: string;
      handler?: string;
    };
    if (obj.name) return obj.name;
    if (obj.stateKey) return `state:${obj.stateKey}`;
    if (obj.promise) return `promise:${obj.promise}`;
    if (obj.service && obj.handler) return `${obj.service}.${obj.handler}`;
  } catch {
    // ignore
  }
  return "";
}

/**
 * Calm Live Cluster Topology SVG — animates dashed flow strictly when streaming or failing over
 * (zero idle visual noise). Lives cleanly inside the Timeline tab so Storage & SQL get full height.
 */
function LiveTopologySvg({
  nodes,
  activeLeader,
  activeRangeId,
  activeTerm,
  isStreaming,
  isSuspended,
  failover,
}: {
  nodes: Array<{ id: string; healthy: boolean; latencyMs: number | null }>;
  activeLeader: string;
  activeRangeId: number;
  activeTerm: number;
  isStreaming: boolean;
  isSuspended: boolean;
  failover: FailoverBanner | null;
}) {
  const nodeA = nodes.find((n) => n.id === "node-a") ?? { id: "node-a", healthy: true, latencyMs: null };
  const nodeB = nodes.find((n) => n.id === "node-b") ?? { id: "node-b", healthy: true, latencyMs: null };

  const aLeader = activeLeader === "node-a" && nodeA.healthy;
  const bLeader = activeLeader === "node-b" && nodeB.healthy;
  const aDead = !nodeA.healthy;
  const bDead = !nodeB.healthy;
  const recovering = Boolean(failover && !failover.recoveredMs);
  const animateWires = isStreaming || recovering;

  const clientColor = isSuspended ? "#60a5fa" : isStreaming ? "#f5a623" : "#70798c";
  const clientStatus = isSuspended ? "0 B RAM" : isStreaming ? "LIVE SSE" : "IDLE";

  return (
    <details
      open
      style={{
        borderRadius: "var(--wm-radius-md)",
        border: "1px solid var(--wm-line-strong)",
        background: "var(--wm-panel)",
        overflow: "hidden",
      }}
    >
      <summary
        style={{
          padding: "8px 12px",
          fontSize: 12,
          fontWeight: 500,
          color: "var(--wm-text)",
          cursor: "pointer",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          userSelect: "none",
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <ChevronDown size={12} color="var(--wm-muted)" />
          Cluster Topology
        </span>
        <span className="mono" style={{ fontSize: 11, color: "var(--wm-muted)" }}>
          r{activeRangeId} · t{activeTerm}
        </span>
      </summary>

      <div className="wm-topo-bg" style={{ padding: "8px 8px 6px", borderTop: "1px solid var(--wm-line)" }}>
        <svg viewBox="0 0 460 116" style={{ width: "100%", height: "auto", display: "block" }}>
          {/* Client -> Node A & Node B */}
          <path
            d="M 92 58 C 120 58, 124 30, 150 30"
            fill="none"
            stroke={aDead ? "#ef4444" : aLeader ? "#34d399" : "#252b3b"}
            strokeWidth={aLeader || aDead ? 1.8 : 1.1}
            strokeDasharray={aDead ? "3 5" : undefined}
            className={aLeader && animateWires ? "svg-flow" : undefined}
            opacity={aLeader || aDead ? 0.9 : 0.55}
          />
          <path
            d="M 92 58 C 120 58, 124 86, 150 86"
            fill="none"
            stroke={bDead ? "#ef4444" : bLeader ? "#34d399" : "#252b3b"}
            strokeWidth={bLeader || bDead ? 1.8 : 1.1}
            strokeDasharray={bDead ? "3 5" : undefined}
            className={bLeader && animateWires ? "svg-flow" : undefined}
            opacity={bLeader || bDead ? 0.9 : 0.55}
          />

          {/* Node A & Node B -> S3 */}
          <path
            d="M 294 30 C 322 30, 326 58, 354 58"
            fill="none"
            stroke={aDead ? "#ef4444" : aLeader ? "#f5a623" : "#252b3b"}
            strokeWidth={aLeader ? 1.8 : 1.1}
            strokeDasharray={aDead ? "3 5" : undefined}
            className={aLeader && animateWires ? "svg-flow" : undefined}
            opacity={aLeader ? 0.9 : 0.5}
          />
          <path
            d="M 294 86 C 322 86, 326 58, 354 58"
            fill="none"
            stroke={bDead ? "#ef4444" : bLeader ? "#f5a623" : "#252b3b"}
            strokeWidth={bLeader ? 1.8 : 1.1}
            strokeDasharray={bDead ? "3 5" : undefined}
            className={bLeader && animateWires ? "svg-flow" : undefined}
            opacity={bLeader ? 0.9 : 0.5}
          />

          {/* Left: Client */}
          <g transform="translate(8, 33)">
            <rect width="84" height="50" rx="7" fill="#101319" stroke="rgba(255,255,255,0.12)" strokeWidth="1" />
            <text x="10" y="20" fill="#8b93a5" fontFamily="ui-monospace, monospace" fontSize="8.5">
              STUDIO
            </text>
            <text x="10" y="36" fill="#f3f4f6" fontFamily="ui-monospace, monospace" fontSize="10" fontWeight="600">
              {clientStatus}
            </text>
            <circle cx="72" cy="16" r="3" fill={clientColor} />
          </g>

          {/* Center Top: node-a */}
          <g transform="translate(150, 8)">
            <rect
              width="144"
              height="44"
              rx="7"
              fill={aDead ? "rgba(239,68,68,0.12)" : aLeader ? "rgba(52,211,153,0.07)" : "#101319"}
              stroke={aDead ? "#ef4444" : aLeader ? "rgba(52,211,153,0.55)" : "rgba(255,255,255,0.1)"}
              strokeWidth="1.2"
            />
            <circle cx="13" cy="17" r="3.5" fill={aDead ? "#ef4444" : aLeader ? "#34d399" : "#70798c"} />
            <text x="23" y="21" fill="#f3f4f6" fontFamily="ui-monospace, monospace" fontSize="11" fontWeight="600">
              node-a
            </text>
            <text
              x="134"
              y="20"
              textAnchor="end"
              fill={aDead ? "#fca5a5" : aLeader ? "#34d399" : "#8b93a5"}
              fontFamily="ui-monospace, monospace"
              fontSize="8.5"
              fontWeight="600"
            >
              {aDead ? "KILLED" : aLeader ? "LEADER" : "STANDBY"}
            </text>
            <text x="12" y="36" fill="#70798c" fontFamily="ui-monospace, monospace" fontSize="8.5">
              {aDead ? "restarting…" : `stateless · ${nodeA.latencyMs ?? "—"}ms`}
            </text>
          </g>

          {/* Center Bottom: node-b */}
          <g transform="translate(150, 64)">
            <rect
              width="144"
              height="44"
              rx="7"
              fill={bDead ? "rgba(239,68,68,0.12)" : bLeader ? "rgba(52,211,153,0.07)" : "#101319"}
              stroke={bDead ? "#ef4444" : bLeader ? "rgba(52,211,153,0.55)" : "rgba(255,255,255,0.1)"}
              strokeWidth="1.2"
            />
            <circle cx="13" cy="17" r="3.5" fill={bDead ? "#ef4444" : bLeader ? "#34d399" : "#70798c"} />
            <text x="23" y="21" fill="#f3f4f6" fontFamily="ui-monospace, monospace" fontSize="11" fontWeight="600">
              node-b
            </text>
            <text
              x="134"
              y="20"
              textAnchor="end"
              fill={bDead ? "#fca5a5" : bLeader ? "#34d399" : "#8b93a5"}
              fontFamily="ui-monospace, monospace"
              fontSize="8.5"
              fontWeight="600"
            >
              {bDead ? "KILLED" : bLeader ? "LEADER" : "STANDBY"}
            </text>
            <text x="12" y="36" fill="#70798c" fontFamily="ui-monospace, monospace" fontSize="8.5">
              {bDead ? "restarting…" : `stateless · ${nodeB.latencyMs ?? "—"}ms`}
            </text>
          </g>

          {/* Right: 1x S3 Bucket */}
          <g transform="translate(354, 29)">
            <rect
              width="98"
              height="58"
              rx="7"
              fill="#101319"
              stroke="rgba(245,166,35,0.35)"
              strokeWidth="1.2"
            />
            <text x="10" y="19" fill="#f5a623" fontFamily="ui-monospace, monospace" fontSize="8.5" fontWeight="600">
              1× S3 BUCKET
            </text>
            <text x="10" y="35" fill="#f3f4f6" fontFamily="ui-monospace, monospace" fontSize="9.5">
              WAL · Queues
            </text>
            <text x="10" y="49" fill="#70798c" fontFamily="ui-monospace, monospace" fontSize="8.5">
              0 DBs · 0 Redis
            </text>
          </g>
        </svg>
      </div>
    </details>
  );
}

export function XRayDrawer({
  chatId,
  isStreaming,
  onDataUpdate,
  killTriggerRef,
  sessionArtifacts = [],
}: {
  chatId: string;
  isStreaming: boolean;
  onDataUpdate?: (data: XRaySessionData) => void;
  killTriggerRef?: React.MutableRefObject<(() => void) | null>;
  sessionArtifacts?: Array<{
    id: string;
    sha256: string;
    size: number;
    content_type: string;
    label?: string;
  }>;
}) {
  const [tab, setTab] = useState<"timeline" | "storage" | "sql">("timeline");
  const [data, setData] = useState<XRaySessionData | null>(null);
  const [killing, setKilling] = useState(false);
  const [killError, setKillError] = useState<string | null>(null);
  const [failover, setFailover] = useState<FailoverBanner | null>(null);
  const [liveFailoverSec, setLiveFailoverSec] = useState(0);

  const failoverRef = useRef<FailoverBanner | null>(null);
  failoverRef.current = failover;
  const dataRef = useRef<XRaySessionData | null>(null);
  dataRef.current = data;
  const pollSeqRef = useRef(0);
  const inFlightRef = useRef(false);

  // Live stopwatch while waiting for peer lease takeover after SIGKILL
  useEffect(() => {
    if (!failover || failover.recoveredMs !== undefined) return;
    const t = setInterval(() => {
      setLiveFailoverSec((Date.now() - failover.killedAtMs) / 1000);
    }, 100);
    return () => clearInterval(t);
  }, [failover]);

  const fetchSession = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    const seq = ++pollSeqRef.current;
    try {
      const res = await fetch(`/api/xray/session/${encodeURIComponent(chatId)}`, {
        cache: "no-store",
      });
      if (!res.ok || seq !== pollSeqRef.current) return;
      const json = (await res.json()) as XRaySessionData;
      if (seq !== pollSeqRef.current) return;

      // Preserve last-known spans/journal during transient partial reads (e.g. leader re-election)
      const prev = dataRef.current;
      let nextData: XRaySessionData = json;
      if (prev && prev.chatId === json.chatId) {
        const transientEmpty =
          Boolean(json.partial || json.queryError) ||
          (!json.invocation && Boolean(prev.invocation)) ||
          (json.invocation?.id === prev.invocation?.id &&
            json.spans.length === 0 &&
            prev.spans.length > 0);

        if (transientEmpty) {
          nextData = {
            ...json,
            invocation: json.invocation ?? prev.invocation,
            turnCount: Math.max(json.turnCount, prev.turnCount),
            spans: json.spans.length > 0 ? json.spans : prev.spans,
            journal: json.journal.length > 0 ? json.journal : prev.journal,
            tokens:
              json.tokens.input + json.tokens.output > 0 || prev.tokens.input + prev.tokens.output === 0
                ? json.tokens
                : prev.tokens,
            storage: {
              stateRows: json.storage.stateRows.length > 0 ? json.storage.stateRows : prev.storage.stateRows,
              segmentRows:
                json.storage.segmentRows.length > 0 ? json.storage.segmentRows : prev.storage.segmentRows,
            },
            pendingApprovals:
              json.partial && json.pendingApprovals.length === 0
                ? prev.pendingApprovals
                : json.pendingApprovals,
            childInvocations:
              json.childInvocations.length > 0 ? json.childInvocations : prev.childInvocations,
            artifacts: json.artifacts.length > 0 ? json.artifacts : prev.artifacts,
            queues: (json.queues?.length ?? 0) > 0 ? json.queues : prev.queues,
          };
        }
      }

      dataRef.current = nextData;
      setData(nextData);
      onDataUpdate?.(nextData);

      const curFailover = failoverRef.current;
      if (curFailover && !curFailover.recoveredMs) {
        const rangeInfo = json.cluster.ranges.find((r) => r.range === curFailover.range);
        if (
          rangeInfo &&
          rangeInfo.leader &&
          (rangeInfo.term > curFailover.oldTerm || rangeInfo.leader !== curFailover.killedNode)
        ) {
          setFailover({
            ...curFailover,
            newLeader: rangeInfo.leader,
            newTerm: rangeInfo.term,
            recoveredMs: Date.now() - curFailover.killedAtMs,
          });
        }
      }
    } catch {
      // ignore transient poll failures during SIGKILL
    } finally {
      inFlightRef.current = false;
    }
  }, [chatId, onDataUpdate]);

  useEffect(() => {
    void fetchSession();
    const intervalMs = isStreaming || (failover && !failover.recoveredMs) ? 700 : 2400;
    const timer = setInterval(() => void fetchSession(), intervalMs);
    return () => clearInterval(timer);
  }, [fetchSession, isStreaming, failover]);

  const triggerKill = useCallback(async () => {
    if (killing) return;
    setKilling(true);
    setKillError(null);
    try {
      const res = await fetch("/api/chaos/kill", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chatId }),
      });
      const payload = (await res.json()) as {
        error?: string;
        killedNode?: string;
        range?: number;
        oldTerm?: number;
        killedAtMs?: number;
      };
      if (!res.ok) {
        setKillError(payload.error ?? `Kill refused (HTTP ${res.status})`);
      } else if (payload.killedNode) {
        setLiveFailoverSec(0);
        setFailover({
          killedNode: payload.killedNode,
          range: payload.range ?? 0,
          oldTerm: payload.oldTerm ?? 0,
          killedAtMs: payload.killedAtMs ?? Date.now(),
        });
        void fetchSession();
      }
    } catch (err) {
      setKillError(err instanceof Error ? err.message : "Kill request failed");
    } finally {
      setKilling(false);
    }
  }, [chatId, fetchSession, killing]);

  useEffect(() => {
    if (killTriggerRef) {
      killTriggerRef.current = triggerKill;
    }
  }, [killTriggerRef, triggerKill]);

  const activeLeader = data?.cluster.activeRange?.leader ?? "node-a";
  const activeRangeId = data?.cluster.activeRange?.range ?? 0;
  const activeTerm = data?.cluster.activeRange?.term ?? 0;
  const isSuspended =
    (data?.pendingApprovals.length ?? 0) > 0 || data?.invocation?.status === "suspended";

  const totalStateBytes = (data?.storage.stateRows ?? []).reduce(
    (sum, r) => sum + (Number(r.value_len) || 0),
    0,
  );
  const totalSegmentBytes = (data?.storage.segmentRows ?? []).reduce(
    (sum, r) => sum + (Number(r.total_bytes) || 0),
    0,
  );
  const totalSegments = (data?.storage.segmentRows ?? []).reduce(
    (sum, r) => sum + (Number(r.segment_count) || 0),
    0,
  );

  const mergedArtifacts = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{
      id: string;
      sha256: string;
      size: number;
      content_type: string;
      label?: string;
    }> = [];
    for (const art of [...(data?.artifacts ?? []), ...sessionArtifacts]) {
      const key = `${art.id}:${art.sha256}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(art);
    }
    return out;
  }, [data?.artifacts, sessionArtifacts]);

  const totalArtifactBytes = mergedArtifacts.reduce((sum, a) => sum + (Number(a.size) || 0), 0);

  const lastKillAtMs = failover?.killedAtMs ?? data?.chaos.lastKillEvent?.killedAtMs ?? null;
  const hasReplayedSteps =
    (data?.tokens.maxAttempt ?? 1) > 1 ||
    failover?.recoveredMs !== undefined ||
    (data?.chaos.totalKills ?? 0) > 0;

  const timelineMilestones = useMemo<TimelineMilestone[]>(() => {
    const raw = data?.spans ?? [];
    let llmIndex = 0;
    const spanMilestones: TimelineMilestone[] = raw
      .filter((s) => s.name.startsWith("llm ") || s.name.startsWith("tool "))
      .map((sp) => {
        const isLlm = sp.name.startsWith("llm ");
        if (isLlm) llmIndex += 1;
        const toolName = !isLlm ? sp.name.replace(/^tool\s+/, "") : "";
        const startNum = sp.start_ts ? Number(sp.start_ts) : NaN;
        const endNum = sp.end_ts ? Number(sp.end_ts) : NaN;
        return {
          id: sp.span_id,
          kind: isLlm ? ("llm" as const) : ("tool" as const),
          label: isLlm ? `LLM #${llmIndex}` : toolName,
          sublabel: isLlm
            ? sp.name.replace(/^llm\s+/, "")
            : toolName === "dispatchSpecialists"
              ? "Parallel Specialist Swarm"
              : toolName === "confirmResearchPlan"
                ? "Plan Gate (0 B RAM)"
                : toolName === "extractSources"
                  ? "Queue · crawl/source-fetch"
                  : toolName === "runDeepCrawl"
                    ? "Approved Queue Fan-Out"
                    : "Durable step",
          inTok: sp.input_tokens ?? 0,
          outTok: sp.output_tokens ?? 0,
          step: sp.step ?? 0,
          attempt: sp.attempt ?? 0,
          startMs: Number.isFinite(startNum) && startNum > 0 ? startNum : null,
          endMs: Number.isFinite(endNum) && endNum > 0 ? endNum : null,
          unfinished: Boolean(sp.unfinished),
          status: sp.status ?? "ok",
        };
      });

    const specialists = (data?.childInvocations ?? [])
      .filter((c) => c.service === "SpecialistAgent")
      .slice()
      .reverse();

    const specialistMilestones: TimelineMilestone[] = specialists.map((c, idx) => {
      const parsedStart =
        typeof c.created_at === "number"
          ? c.created_at
          : typeof c.created_at === "string"
            ? Number.isFinite(Number(c.created_at))
              ? Number(c.created_at)
              : Date.parse(c.created_at)
            : NaN;
      const startMs = Number.isFinite(parsedStart) && parsedStart > 0 ? parsedStart : null;
      const dur = typeof c.duration_ms === "number" && c.duration_ms > 0 ? c.duration_ms : null;
      const unfinished = c.status === "running" || c.status === "queued" || c.status === "suspended";
      return {
        id: `spec-${c.id}`,
        kind: "specialist" as const,
        label: `Specialist #${idx + 1}`,
        sublabel: `Parallel sub-agent · ${c.id.slice(0, 8)}`,
        inTok: 0,
        outTok: 0,
        step: idx + 1,
        attempt: 0,
        startMs,
        endMs: startMs !== null && dur !== null ? startMs + dur : null,
        unfinished,
        status: c.status,
      };
    });

    return [...spanMilestones, ...specialistMilestones].sort(
      (a, b) => (a.startMs ?? Number.MAX_SAFE_INTEGER) - (b.startMs ?? Number.MAX_SAFE_INTEGER),
    );
  }, [data?.childInvocations, data?.spans]);

  return (
    <aside className="xray-pane" aria-label="Cairnflow X-Ray">
      {/* Slim 44px Pinned Leader & Kill Switch Bar */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b border-white/[0.07] px-3">
        <div className="flex min-w-0 items-center gap-1.5">
          <span
            className={`h-1.5 w-1.5 shrink-0 rounded-full ${
              failover && !failover.recoveredMs ? "bg-red-500" : "bg-emerald-400"
            }`}
          />
          <span className="mono text-xs font-medium text-foreground">{activeLeader}</span>
          <span className="mono text-[11px] text-muted-foreground">
            r{activeRangeId} · t{activeTerm}
          </span>
        </div>

        <Button
          type="button"
          variant="destructive"
          size="sm"
          onClick={() => void triggerKill()}
          disabled={killing || !data?.chaos.canKill}
          title="Send real SIGKILL (docker kill -s KILL) to active leader"
        >
          <Zap className="h-3 w-3" />
          {killing
            ? "Killing…"
            : data?.chaos.cooldownRemainingSec
              ? `Cooldown ${data.chaos.cooldownRemainingSec}s`
              : (data?.cluster.healthyNodeCount ?? 0) < 2
                ? "Recovering…"
                : `Kill ${activeLeader}`}
        </Button>
      </div>

      {/* Transient Failover or Error Banner */}
      {(failover || killError) && (
        <div
          className={`mono flex items-center gap-1.5 border-b border-white/[0.07] px-3 py-2 text-[11px] ${
            killError
              ? "bg-red-500/10 text-red-300"
              : failover?.recoveredMs
                ? "bg-purple-500/10 text-purple-300"
                : "bg-red-500/10 text-red-300"
          }`}
        >
          <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
          {killError ? (
            <span>{killError}</span>
          ) : failover?.recoveredMs ? (
            <span>
              Failover in {(failover.recoveredMs / 1000).toFixed(1)}s → {failover.newLeader} (t
              {failover.newTerm}) · replayed from S3
            </span>
          ) : (
            <span>
              SIGKILL → {failover?.killedNode} · electing leader… {liveFailoverSec.toFixed(1)}s
            </span>
          )}
        </div>
      )}

      {/* Radix Tabs Bar */}
      <div className="flex h-10 shrink-0 items-center border-b border-white/[0.07] px-3">
        <Tabs value={tab} onValueChange={(v) => setTab(v as "timeline" | "storage" | "sql")} className="w-full">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="timeline">
              <Activity className="h-3 w-3" />
              Timeline
            </TabsTrigger>
            <TabsTrigger value="storage">
              <Database className="h-3 w-3" />
              Storage
            </TabsTrigger>
            <TabsTrigger value="sql">
              <Terminal className="h-3 w-3" />
              SQL
            </TabsTrigger>
          </TabsList>
        </Tabs>
      </div>

      {/* Single Smooth Scroll Container (full remaining vertical viewport) */}
      <div style={{ flex: 1, overflowY: "auto", padding: 12 }}>
        {tab === "timeline" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {(data?.pendingApprovals.length ?? 0) > 0 && (
              <div
                style={{
                  padding: "9px 11px",
                  borderRadius: "var(--wm-radius-sm)",
                  border: "1px solid rgba(96, 165, 250, 0.3)",
                  background: "var(--wm-wait-soft)",
                  color: "var(--wm-wait)",
                  fontSize: 12,
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                }}
              >
                <PauseCircle size={14} style={{ flexShrink: 0 }} />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>Suspended in S3 · 0 B RAM</div>
                  <div
                    className="mono"
                    style={{
                      fontSize: 10.5,
                      opacity: 0.85,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {data!.pendingApprovals.map((p) => p.name).join(", ")}
                  </div>
                </div>
              </div>
            )}

            <LiveTopologySvg
              nodes={data?.cluster.nodes ?? []}
              activeLeader={activeLeader}
              activeRangeId={activeRangeId}
              activeTerm={activeTerm}
              isStreaming={isStreaming}
              isSuspended={isSuspended}
              failover={failover}
            />

            <ExecutionWaterfallChart
              milestones={timelineMilestones}
              hasReplayedSteps={hasReplayedSteps}
              lastKillAtMs={lastKillAtMs}
            />

            <TokenBurnChart
              milestones={timelineMilestones}
              hasReplayedSteps={hasReplayedSteps}
            />

            {(data?.journal.length ?? 0) > 0 && (
              <details
                style={{
                  borderRadius: "var(--wm-radius-sm)",
                  border: "1px solid var(--wm-line)",
                  background: "var(--wm-panel)",
                  overflow: "hidden",
                }}
              >
                <summary
                  style={{
                    padding: "8px 11px",
                    fontSize: 12,
                    color: "var(--wm-muted)",
                    cursor: "pointer",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    userSelect: "none",
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                    <ChevronDown size={12} />
                    Raw journal frames ({data!.journal.length})
                  </span>
                  <span className="mono" style={{ color: "var(--wm-faint)", fontSize: 10.5 }}>
                    sys_journal
                  </span>
                </summary>
                <div style={{ borderTop: "1px solid var(--wm-line)" }}>
                  {data!.journal.slice(-30).map((entry, idx) => {
                    const detail = parseEntryName(entry.entry_lite);
                    return (
                      <div
                        key={entry.index}
                        className="mono"
                        style={{
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                          gap: 8,
                          padding: "4px 10px",
                          borderTop: idx === 0 ? "none" : "1px solid var(--wm-line)",
                          fontSize: 11,
                        }}
                      >
                        <div style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
                          <span style={{ color: "var(--wm-faint)" }}>#{entry.index}</span>
                          <span style={{ color: "var(--wm-text)" }}>{entry.name}</span>
                          {detail && (
                            <span
                              style={{
                                color: "var(--wm-faint)",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {detail}
                            </span>
                          )}
                        </div>
                        <span style={{ color: "var(--wm-faint)", flexShrink: 0 }}>
                          {formatBytes(entry.payload_len)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </details>
            )}
          </div>
        )}

        {tab === "storage" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            <S3StorageDonutChart
              stateBytes={totalStateBytes}
              segmentBytes={totalSegmentBytes}
              artifactBytes={totalArtifactBytes}
              segmentCount={totalSegments}
            />

            <QueuePressureCard queues={data?.queues ?? []} />

            <div>
              <div
                style={{
                  fontSize: 12,
                  fontWeight: 500,
                  color: "var(--wm-muted)",
                  marginBottom: 7,
                  display: "flex",
                  justifyContent: "space-between",
                }}
              >
                <span>Captured S3 Artifacts</span>
                <span className="mono" style={{ fontSize: 11 }}>
                  {mergedArtifacts.length}
                </span>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                {mergedArtifacts.map((art) => (
                  <a
                    key={`${art.id}-${art.sha256}`}
                    href={`/api/artifacts/${art.id}/${art.sha256}`}
                    target="_blank"
                    rel="noreferrer"
                    className="mono"
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      gap: 8,
                      padding: "6px 9px",
                      borderRadius: 6,
                      background: "var(--wm-panel)",
                      border: "1px solid var(--wm-line)",
                      fontSize: 11,
                      color: "var(--wm-text)",
                    }}
                  >
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {art.label ? `${art.label} · ` : ""}
                      {art.content_type.split(";")[0]} · {art.sha256.slice(0, 8)}
                    </span>
                    <span style={{ color: "var(--wm-muted)", flexShrink: 0 }}>{formatBytes(art.size)}</span>
                  </a>
                ))}
                {mergedArtifacts.length === 0 && (
                  <div style={{ fontSize: 12, color: "var(--wm-faint)" }}>
                    No S3 artifacts captured in this session yet.
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {tab === "sql" && <SqlExplorer compact />}
      </div>
    </aside>
  );
}
