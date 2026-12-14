"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  Clock,
  RefreshCw,
  Server,
  Terminal,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SqlExplorer } from "./SqlExplorer";
import { QueuePressureCard } from "./XRayCharts";

interface OpsData {
  generatedAtMs: number;
  cached?: boolean;
  nodes: Array<{ id: string; healthy: boolean; latencyMs: number | null }>;
  ranges: Array<{ range: number; leader: string; term: number }>;
  counts: Array<{ service: string; handler: string; class: string; total: number }>;
  deployments: Array<{
    id: string;
    endpoint: string;
    protocol_mode: string;
    current_for: string;
    pinned: number;
  }>;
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
  schedules: Array<{
    name: string;
    service: string;
    handler: string;
    paused: boolean;
    next_at: string | null;
    fired: number;
    missed: number;
    skipped: number;
  }>;
  handlerStats: Array<{
    service: string;
    handler: string;
    turns: number;
    completed: number;
    failed: number;
    p50_ms: number;
    p99_ms: number;
    max_ms: number;
  }>;
  metering: Array<{
    hour: string;
    invocations: number;
    steps: number;
    run_ms: number;
    input_tokens: number;
    output_tokens: number;
    units: number;
  }>;
  artifactBytes: Array<{ tenant: string; bytes: number }>;
  dlq: Array<{ url: string; error: string; statusCode?: number; recordedAtIso: string }>;
}

function fmtBytes(n: number): string {
  if (!Number.isFinite(n) || n <= 0) return "0 B";
  if (n < 1024) return `${Math.round(n)} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function fmtMs(ms: number): string {
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.round(ms)}ms`;
}

export function OpsClient() {
  const [data, setData] = useState<OpsData | null>(null);

  const loadOps = useCallback(async () => {
    try {
      const res = await fetch("/api/ops", { cache: "no-store" });
      if (res.ok) setData((await res.json()) as OpsData);
    } catch {
      // ignore transient error
    }
  }, []);

  useEffect(() => {
    void loadOps();
    const t = setInterval(() => void loadOps(), 4000);
    return () => clearInterval(t);
  }, [loadOps]);

  const activeRuns = (data?.counts ?? [])
    .filter((c) => c.class === "active")
    .reduce((s, c) => s + Number(c.total || 0), 0);
  const completedRuns = (data?.counts ?? [])
    .filter((c) => c.class === "completed")
    .reduce((s, c) => s + Number(c.total || 0), 0);
  const latestMeter = data?.metering?.[0];
  const totalArtifactBytes = (data?.artifactBytes ?? []).reduce((s, r) => s + Number(r.bytes || 0), 0);
  const healthyNodes = (data?.nodes ?? []).filter((n) => n.healthy).length;
  const maxP99 = Math.max(
    100,
    ...(data?.handlerStats ?? []).map((r) => Number(r.p99_ms || r.p50_ms || 0)),
  );

  return (
    <div className="flex min-h-screen flex-col bg-background">
      <header className="sticky top-0 z-20 flex h-11.5 items-center justify-between border-b border-white/[0.07] bg-[#08090b] px-5">
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost" size="sm" className="px-1.5">
            <Link href="/">
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="font-bold text-primary">△</span>
              <span className="font-semibold text-foreground">Waymark</span>
            </Link>
          </Button>
          <span className="text-white/20">/</span>
          <span className="text-[13px] font-medium text-foreground/85">System Observatory</span>
        </div>

        <div className="flex items-center gap-2.5">
          <span className="mono inline-flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
            <span
              className={`h-1.5 w-1.5 rounded-full ${
                healthyNodes >= 2 ? "bg-emerald-400" : "bg-amber-400"
              }`}
            />
            {healthyNodes}/2 nodes · {data?.ranges?.length ?? 0} ranges
          </span>
          <Button variant="outline" size="sm" onClick={() => void loadOps()}>
            <RefreshCw className="h-3 w-3" /> Refresh
          </Button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-[1160px] flex-col gap-6 px-6 pb-16 pt-7">
        {/* Title + Inline KPI Bar */}
        <div className="flex flex-col gap-3.5">
          <div>
            <h1 className="text-[22px] font-semibold tracking-tight text-foreground">
              Cluster Telemetry
            </h1>
            <p className="text-[13.5px] text-muted-foreground">
              100% live Cairnflow SQL (<span className="mono">sys_*</span>) — zero external
              databases or metrics agents.
            </p>
          </div>

          <Card className="grid grid-cols-1 divide-y divide-white/[0.07] overflow-hidden sm:grid-cols-2 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
            {[
              {
                label: "Runs (Active / Done)",
                value: `${activeRuns} / ${completedRuns}`,
                sub: "sys_invocation_counts",
              },
              {
                label: "Hourly Steps",
                value: `${latestMeter?.steps ?? 0}`,
                sub: `${latestMeter?.units ?? 0} units · ${latestMeter?.invocations ?? 0} invs`,
              },
              {
                label: "S3 Artifacts",
                value: fmtBytes(totalArtifactBytes),
                sub: `${data?.dlq?.length ?? 0} DLQ failures`,
              },
              {
                label: "Deployments & Radars",
                value: `${data?.deployments?.length ?? 0} · ${data?.schedules?.length ?? 0}`,
                sub: "BIDI_STREAM + fetchHandler",
              },
            ].map((kpi) => (
              <div key={kpi.label} className="p-4">
                <div className="mb-1 text-xs text-muted-foreground">{kpi.label}</div>
                <div className="mono text-[21px] font-semibold text-foreground">{kpi.value}</div>
                <div className="mono mt-0.5 text-[11px] text-muted-foreground/75">{kpi.sub}</div>
              </div>
            ))}
          </Card>
        </div>

        {/* Range Lease Ownership + Durable Queues & DLQ */}
        <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-2">
          <Card className="flex flex-col gap-3 p-4">
            <div>
              <div className="text-[13.5px] font-semibold text-foreground">
                Range Lease Ownership
              </div>
              <div className="text-xs text-muted-foreground">
                Live range leases across stateless nodes
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {(data?.ranges ?? []).map((r) => {
                const isA = r.leader === "node-a";
                const isB = r.leader === "node-b";
                return (
                  <div
                    key={r.range}
                    className="mono rounded-md border border-white/10 bg-background p-2.5"
                  >
                    <div className="text-[10.5px] text-muted-foreground">range {r.range}</div>
                    <div
                      className={`mt-0.5 text-[12.5px] font-semibold ${
                        isA
                          ? "text-emerald-400"
                          : isB
                            ? "text-blue-400"
                            : "text-muted-foreground"
                      }`}
                    >
                      {r.leader ?? "electing"}
                    </div>
                    <div className="mt-0.5 text-[10px] text-muted-foreground/75">
                      term {r.term ?? "—"}
                    </div>
                  </div>
                );
              })}
            </div>
          </Card>

          <div className="flex flex-col gap-2.5">
            <QueuePressureCard queues={data?.queues ?? []} />

            {(data?.dlq?.length ?? 0) > 0 && (
              <details className="overflow-hidden rounded-lg border border-amber-400/30 bg-card">
                <summary className="flex cursor-pointer select-none items-center gap-1.5 px-3 py-2 text-xs text-amber-400">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  Inspect {data!.dlq.length} trapped DLQ URL(s)
                </summary>
                <div className="divide-y divide-white/[0.06] border-t border-white/[0.08]">
                  {data!.dlq.slice(0, 8).map((item, i) => (
                    <div key={`${item.url}-${i}`} className="mono px-3 py-2 text-[11px]">
                      <div className="text-foreground">{item.url}</div>
                      <div className="mt-0.5 text-muted-foreground">
                        {item.statusCode ? `HTTP ${item.statusCode} · ` : ""}
                        {item.error}
                      </div>
                    </div>
                  ))}
                </div>
              </details>
            )}
          </div>
        </div>

        {/* Unified Handler Latency Table */}
        <section>
          <div className="mb-2 flex items-center gap-1.5 text-[13.5px] font-semibold text-foreground">
            <Activity className="h-3.5 w-3.5 text-muted-foreground" />
            Handler Latency (p50 vs p99)
          </div>
          <Card className="overflow-hidden">
            <Table className="mono">
              <TableHeader>
                <TableRow>
                  <TableHead>HANDLER</TableHead>
                  <TableHead className="text-right">TURNS</TableHead>
                  <TableHead className="w-[36%]">DISTRIBUTION</TableHead>
                  <TableHead className="text-right">p50 / p99</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(data?.handlerStats ?? []).map((h) => {
                  const p50 = Number(h.p50_ms || 0);
                  const p99 = Number(h.p99_ms || p50);
                  const p50Pct = Math.max(3, Math.round((p50 / maxP99) * 100));
                  const p99Pct = Math.max(p50Pct, Math.round((p99 / maxP99) * 100));
                  return (
                    <TableRow key={`${h.service}.${h.handler}`}>
                      <TableCell>
                        <span className="text-muted-foreground">{h.service}.</span>
                        <span className="text-foreground">{h.handler}</span>
                      </TableCell>
                      <TableCell className="text-right">{h.turns}</TableCell>
                      <TableCell className="align-middle">
                        <div className="relative h-1.5 overflow-hidden rounded-full bg-white/[0.06]">
                          <div
                            className="absolute inset-y-0 left-0 rounded-full bg-amber-400/50"
                            style={{ width: `${p99Pct}%` }}
                          />
                          <div
                            className="absolute inset-y-0 left-0 rounded-full bg-emerald-400"
                            style={{ width: `${p50Pct}%` }}
                          />
                        </div>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        <span className="text-emerald-400">{fmtMs(p50)}</span>
                        <span className="text-muted-foreground"> / </span>
                        <span className="text-amber-400">{fmtMs(p99)}</span>
                      </TableCell>
                    </TableRow>
                  );
                })}
                {(data?.handlerStats?.length ?? 0) === 0 && (
                  <TableRow>
                    <TableCell colSpan={4} className="text-muted-foreground">
                      Run a research mission to populate handler latency metrics.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </Card>
        </section>

        {/* Deployments & Schedules */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <section>
            <div className="mb-2 flex items-center gap-1.5 text-[13.5px] font-semibold text-foreground">
              <Server className="h-3.5 w-3.5 text-muted-foreground" />
              Deployments
            </div>
            <Card className="overflow-hidden">
              <Table className="mono text-[11.5px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>ENDPOINT</TableHead>
                    <TableHead>MODE</TableHead>
                    <TableHead className="text-right">PINNED</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(data?.deployments ?? []).map((d) => (
                    <TableRow key={d.id}>
                      <TableCell>
                        <div className="text-foreground/90">{d.endpoint}</div>
                        <div className="mt-0.5 text-[10px] text-muted-foreground">{d.id}</div>
                      </TableCell>
                      <TableCell>
                        <Badge>{d.protocol_mode}</Badge>
                      </TableCell>
                      <TableCell className="text-right text-muted-foreground">{d.pinned}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </Card>
          </section>

          <section>
            <div className="mb-2 flex items-center gap-1.5 text-[13.5px] font-semibold text-foreground">
              <Clock className="h-3.5 w-3.5 text-muted-foreground" />
              Living Radar Schedules
            </div>
            <Card className="overflow-hidden">
              <Table className="mono text-[11.5px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>SCHEDULE</TableHead>
                    <TableHead className="text-right">FIRED</TableHead>
                    <TableHead>NEXT FIRE</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(data?.schedules ?? []).map((s) => (
                    <TableRow key={s.name}>
                      <TableCell className="text-foreground">{s.name}</TableCell>
                      <TableCell className="text-right text-emerald-400">{s.fired}</TableCell>
                      <TableCell className="text-muted-foreground">
                        {s.next_at ? new Date(s.next_at).toLocaleString() : "paused"}
                      </TableCell>
                    </TableRow>
                  ))}
                  {(data?.schedules?.length ?? 0) === 0 && (
                    <TableRow>
                      <TableCell colSpan={3} className="text-muted-foreground">
                        No active Living Radar schedules yet.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </Card>
          </section>
        </div>

        {/* Shared Interactive SQL Explorer */}
        <section>
          <div className="mb-2 flex items-center gap-1.5 text-[13.5px] font-semibold text-foreground">
            <Terminal className="h-3.5 w-3.5 text-muted-foreground" />
            Live SQL Explorer
          </div>
          <SqlExplorer />
        </section>
      </main>
    </div>
  );
}
