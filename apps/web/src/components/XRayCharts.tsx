"use client";

import { useMemo, useState } from "react";
import { Cpu, Layers, Network, Sparkles, Wrench } from "lucide-react";

export interface TimelineMilestone {
  id: string;
  kind: "llm" | "tool" | "specialist";
  label: string;
  sublabel: string;
  inTok: number;
  outTok: number;
  step: number;
  attempt: number;
  startMs: number | null;
  endMs: number | null;
  unfinished: boolean;
  status: string;
}

function fmtDuration(ms: number): string {
  if (!Number.isFinite(ms) || ms < 0) return "0ms";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)}s`;
  const m = Math.floor(ms / 60_000);
  const s = ((ms % 60_000) / 1000).toFixed(0).padStart(2, "0");
  return `${m}m${s}s`;
}

function fmtTokens(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

function fmtBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * 1. Execution Waterfall (Gantt) Chart
 * Glanceable timeline of every LLM call & Durable Tool/Queue step using real sys_span timestamps.
 */
export function ExecutionWaterfallChart({
  milestones,
  hasReplayedSteps,
  lastKillAtMs = null,
}: {
  milestones: TimelineMilestone[];
  hasReplayedSteps: boolean;
  lastKillAtMs?: number | null;
}) {
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const computed = useMemo(() => {
    if (milestones.length === 0) {
      return { rows: [], minStart: 0, totalSpanMs: 1 };
    }
    const validStarts = milestones
      .map((m) => m.startMs)
      .filter((v): v is number => v !== null && v > 0);
    const minStart = validStarts.length > 0 ? Math.min(...validStarts) : 0;

    const nowFallback = validStarts.length > 0 ? Math.max(...validStarts) + 2000 : Date.now();
    const validEnds = milestones
      .map((m) => m.endMs ?? (m.startMs ? m.startMs + 2500 : null))
      .filter((v): v is number => v !== null && v > 0);
    const maxEnd = Math.max(nowFallback, ...(validEnds.length > 0 ? validEnds : [minStart + 1000]));
    const totalSpanMs = Math.max(500, maxEnd - minStart);

    const rows = milestones.map((m, idx) => {
      const start = m.startMs ?? minStart + (idx / Math.max(1, milestones.length)) * totalSpanMs;
      const end = m.unfinished
        ? maxEnd
        : Math.max(start + 15, m.endMs ?? start + 400);
      const durationMs = Math.max(0, end - start);
      const leftPct = Math.max(0, Math.min(97, ((start - minStart) / totalSpanMs) * 100));
      const widthPct = Math.max(2.2, Math.min(100 - leftPct, (durationMs / totalSpanMs) * 100));
      const replayed =
        !m.unfinished &&
        (m.attempt > 1 ||
          (hasReplayedSteps &&
            lastKillAtMs !== null &&
            m.endMs !== null &&
            m.endMs <= lastKillAtMs));
      return {
        ...m,
        durationMs,
        leftPct,
        widthPct,
        replayed,
      };
    });

    return { rows, minStart, totalSpanMs };
  }, [milestones, hasReplayedSteps, lastKillAtMs]);

  const activeRow =
    computed.rows.find((r) => r.id === selectedId) ??
    computed.rows.find((r) => r.unfinished) ??
    computed.rows[computed.rows.length - 1] ??
    null;

  if (computed.rows.length === 0) {
    return (
      <div
        style={{
          padding: "22px 16px",
          borderRadius: "var(--wm-radius-md)",
          border: "1px dashed var(--wm-line-strong)",
          textAlign: "center",
        }}
      >
        <Sparkles size={18} color="var(--wm-accent)" style={{ marginBottom: 8 }} />
        <div style={{ fontSize: 13, fontWeight: 550, color: "var(--wm-ink)", marginBottom: 4 }}>
          Execution Waterfall
        </div>
        <div className="mono" style={{ fontSize: 11.5, color: "var(--wm-muted)", lineHeight: 1.5 }}>
          Each LLM step and Durable Queue call appears here as a live Gantt bar persisted to S3.
        </div>
      </div>
    );
  }

  return (
    <div
      style={{
        borderRadius: "var(--wm-radius-md)",
        border: "1px solid var(--wm-line-strong)",
        background: "var(--wm-surface)",
        overflow: "hidden",
      }}
    >
      {/* Chart Header + Calm Legend */}
      <div
        style={{
          padding: "10px 12px 8px",
          borderBottom: "1px solid var(--wm-line)",
          background: "var(--wm-panel)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
          <div style={{ fontSize: 12.5, fontWeight: 600, color: "var(--wm-ink)" }}>
            Execution Waterfall
          </div>
          <span className="mono" style={{ fontSize: 11, color: "var(--wm-muted)" }}>
            {fmtDuration(computed.totalSpanMs)} · {computed.rows.length} steps
          </span>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 10,
            marginTop: 6,
            fontSize: 11,
            color: "var(--wm-muted)",
          }}
        >
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <span style={{ width: 7, height: 7, borderRadius: 2, background: "#94a3b8" }} />
            LLM
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <span style={{ width: 7, height: 7, borderRadius: 2, background: "#60a5fa" }} />
            Tool / Queue
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <span style={{ width: 7, height: 7, borderRadius: 2, background: "#38bdf8" }} />
            Sub-Agent
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <span style={{ width: 7, height: 7, borderRadius: 2, background: "var(--wm-accent)" }} />
            Live
          </span>
          {computed.rows.some((r) => r.replayed) && (
            <span style={{ display: "inline-flex", alignItems: "center", gap: 4, color: "var(--wm-replay)" }}>
              <span style={{ width: 7, height: 7, borderRadius: 2, background: "var(--wm-replay)" }} />
              Replayed (0ms)
            </span>
          )}
        </div>
      </div>

      {/* Time Scale Axis */}
      <div
        className="mono"
        style={{
          display: "grid",
          gridTemplateColumns: "92px 1fr 46px",
          alignItems: "center",
          padding: "5px 10px 3px",
          fontSize: 9.5,
          color: "var(--wm-faint)",
          borderBottom: "1px solid rgba(255,255,255,0.03)",
        }}
      >
        <span>STEP</span>
        <div style={{ display: "flex", justifyContent: "space-between", padding: "0 2px" }}>
          <span>0s</span>
          <span>{fmtDuration(computed.totalSpanMs * 0.5)}</span>
          <span>{fmtDuration(computed.totalSpanMs)}</span>
        </div>
        <span style={{ textAlign: "right" }}>TIME</span>
      </div>

      {/* Waterfall Rows (no inner scroll trap — flows smoothly in parent X-Ray scroll) */}
      <div
        style={{
          padding: "4px 6px 6px",
          display: "flex",
          flexDirection: "column",
          gap: 2,
        }}
      >
        {computed.rows.map((row) => {
          const isSelected = activeRow?.id === row.id;
          const barColor = row.unfinished
            ? "var(--wm-accent)"
            : row.replayed
              ? "var(--wm-replay)"
              : row.kind === "specialist"
                ? "#38bdf8"
                : row.kind === "llm"
                  ? "#94a3b8"
                  : "#60a5fa";

          return (
            <button
              key={row.id}
              type="button"
              onClick={() => setSelectedId(row.id)}
              onMouseEnter={() => setSelectedId(row.id)}
              className="mono"
              style={{
                display: "grid",
                gridTemplateColumns: "88px 1fr 48px",
                alignItems: "center",
                gap: 6,
                padding: "4px 6px",
                borderRadius: 5,
                border: isSelected ? "1px solid var(--wm-line-max)" : "1px solid transparent",
                background: isSelected ? "rgba(255,255,255,0.04)" : "transparent",
                cursor: "pointer",
                textAlign: "left",
                width: "100%",
              }}
            >
              {/* Left step label */}
              <span
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  fontSize: 10.5,
                  color: row.kind === "llm" ? "var(--wm-ink)" : "var(--wm-text)",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  fontWeight: row.kind === "llm" ? 600 : 500,
                }}
              >
                {row.kind === "llm" ? (
                  <Cpu size={10} color="var(--wm-ok)" style={{ flexShrink: 0 }} />
                ) : row.kind === "specialist" ? (
                  <Network size={10} color="#22d3ee" style={{ flexShrink: 0 }} />
                ) : (
                  <Wrench size={10} color="var(--wm-wait)" style={{ flexShrink: 0 }} />
                )}
                <span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>
                  {row.label.replace("LLM Step ", "LLM ")}
                </span>
              </span>

              {/* Bar track with 25/50/75% guide lines */}
              <div
                style={{
                  position: "relative",
                  height: 14,
                  borderRadius: 3,
                  background: "rgba(255,255,255,0.025)",
                  overflow: "hidden",
                }}
              >
                <span
                  style={{
                    position: "absolute",
                    left: "50%",
                    top: 0,
                    bottom: 0,
                    width: 1,
                    background: "rgba(255,255,255,0.05)",
                  }}
                />
                <div
                  className={row.unfinished ? "pulse-dot" : undefined}
                  style={{
                    position: "absolute",
                    left: `${row.leftPct}%`,
                    width: `${row.widthPct}%`,
                    top: 2,
                    bottom: 2,
                    borderRadius: 3,
                    background: barColor,
                    boxShadow: isSelected ? `0 0 10px ${barColor}` : "none",
                    opacity: isSelected ? 1 : 0.88,
                  }}
                />
              </div>

              {/* Right duration */}
              <span
                style={{
                  fontSize: 10,
                  textAlign: "right",
                  color: row.unfinished
                    ? "var(--wm-accent)"
                    : row.replayed
                      ? "var(--wm-replay)"
                      : "var(--wm-muted)",
                  fontWeight: row.unfinished || row.replayed ? 600 : 500,
                }}
              >
                {row.unfinished ? "live" : row.replayed ? "↺ 0ms" : fmtDuration(row.durationMs)}
              </span>
            </button>
          );
        })}
      </div>

      {/* Selected Step Inspector Footer */}
      {activeRow && (
        <div
          className="mono"
          style={{
            padding: "8px 12px",
            borderTop: "1px solid var(--wm-line)",
            background: "rgba(7, 8, 11, 0.55)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
            fontSize: 10.5,
          }}
        >
          <div style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            <span style={{ color: "var(--wm-ink)", fontWeight: 600 }}>{activeRow.label}</span>
            <span style={{ color: "var(--wm-muted)" }}> · {activeRow.sublabel}</span>
          </div>
          <div style={{ flexShrink: 0, color: "var(--wm-text)" }}>
            {activeRow.kind === "llm" ? (
              <>
                <span style={{ color: "var(--wm-wait)" }}>{fmtTokens(activeRow.inTok)} in</span>
                {" / "}
                <span style={{ color: "var(--wm-accent)" }}>{fmtTokens(activeRow.outTok)} out</span>
                {" · "}
                {fmtDuration(activeRow.durationMs)}
              </>
            ) : (
              <>
                step #{activeRow.step} · {fmtDuration(activeRow.durationMs)}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * 2. LLM Token Growth Column Chart
 * Instantly visualizes context growth across multi-step agent turns (Input vs Output tokens).
 */
export function TokenBurnChart({
  milestones,
  hasReplayedSteps,
}: {
  milestones: TimelineMilestone[];
  hasReplayedSteps: boolean;
}) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const llmSteps = useMemo(
    () => milestones.filter((m) => m.kind === "llm"),
    [milestones],
  );

  if (llmSteps.length === 0) return null;

  const maxTotal = Math.max(
    500,
    ...llmSteps.map((s) => s.inTok + s.outTok),
  );
  const totalIn = llmSteps.reduce((sum, s) => sum + s.inTok, 0);
  const totalOut = llmSteps.reduce((sum, s) => sum + s.outTok, 0);
  const activeStep = hoveredIdx !== null ? llmSteps[hoveredIdx] : llmSteps[llmSteps.length - 1];

  const chartW = 360;
  const chartH = 92;
  const padL = 34;
  const padR = 8;
  const padT = 8;
  const padB = 18;
  const plotW = chartW - padL - padR;
  const plotH = chartH - padT - padB;
  const slotW = plotW / Math.max(1, llmSteps.length);
  const barW = Math.min(28, Math.max(10, slotW * 0.56));

  return (
    <div
      style={{
        borderRadius: "var(--wm-radius-md)",
        border: "1px solid var(--wm-line-strong)",
        background: "var(--wm-surface)",
        overflow: "hidden",
      }}
    >
      <div
        style={{
          padding: "10px 12px 6px",
          display: "flex",
          alignItems: "flex-start",
          justifyContent: "space-between",
          gap: 8,
        }}
      >
        <div>
          <div className="mono" style={{ fontSize: 10.5, fontWeight: 650, color: "var(--wm-ink)", letterSpacing: "0.04em" }}>
            LLM TOKEN BURN PER STEP
          </div>
          <div style={{ fontSize: 11, color: "var(--wm-muted)", marginTop: 1 }}>
            Input context vs generated output — journaled so crashes never re-bill
          </div>
        </div>
        <span className="mono" style={{ fontSize: 11, fontWeight: 650, color: "var(--wm-ink)", flexShrink: 0 }}>
          {fmtTokens(totalIn + totalOut)} tok
        </span>
      </div>

      {/* SVG Column Chart */}
      <div style={{ padding: "2px 10px 4px" }}>
        <svg viewBox={`0 0 ${chartW} ${chartH}`} style={{ width: "100%", height: "auto", display: "block" }}>
          {/* Horizontal gridlines */}
          {[0, 0.5, 1].map((frac) => {
            const y = padT + plotH * (1 - frac);
            const labelVal = Math.round(maxTotal * frac);
            return (
              <g key={frac}>
                <line
                  x1={padL}
                  y1={y}
                  x2={chartW - padR}
                  y2={y}
                  stroke="rgba(255,255,255,0.06)"
                  strokeDasharray={frac > 0 ? "2 3" : undefined}
                />
                <text
                  x={padL - 5}
                  y={y + 3}
                  textAnchor="end"
                  fill="#6e7687"
                  fontFamily="ui-monospace, monospace"
                  fontSize="8.5"
                >
                  {fmtTokens(labelVal)}
                </text>
              </g>
            );
          })}

          {/* Stacked bars */}
          {llmSteps.map((s, idx) => {
            const x = padL + idx * slotW + (slotW - barW) / 2;
            const total = s.inTok + s.outTok;
            const totalH = Math.max(2, (total / maxTotal) * plotH);
            const inH = total > 0 ? (s.inTok / total) * totalH : 0;
            const outH = Math.max(s.outTok > 0 ? 2 : 0, totalH - inH);
            const yTop = padT + plotH - totalH;
            const isHovered = hoveredIdx === idx;

            return (
              <g
                key={s.id}
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                style={{ cursor: "pointer" }}
              >
                {/* Invisible hit zone */}
                <rect x={padL + idx * slotW} y={padT} width={slotW} height={plotH + padB} fill="transparent" />

                {/* Hover highlight column */}
                {isHovered && (
                  <rect
                    x={x - 3}
                    y={padT}
                    width={barW + 6}
                    height={plotH}
                    rx={3}
                    fill="rgba(255,255,255,0.04)"
                  />
                )}

                {/* Output tokens (top amber cap) */}
                {outH > 0 && (
                  <rect
                    x={x}
                    y={yTop}
                    width={barW}
                    height={outH}
                    rx={2}
                    fill={s.unfinished ? "#f5a623" : "#fbbf24"}
                    opacity={isHovered ? 1 : 0.92}
                  />
                )}

                {/* Input tokens (bottom glacier blue / violet if replayed) */}
                {inH > 0 && (
                  <rect
                    x={x}
                    y={yTop + outH}
                    width={barW}
                    height={Math.max(1, inH)}
                    rx={2}
                    fill={hasReplayedSteps && !s.unfinished ? "#c084fc" : "#60a5fa"}
                    opacity={isHovered ? 1 : 0.85}
                  />
                )}

                {/* X-axis label */}
                <text
                  x={x + barW / 2}
                  y={chartH - 4}
                  textAnchor="middle"
                  fill={isHovered ? "#f4f6f9" : "#7c8494"}
                  fontFamily="ui-monospace, monospace"
                  fontSize="8.5"
                  fontWeight={isHovered ? "600" : "400"}
                >
                  #{idx + 1}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      {/* Legend + Active Step Footer */}
      <div
        className="mono"
        style={{
          padding: "7px 12px",
          borderTop: "1px solid var(--wm-line)",
          background: "rgba(7, 8, 11, 0.45)",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          fontSize: 10,
          color: "var(--wm-muted)",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: 2,
                background: hasReplayedSteps ? "var(--wm-replay)" : "var(--wm-wait)",
              }}
            />
            Input ({fmtTokens(totalIn)})
          </span>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 4 }}>
            <span style={{ width: 7, height: 7, borderRadius: 2, background: "var(--wm-accent)" }} />
            Output ({fmtTokens(totalOut)})
          </span>
        </div>
        {activeStep && (
          <span style={{ color: "var(--wm-text)", whiteSpace: "nowrap" }}>
            {activeStep.label.replace("LLM Step ", "")}: {fmtTokens(activeStep.inTok)}→{fmtTokens(activeStep.outTok)}
          </span>
        )}
      </div>
    </div>
  );
}

/**
 * 3. S3 Storage Footprint Donut Chart
 * Immediately explains Zero-DB storage: Wire v6 segments + Virtual Object state + S3 Artifacts.
 */
export function S3StorageDonutChart({
  stateBytes,
  segmentBytes,
  artifactBytes,
  segmentCount,
}: {
  stateBytes: number;
  segmentBytes: number;
  artifactBytes: number;
  segmentCount: number;
}) {
  const totalBytes = Math.max(1, stateBytes + segmentBytes + artifactBytes);
  const slices = [
    { label: "Wire v6 Segments", bytes: segmentBytes, color: "#f5a623" },
    { label: "Chat Object State", bytes: stateBytes, color: "#34d399" },
    { label: "S3 Artifacts", bytes: artifactBytes, color: "#60a5fa" },
  ];

  const r = 34;
  const c = 2 * Math.PI * r;
  let offset = 0;

  return (
    <div
      style={{
        padding: 13,
        borderRadius: "var(--wm-radius-md)",
        background: "var(--wm-surface)",
        border: "1px solid var(--wm-line-strong)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
        <div>
          <div className="mono" style={{ fontSize: 10.5, fontWeight: 650, color: "var(--wm-ink)", letterSpacing: "0.04em" }}>
            S3 STORAGE FOOTPRINT
          </div>
          <div style={{ fontSize: 11, color: "var(--wm-muted)", marginTop: 1 }}>
            100% object storage · spills to immutable segments at 256 KiB
          </div>
        </div>
        <span className="mono badge badge-ok" style={{ fontSize: 10, padding: "2px 7px" }}>
          {segmentCount} segs
        </span>
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
        {/* SVG Donut */}
        <svg width="92" height="92" viewBox="0 0 92 92" style={{ flexShrink: 0 }}>
          <circle cx="46" cy="46" r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="10" />
          {slices.map((s) => {
            if (s.bytes <= 0) return null;
            const len = (s.bytes / totalBytes) * c;
            const dash = `${Math.max(2, len - 1.5)} ${c}`;
            const curOffset = offset;
            offset += len;
            return (
              <circle
                key={s.label}
                cx="46"
                cy="46"
                r={r}
                fill="none"
                stroke={s.color}
                strokeWidth="10"
                strokeDasharray={dash}
                strokeDashoffset={-curOffset}
                transform="rotate(-90 46 46)"
              />
            );
          })}
          <text
            x="46"
            y="43"
            textAnchor="middle"
            fill="#f4f6f9"
            fontFamily="ui-monospace, monospace"
            fontSize="11.5"
            fontWeight="700"
          >
            {fmtBytes(stateBytes + segmentBytes + artifactBytes)}
          </text>
          <text
            x="46"
            y="56"
            textAnchor="middle"
            fill="#34d399"
            fontFamily="ui-monospace, monospace"
            fontSize="8.5"
            fontWeight="600"
          >
            0 DBs · S3
          </text>
        </svg>

        {/* Breakdown Legend */}
        <div className="mono" style={{ flex: 1, display: "flex", flexDirection: "column", gap: 7, fontSize: 11 }}>
          {slices.map((s) => {
            const pct = stateBytes + segmentBytes + artifactBytes > 0
              ? Math.round((s.bytes / totalBytes) * 100)
              : 0;
            return (
              <div key={s.label}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 6 }}>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--wm-text)" }}>
                    <span style={{ width: 8, height: 8, borderRadius: 2, background: s.color }} />
                    {s.label}
                  </span>
                  <span style={{ color: "var(--wm-ink)", fontWeight: 600 }}>
                    {fmtBytes(s.bytes)} <span style={{ color: "var(--wm-faint)", fontWeight: 400 }}>({pct}%)</span>
                  </span>
                </div>
                <div style={{ height: 3, borderRadius: 999, background: "rgba(255,255,255,0.05)", marginTop: 3 }}>
                  <div style={{ width: `${Math.max(s.bytes > 0 ? 4 : 0, pct)}%`, height: "100%", borderRadius: 999, background: s.color }} />
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

/**
 * 4. Visual Durable Queue Slot & DLQ Gauge
 */
export function QueuePressureCard({
  queues,
}: {
  queues: Array<{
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
}) {
  return (
    <div
      style={{
        padding: 13,
        borderRadius: "var(--wm-radius-md)",
        background: "var(--wm-surface)",
        border: "1px solid var(--wm-line-strong)",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <Layers size={12} color="var(--wm-ok)" />
          <div>
            <div className="mono" style={{ fontSize: 10.5, fontWeight: 650, color: "var(--wm-ink)", letterSpacing: "0.04em" }}>
              DURABLE QUEUES &amp; DLQ
            </div>
            <div style={{ fontSize: 11, color: "var(--wm-muted)" }}>
              Concurrency slots, rate caps &amp; dead-letter isolation (<span className="mono">sys_queue</span>)
            </div>
          </div>
        </div>
      </div>

      <div style={{ display: "flex", flexDirection: "column", gap: 9 }}>
        {queues.map((q) => {
          const isDlq = q.paused || q.name.includes("dlq");
          const maxSlots = Math.min(12, Math.max(1, q.max_in_flight || 6));
          const activeSlots = Math.min(maxSlots, q.in_flight);

          return (
            <div
              key={`${q.scope ?? ""}/${q.name}`}
              className="mono"
              style={{
                padding: "9px 10px",
                borderRadius: "var(--wm-radius-sm)",
                background: "var(--wm-panel)",
                border: `1px solid ${isDlq && q.backlog > 0 ? "rgba(245,166,35,0.45)" : "var(--wm-line)"}`,
                fontSize: 11,
              }}
            >
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
                <span style={{ color: "var(--wm-ink)", fontWeight: 600 }}>
                  {q.scope ? `${q.scope}/` : ""}
                  {q.name}
                </span>
                <span
                  className={`badge ${isDlq ? (q.backlog > 0 ? "badge-accent" : "badge-wait") : "badge-ok"}`}
                  style={{ fontSize: 10, padding: "1px 6px" }}
                >
                  {isDlq
                    ? `DLQ · ${q.backlog} trapped`
                    : `${q.in_flight}/${q.max_in_flight || "∞"} in-flight · ${q.rate_per_sec || "∞"}/s`}
                </span>
              </div>

              {/* Visual Slot Bar (Active Queue) OR DLQ Fill Bar */}
              {!isDlq ? (
                <div style={{ display: "grid", gridTemplateColumns: `repeat(${maxSlots}, 1fr)`, gap: 4, marginTop: 7 }}>
                  {Array.from({ length: maxSlots }).map((_, idx) => {
                    const filled = idx < activeSlots;
                    return (
                      <div
                        key={idx}
                        style={{
                          height: 7,
                          borderRadius: 2,
                          background: filled ? "var(--wm-ok)" : "rgba(52, 211, 153, 0.14)",
                          border: `1px solid ${filled ? "rgba(52,211,153,0.9)" : "rgba(52,211,153,0.22)"}`,
                          boxShadow: filled ? "0 0 8px rgba(52,211,153,0.45)" : "none",
                        }}
                      />
                    );
                  })}
                </div>
              ) : (
                <div style={{ marginTop: 7 }}>
                  <div style={{ height: 7, borderRadius: 999, background: "rgba(255,255,255,0.05)", overflow: "hidden" }}>
                    <div
                      style={{
                        width: `${Math.min(100, q.backlog > 0 ? Math.max(14, q.backlog * 18) : 0)}%`,
                        height: "100%",
                        borderRadius: 999,
                        background: "linear-gradient(90deg, #f5a623, #f45b5b)",
                      }}
                    />
                  </div>
                </div>
              )}

              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 10, color: "var(--wm-muted)", marginTop: 5 }}>
                <span>
                  {isDlq
                    ? q.backlog > 0
                      ? "Failed fetches isolated without crashing agent"
                      : "No dead-lettered messages"
                    : `Backlog: ${q.backlog} queued`}
                </span>
                <span style={{ whiteSpace: "nowrap", flexShrink: 0 }}>
                  {fmtBytes(Number(q.backlog_bytes || 0))}
                </span>
              </div>
            </div>
          );
        })}
        {queues.length === 0 && (
          <div className="mono" style={{ fontSize: 11, color: "var(--wm-faint)" }}>
            No queues configured yet.
          </div>
        )}
      </div>
    </div>
  );
}
