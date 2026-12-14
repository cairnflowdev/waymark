"use client";

import { useEffect, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Globe,
  Loader2,
  Network,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

export interface SpecialistReportView {
  role: "architect" | "benchmarks" | "ecosystem" | "critic";
  title: string;
  focusQuery: string;
  headline: string;
  findings: string[];
  metrics?: Array<{ label: string; value: string; sourceUrl?: string }>;
  risks?: string[];
  sources?: Array<{ ok: boolean; url: string; title?: string }>;
  invocationId?: string;
  durationMs?: number;
}

interface SpecialistSwarmCardProps {
  state: string;
  collapseWhenDone?: boolean;
  onInspectUrl?: (url: string, title?: string) => void;
  input: {
    question?: string;
    assignments?: Array<{
      role: "architect" | "benchmarks" | "ecosystem" | "critic";
      focusQuery: string;
      targetUrls?: string[];
    }>;
  };
  output?: {
    parallelCount?: number;
    capturedSources?: number;
    reports?: SpecialistReportView[];
  };
}

const ROLE_META: Record<
  "architect" | "benchmarks" | "ecosystem" | "critic",
  { label: string; icon: typeof Cpu }
> = {
  architect: { label: "Systems Architect", icon: Cpu },
  benchmarks: { label: "Benchmarks & Cost", icon: BarChart3 },
  ecosystem: { label: "Ecosystem Scout", icon: Globe },
  critic: { label: "Risk Critic", icon: AlertTriangle },
};

export function SpecialistSwarmCard({
  state,
  collapseWhenDone = false,
  onInspectUrl,
  input,
  output,
}: SpecialistSwarmCardProps) {
  const reports = output?.reports ?? [];
  const assignments = input.assignments ?? [];
  const isDone = state === "output-available" && reports.length > 0;

  const [groupOpen, setGroupOpen] = useState(!collapseWhenDone);
  const [expandedRole, setExpandedRole] = useState<string | null>(null);

  useEffect(() => {
    if (collapseWhenDone && isDone) setGroupOpen(false);
  }, [collapseWhenDone, isDone]);

  return (
    <Card className="my-2 overflow-hidden">
      <button
        type="button"
        onClick={() => setGroupOpen((v) => !v)}
        className="flex w-full cursor-pointer items-center justify-between gap-2.5 px-3 py-2 text-left text-[12.5px] text-foreground/90 transition-colors hover:bg-white/[0.03]"
      >
        <span className="inline-flex items-center gap-1.5 font-medium">
          {groupOpen ? (
            <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
          )}
          {isDone ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
          ) : (
            <Loader2 className="h-3.5 w-3.5 text-primary spin-slow" />
          )}
          <span>
            {isDone
              ? `${reports.length} Specialist Sub-Agents completed`
              : `Running ${assignments.length} Specialist Sub-Agents in parallel…`}
          </span>
        </span>
        <span className="mono text-[11px] text-muted-foreground">
          {isDone ? `${output?.capturedSources ?? 0} S3 sources` : "parallel"}
        </span>
      </button>

      {groupOpen && (
        <div className="grid grid-cols-1 items-start gap-2 border-t border-white/[0.07] bg-background p-2.5 sm:grid-cols-2">
          {isDone
            ? reports.map((rep) => {
                const meta = ROLE_META[rep.role] ?? ROLE_META.architect;
                const Icon = meta.icon;
                const open = expandedRole === rep.role;
                const okSources = (rep.sources ?? []).filter((s) => s.ok);
                return (
                  <Card
                    key={`${rep.role}-${rep.invocationId ?? rep.title}`}
                    className={`flex flex-col gap-1.5 p-2.5 ${open ? "border-white/20" : ""}`}
                  >
                    <button
                      type="button"
                      onClick={() => setExpandedRole(open ? null : rep.role)}
                      className="flex w-full cursor-pointer flex-col gap-1 text-left"
                    >
                      <div className="flex items-center justify-between gap-1.5 text-xs font-medium text-foreground">
                        <span className="inline-flex items-center gap-1.5">
                          <Icon className="h-3 w-3 text-muted-foreground" />
                          {meta.label}
                        </span>
                        <span className="mono inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                          {rep.durationMs ? `${(rep.durationMs / 1000).toFixed(1)}s` : "done"}
                          {open ? (
                            <ChevronDown className="h-3 w-3" />
                          ) : (
                            <ChevronRight className="h-3 w-3" />
                          )}
                        </span>
                      </div>

                      <div className="text-[12.5px] leading-snug text-foreground/85">
                        {rep.headline}
                      </div>
                      <div className="mono text-[10.5px] text-muted-foreground">
                        {rep.findings.length} findings · {okSources.length} sources
                        {rep.risks?.length ? ` · ${rep.risks.length} risks` : ""}
                      </div>
                    </button>

                    {open && (
                      <div className="mt-1 flex flex-col gap-1.5 border-t border-white/[0.07] pt-2 text-xs text-foreground/85">
                        {rep.findings.map((f, i) => (
                          <div key={i} className="leading-relaxed">
                            • {f}
                          </div>
                        ))}
                        {rep.metrics && rep.metrics.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {rep.metrics.map((m, i) => (
                              <Badge key={i} className="mono text-[10.5px]">
                                {m.label}: {m.value}
                              </Badge>
                            ))}
                          </div>
                        )}
                        {rep.risks && rep.risks.length > 0 && (
                          <div className="text-[11.5px] text-amber-300">
                            {rep.risks.map((r, i) => (
                              <div key={i}>⚠ {r}</div>
                            ))}
                          </div>
                        )}
                        {okSources.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {okSources.map((s) => (
                              <Button
                                key={s.url}
                                type="button"
                                variant="outline"
                                size="xs"
                                className="mono h-5.5 px-1.5 text-[10.5px]"
                                onClick={() => onInspectUrl?.(s.url, s.title)}
                              >
                                {s.title
                                  ? s.title.slice(0, 26)
                                  : s.url.replace(/^https?:\/\//, "").slice(0, 26)}
                              </Button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </Card>
                );
              })
            : assignments.map((a, idx) => {
                const meta = ROLE_META[a.role] ?? ROLE_META.architect;
                const Icon = meta.icon;
                return (
                  <Card key={`${a.role}-${idx}`} className="flex flex-col gap-1 p-2.5">
                    <div className="flex items-center justify-between text-xs font-medium text-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        <Icon className="h-3 w-3 text-primary" />
                        {meta.label}
                      </span>
                      <Network className="h-3 w-3 text-primary pulse-dot" />
                    </div>
                    <div className="text-xs leading-relaxed text-muted-foreground">
                      {a.focusQuery}
                    </div>
                  </Card>
                );
              })}
        </div>
      )}
    </Card>
  );
}
