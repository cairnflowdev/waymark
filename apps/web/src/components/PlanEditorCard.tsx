"use client";

import { useEffect, useState } from "react";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileText,
  Globe,
  Loader2,
  PauseCircle,
  Plus,
  Presentation,
  Rocket,
  SlidersHorizontal,
  Table2,
  Trash2,
  XCircle,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

interface PlanEditorCardProps {
  chatId: string;
  toolCallId: string;
  state: string;
  collapseWhenDone?: boolean;
  input: {
    question?: string;
    subQueries?: string[];
    targetUrls?: string[];
    deliverables?: Array<"brief" | "matrix" | "slides">;
  };
  output?: {
    status?: string;
    mode?: string;
    approved?: boolean;
    question?: string;
    subQueries?: string[];
    targetUrls?: string[];
    deliverables?: Array<"brief" | "matrix" | "slides">;
    steeringNote?: string;
  };
}

const DELIVERABLE_OPTIONS: Array<{
  id: "brief" | "matrix" | "slides";
  label: string;
  icon: typeof FileText;
}> = [
  { id: "brief", label: "Brief", icon: FileText },
  { id: "matrix", label: "Matrix", icon: Table2 },
  { id: "slides", label: "Slides", icon: Presentation },
];

export function PlanEditorCard({
  chatId,
  toolCallId,
  state,
  collapseWhenDone = false,
  input,
  output,
}: PlanEditorCardProps) {
  const isWaiting = state === "input-available" && !output;
  const isDone = state === "output-available" || Boolean(output);

  const [expandedDone, setExpandedDone] = useState(!collapseWhenDone);
  const [showAdvanced, setShowAdvanced] = useState(
    Array.isArray(input.targetUrls) && input.targetUrls.length > 0,
  );

  useEffect(() => {
    if (collapseWhenDone) setExpandedDone(false);
  }, [collapseWhenDone]);

  const [subQueries, setSubQueries] = useState<string[]>(
    Array.isArray(input.subQueries) && input.subQueries.length > 0
      ? input.subQueries
      : [input.question ?? "Investigate primary technical architecture and benchmarks"],
  );
  const [newQuery, setNewQuery] = useState("");
  const [targetUrls, setTargetUrls] = useState<string[]>(
    Array.isArray(input.targetUrls) ? input.targetUrls : [],
  );
  const [newUrl, setNewUrl] = useState("");
  const [deliverables, setDeliverables] = useState<Array<"brief" | "matrix" | "slides">>(
    Array.isArray(input.deliverables) && input.deliverables.length > 0
      ? input.deliverables
      : ["brief", "matrix", "slides"],
  );
  const [steeringNote, setSteeringNote] = useState("");
  const [submitting, setSubmitting] = useState<"launch" | "cancel" | null>(null);
  const [error, setError] = useState<string | null>(null);

  const toggleDeliverable = (id: "brief" | "matrix" | "slides") => {
    setDeliverables((prev) => {
      if (prev.includes(id)) {
        if (prev.length === 1) return prev;
        return prev.filter((d) => d !== id);
      }
      return [...prev, id];
    });
  };

  const addQuery = () => {
    const q = newQuery.trim();
    if (!q || subQueries.length >= 6) return;
    setSubQueries((prev) => [...prev, q]);
    setNewQuery("");
  };

  const addUrl = () => {
    const raw = newUrl.trim();
    if (!raw || targetUrls.length >= 6) return;
    const normalized = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
    if (!/^https:\/\//i.test(normalized)) {
      setError("Target URLs must use HTTPS.");
      return;
    }
    setError(null);
    if (!targetUrls.includes(normalized)) setTargetUrls((prev) => [...prev, normalized]);
    setNewUrl("");
  };

  const submitDecision = async (approved: boolean) => {
    if (submitting) return;
    setSubmitting(approved ? "launch" : "cancel");
    setError(null);
    try {
      const res = await fetch("/api/plan/confirm", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chatId,
          toolCallId,
          approved,
          question: input.question,
          subQueries,
          targetUrls,
          deliverables,
          steeringNote,
        }),
      });
      if (!res.ok) {
        setError((await res.text()) || `Plan confirmation failed (HTTP ${res.status})`);
        setSubmitting(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to confirm research plan");
      setSubmitting(null);
    }
  };

  if (isDone && output) {
    const confirmedQueries = output.subQueries ?? subQueries;
    const confirmedDeliverables = output.deliverables ?? deliverables;
    const cancelled = output.approved === false || output.status === "cancelled";

    return (
      <Card className="overflow-hidden">
        <button
          type="button"
          onClick={() => setExpandedDone((v) => !v)}
          className="flex w-full cursor-pointer items-center justify-between gap-2.5 px-3 py-2 text-left text-[12.5px] text-foreground/90 transition-colors hover:bg-white/[0.03]"
        >
          <span className="inline-flex items-center gap-1.5 font-medium">
            {expandedDone ? (
              <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" />
            ) : (
              <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
            )}
            {cancelled ? (
              <XCircle className="h-3.5 w-3.5 text-red-400" />
            ) : (
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            )}
            <span>
              {cancelled ? "Research plan cancelled" : `Plan confirmed · ${confirmedQueries.length} queries`}
            </span>
          </span>
          <span className="mono text-[11px] text-muted-foreground">
            {confirmedDeliverables.join(" · ")}
          </span>
        </button>

        {expandedDone && (
          <div className="flex flex-col gap-1 border-t border-white/[0.07] px-3 py-2.5 pl-8">
            {confirmedQueries.map((q, idx) => (
              <div key={idx} className="text-[12.5px] text-foreground/85">
                <span className="mono mr-2 text-[11px] text-muted-foreground">0{idx + 1}</span>
                {q}
              </div>
            ))}
            {output.steeringNote && (
              <div className="mt-1 text-xs text-primary">Steering: {output.steeringNote}</div>
            )}
          </div>
        )}
      </Card>
    );
  }

  if (!isWaiting) {
    return (
      <Card className="flex items-center gap-2 px-3 py-2 text-[12.5px] text-muted-foreground">
        <Loader2 className="h-3.5 w-3.5 text-primary spin-slow" />
        Drafting research plan…
      </Card>
    );
  }

  return (
    <Card className="my-2.5 border-blue-400/35 p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-foreground">
          <SlidersHorizontal className="h-3.5 w-3.5 text-blue-400" />
          Review Research Plan
        </span>
        <Badge variant="info" className="mono">
          <PauseCircle className="h-3 w-3" />
          Paused · 0 B RAM
        </Badge>
      </div>

      <p className="mb-3 text-[13.5px] leading-snug text-foreground/85">
        {input.question || "Customize sub-queries and deliverables before launching specialists."}
      </p>

      <div className="mb-3 flex flex-col gap-1.5">
        {subQueries.map((q, idx) => (
          <div key={idx} className="flex items-center gap-1.5">
            <span className="mono w-4.5 text-[11px] text-muted-foreground">0{idx + 1}</span>
            <Input
              value={q}
              onChange={(e) => {
                const val = e.target.value;
                setSubQueries((prev) => prev.map((item, i) => (i === idx ? val : item)));
              }}
            />
            {subQueries.length > 1 && (
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => setSubQueries((prev) => prev.filter((_, i) => i !== idx))}
                aria-label="Remove sub-query"
              >
                <Trash2 className="h-3 w-3" />
              </Button>
            )}
          </div>
        ))}
        {subQueries.length < 6 && (
          <div className="flex gap-1.5 pl-6">
            <Input
              value={newQuery}
              onChange={(e) => setNewQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addQuery();
                }
              }}
              placeholder="Add another angle or question…"
              className="border-dashed bg-transparent"
            />
            <Button type="button" variant="outline" onClick={addQuery}>
              <Plus className="h-3 w-3" /> Add
            </Button>
          </div>
        )}
      </div>

      <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.07] pt-2.5">
        <div className="flex items-center gap-1.5">
          <span className="mr-1 text-xs text-muted-foreground">Outputs:</span>
          {DELIVERABLE_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = deliverables.includes(opt.id);
            return (
              <Button
                key={opt.id}
                type="button"
                variant="ghost"
                size="sm"
                data-active={active}
                className={active ? "border-amber-400/45 text-primary hover:text-primary" : ""}
                onClick={() => toggleDeliverable(opt.id)}
              >
                <Icon className="h-3 w-3" />
                {opt.label}
              </Button>
            );
          })}
        </div>

        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => setShowAdvanced((v) => !v)}
        >
          <Globe className="h-3 w-3" />
          {showAdvanced ? "Hide URLs & steering" : `URLs (${targetUrls.length}) & steering`}
        </Button>
      </div>

      {showAdvanced && (
        <div className="mb-3 flex flex-col gap-2 rounded-lg border border-white/[0.07] bg-background p-2.5">
          {targetUrls.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {targetUrls.map((u) => (
                <Badge key={u} className="mono">
                  {u.replace(/^https:\/\//, "").slice(0, 38)}
                  <button
                    type="button"
                    onClick={() => setTargetUrls((prev) => prev.filter((item) => item !== u))}
                    className="ml-0.5 cursor-pointer hover:text-white"
                  >
                    <XCircle className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
            </div>
          )}
          <div className="flex gap-1.5">
            <Input
              value={newUrl}
              onChange={(e) => setNewUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addUrl();
                }
              }}
              placeholder="Add HTTPS doc or GitHub URL…"
              className="mono h-7 text-[11.5px]"
            />
            <Button type="button" variant="outline" size="sm" onClick={addUrl}>
              <Plus className="h-3 w-3" /> URL
            </Button>
          </div>
          <Input
            value={steeringNote}
            onChange={(e) => setSteeringNote(e.target.value)}
            placeholder="Optional steering note (e.g. focus on p99 latency & cost tradeoffs)…"
            className="h-7 text-xs"
          />
        </div>
      )}

      {error && <p className="mb-2.5 text-xs text-red-400">{error}</p>}

      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="ghost"
          disabled={submitting !== null}
          onClick={() => void submitDecision(false)}
        >
          Cancel
        </Button>
        <Button
          type="button"
          disabled={submitting !== null}
          onClick={() => void submitDecision(true)}
        >
          {submitting === "launch" ? (
            <Loader2 className="h-3.5 w-3.5 spin-slow" />
          ) : (
            <Rocket className="h-3.5 w-3.5" />
          )}
          Launch Mission
        </Button>
      </div>
    </Card>
  );
}
