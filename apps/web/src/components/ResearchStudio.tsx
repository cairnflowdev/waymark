"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useChat } from "@ai-sdk/react";
import type { UIMessage } from "ai";
import { cairnChatTransport, STALE_HISTORY_CODE } from "@cairnflow/sdk/client";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowLeft,
  ArrowUp,
  Brain,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  Image as ImageIcon,
  Layers,
  LayoutGrid,
  ListChecks,
  Loader2,
  PanelRightClose,
  PanelRightOpen,
  Paperclip,
  Presentation,
  Radio,
  Search,
  Send,
  ShieldCheck,
  Sliders,
  SlidersHorizontal,
  Sparkles,
  Square,
  Table2,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import {
  hostFromUrl,
  normalizeUrlKey,
  type CitationEntry,
  type ComparisonMatrixData,
  type ExtractedSource,
  type SlideDeckData,
} from "@/lib/deliverables";
import type { PublicLlmSettings } from "@/lib/llm-settings";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { CitationProofDrawer } from "./CitationProofDrawer";
import { DeliverablesCanvas, type CanvasTab } from "./DeliverablesCanvas";
import { LlmSettingsModal } from "./LlmSettingsModal";
import { MemoryDrawer } from "./MemoryDrawer";
import { PlanEditorCard } from "./PlanEditorCard";
import { PublishModal } from "./PublishModal";
import { RadarModal } from "./RadarModal";
import { SpecialistSwarmCard } from "./SpecialistSwarmCard";
import { XRayDrawer, type XRaySessionData } from "./XRayDrawer";

interface UploadedSourceView {
  id: string;
  filename: string;
  mimeType: string;
  wordCount: number;
  byteSize: number;
  excerpt: string;
  uploadedAtIso: string;
  invocationId: string;
  artifact: { sha256: string; size: number; contentType: string };
}

interface ApprovalToolPart {
  toolName: string;
  toolCallId: string;
  approvalId: string;
  input: Record<string, unknown>;
}

/** Mission Checkpoint Card for durable Human Approval (0 B RAM while waiting) */
function ApprovalCard({
  chatId,
  part,
  onResolve,
}: {
  chatId: string;
  part: ApprovalToolPart;
  onResolve: (approvalId: string, approved: boolean, reason?: string) => Promise<void>;
}) {
  const [elapsedSec, setElapsedSec] = useState(0);
  const [submitting, setSubmitting] = useState<"approve" | "reject" | null>(null);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const [copiedCurl, setCopiedCurl] = useState(false);

  useEffect(() => {
    const start = Date.now();
    const timer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - start) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const mins = String(Math.floor(elapsedSec / 60)).padStart(2, "0");
  const secs = String(elapsedSec % 60).padStart(2, "0");
  const urls = Array.isArray(part.input?.urls) ? (part.input.urls as string[]) : [];
  const reason =
    typeof part.input?.reason === "string"
      ? part.input.reason
      : "Expand deep crawl across secondary benchmark sources";

  const copyCurl = async () => {
    try {
      const res = await fetch(
        `/api/approve?chatId=${encodeURIComponent(chatId)}&approvalId=${encodeURIComponent(part.approvalId)}`,
      );
      if (!res.ok) return;
      const data = (await res.json()) as { curlCommand: string };
      await navigator.clipboard.writeText(data.curlCommand);
      setCopiedCurl(true);
      setTimeout(() => setCopiedCurl(false), 2500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDecision = async (approved: boolean, note: string) => {
    setSubmitting(approved ? "approve" : "reject");
    setResolveError(null);
    try {
      await onResolve(part.approvalId, approved, note);
    } catch (err) {
      setResolveError(
        err instanceof Error ? err.message : "Approval could not be submitted (may already be resolved).",
      );
      setSubmitting(null);
    }
  };

  return (
    <div
      style={{
        margin: "16px 0",
        padding: 18,
        borderRadius: "var(--wm-radius-md)",
        border: "1px solid rgba(96, 165, 250, 0.45)",
        borderLeft: "3px solid var(--wm-wait)",
        background: "linear-gradient(135deg, rgba(96, 165, 250, 0.09), rgba(14, 16, 22, 0.96))",
        boxShadow: "0 10px 30px rgba(0, 0, 0, 0.35)",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          marginBottom: 10,
          flexWrap: "wrap",
        }}
      >
        <span
          className="mono"
          style={{
            fontSize: 11.5,
            fontWeight: 650,
            color: "var(--wm-wait)",
            display: "inline-flex",
            alignItems: "center",
            gap: 7,
          }}
        >
          <span
            className="pulse-dot"
            style={{ width: 7, height: 7, borderRadius: "50%", background: "var(--wm-wait)" }}
          />
          <ShieldCheck size={14} />
          CHECKPOINT · HUMAN APPROVAL ({part.toolName})
        </span>
        <span className="badge badge-wait mono">
          <Clock size={11} />
          Suspended in S3 · 0 B RAM · {mins}:{secs}
        </span>
      </div>

      <p style={{ margin: "4px 0 12px", fontSize: 14, color: "var(--wm-ink)", lineHeight: 1.55 }}>
        {reason}
      </p>

      {urls.length > 0 && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 5,
            marginBottom: 14,
            padding: "9px 11px",
            borderRadius: 7,
            background: "rgba(7, 8, 11, 0.65)",
            border: "1px solid var(--wm-line)",
          }}
        >
          {urls.map((u) => (
            <div key={u} className="mono" style={{ fontSize: 11.5, color: "var(--wm-text)" }}>
              <span style={{ color: "var(--wm-wait)" }}>→</span> {u}
            </div>
          ))}
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <button
          type="button"
          disabled={submitting !== null}
          onClick={() => handleDecision(true, "Approved from Waymark Studio")}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "8px 15px",
            borderRadius: "var(--wm-radius-sm)",
            border: "none",
            background: "var(--wm-accent)",
            color: "var(--wm-accent-ink)",
            fontWeight: 650,
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          <CheckCircle2 size={14} />
          {submitting === "approve" ? "Resuming Agent…" : "Approve & Continue"}
        </button>

        <button
          type="button"
          disabled={submitting !== null}
          onClick={() => handleDecision(false, "Skipped deep crawl — synthesize with current sources")}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "8px 13px",
            borderRadius: "var(--wm-radius-sm)",
            border: "1px solid var(--wm-line-strong)",
            background: "var(--wm-surface)",
            color: "var(--wm-ink)",
            fontWeight: 500,
            fontSize: 13,
            cursor: "pointer",
          }}
        >
          <XCircle size={14} />
          {submitting === "reject" ? "Skipping…" : "Skip & Write Brief"}
        </button>

        <button
          type="button"
          onClick={copyCurl}
          className="mono"
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            padding: "8px 12px",
            borderRadius: "var(--wm-radius-sm)",
            border: "1px solid var(--wm-line-strong)",
            background: "var(--wm-panel)",
            color: copiedCurl ? "var(--wm-ok)" : "var(--wm-text)",
            fontSize: 11.5,
            cursor: "pointer",
          }}
        >
          {copiedCurl ? <Check size={12} /> : <Copy size={12} />}
          {copiedCurl ? "Copied cURL!" : "Copy approve cURL"}
        </button>
      </div>

      {resolveError && (
        <div
          className="mono"
          style={{
            marginTop: 10,
            padding: "7px 9px",
            borderRadius: 6,
            background: "var(--wm-fail-soft)",
            color: "var(--wm-fail)",
            fontSize: 11.5,
          }}
        >
          {resolveError}
        </div>
      )}
    </div>
  );
}

/**
 * Compact, anti-clutter Agent Execution Trace:
 * Groups reasoning + planResearch + searchWeb + extractSources + completed runDeepCrawl into
 * one clean expandable activity module so the editorial brief stands out clearly.
 */
const REMARK_PLUGINS = [remarkGfm];

const MemoizedProse = memo(function MemoizedProse({
  content,
  citationByNormUrl,
  citationsCount,
  onSelectCitation,
}: {
  content: string;
  citationByNormUrl: Map<string, CitationEntry>;
  citationsCount: number;
  onSelectCitation: (citation: CitationEntry) => void;
}) {
  const components = useMemo(
    () => ({
      a: ({ href, children }: { href?: string; children?: React.ReactNode }) => {
        if (!href) return <span>{children}</span>;
        const cit = citationByNormUrl.get(normalizeUrlKey(href)) ?? {
          index: citationsCount + 1,
          url: href,
          host: hostFromUrl(href),
          title: typeof children === "string" ? children : hostFromUrl(href),
        };
        return (
          <button
            type="button"
            onClick={() => onSelectCitation(cit)}
            title={`Audit S3 source: ${href}`}
            className="wm-cite-link"
          >
            <span>{children}</span>
            <sup className="wm-cite-sup">{cit.index}</sup>
          </button>
        );
      },
    }),
    [citationByNormUrl, citationsCount, onSelectCitation],
  );

  return (
    <article
      className="prose"
      style={{
        padding: "4px 2px 12px",
      }}
    >
      <ReactMarkdown remarkPlugins={REMARK_PLUGINS} components={components}>
        {content}
      </ReactMarkdown>
    </article>
  );
});

const FollowUpComposer = memo(function FollowUpComposer({
  model,
  availableModels,
  onModelChange,
  onOpenSettings,
  autoPilot,
  onToggleAutoPilot,
  uploadingSource,
  uploadedCount,
  onUploadFiles,
  isStreaming,
  onStop,
  onSend,
}: {
  model: string;
  availableModels: readonly string[];
  onModelChange: (m: string) => void;
  onOpenSettings: () => void;
  autoPilot: boolean;
  onToggleAutoPilot: () => void;
  uploadingSource: boolean;
  uploadedCount: number;
  onUploadFiles: (files: File[]) => void;
  isStreaming: boolean;
  onStop: () => void;
  onSend: (text: string) => void;
}) {
  const [input, setInput] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const modelOptions = availableModels.length > 0 ? availableModels : [model || "default"];

  return (
    <div className="shrink-0 border-t border-white/[0.07] bg-[#08090b] px-5 pb-3.5 pt-2.5">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const text = input.trim();
          if (!text || isStreaming) return;
          setInput("");
          onSend(text);
        }}
        className="mx-auto flex max-w-[740px] flex-col gap-1.5 rounded-xl border border-white/12 bg-secondary px-2.5 pb-1.5 pt-2"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Ask a follow-up, steer the research, or request deeper source analysis…"
          className="w-full border-0 bg-transparent px-1 py-0.5 text-sm text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
        />

        <div className="flex items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            <Select
              value={model || modelOptions[0]}
              onValueChange={onModelChange}
            >
              <SelectTrigger className="mono h-6.5 border-0 bg-transparent px-1.5 text-[11.5px] text-muted-foreground hover:bg-white/[0.06] hover:text-foreground">
                <SelectValue placeholder="Model" />
              </SelectTrigger>
              <SelectContent side="top" align="start">
                {modelOptions.filter(Boolean).map((m) => (
                  <SelectItem key={m} value={m} className="mono text-[11.5px]">
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onOpenSettings}
              title="Configure LLM Provider, Model & API Key"
            >
              <Sliders className="h-3 w-3" />
              Settings
            </Button>

            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={() => fileInputRef.current?.click()}
              disabled={uploadingSource}
              title="Attach PDF, Markdown, TXT, CSV, or JSON"
            >
              <Paperclip className="h-3 w-3" />
              {uploadingSource
                ? "Uploading…"
                : uploadedCount > 0
                  ? `Docs (${uploadedCount})`
                  : "Attach"}
            </Button>

            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".md,.markdown,.txt,.pdf,.csv,.json,.yaml,.yml"
              className="hidden"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                if (files.length > 0) onUploadFiles(files);
                e.target.value = "";
              }}
            />

            <Button
              type="button"
              variant="ghost"
              size="xs"
              data-active={!autoPilot}
              onClick={onToggleAutoPilot}
              title={
                autoPilot
                  ? "Auto-Pilot: runs immediately without pausing at Plan Gate"
                  : "Plan-First: pauses at 0 B RAM so you can edit sub-queries & deliverables"
              }
            >
              <SlidersHorizontal className="h-3 w-3" />
              {autoPilot ? "Auto-Pilot" : "Plan-First"}
            </Button>
          </div>

          {isStreaming ? (
            <Button type="button" variant="destructive" size="sm" onClick={onStop}>
              <Square className="h-2.5 w-2.5 fill-current" />
              Stop
            </Button>
          ) : (
            <Button type="submit" size="icon" disabled={!input.trim()} title="Send follow-up">
              <ArrowUp className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </form>
    </div>
  );
});

const AgentActivityGroup = memo(function AgentActivityGroup({
  parts,
  hasFinalProse,
  isStreaming,
}: {
  parts: Array<Record<string, unknown>>;
  hasFinalProse: boolean;
  isStreaming: boolean;
}) {
  const [expanded, setExpanded] = useState(!hasFinalProse);

  useEffect(() => {
    if (!hasFinalProse && isStreaming) setExpanded(true);
    if (hasFinalProse && !isStreaming) setExpanded(false);
  }, [hasFinalProse, isStreaming]);

  const reasoningCount = parts.filter((p) => p.type === "reasoning").length;
  const toolParts = parts.filter(
    (p) => String(p.type ?? "").startsWith("tool-") || p.type === "dynamic-tool",
  );
  const activeTool = toolParts.find((p) => {
    const st = String(p.state ?? "");
    return st !== "output-available" && st !== "output-denied" && st !== "output-error";
  });

  let capturedSources = 0;
  let failedSources = 0;
  for (const tp of toolParts) {
    const out = tp.output as { sources?: ExtractedSource[] } | undefined;
    if (out && Array.isArray(out.sources)) {
      capturedSources += out.sources.filter((s) => s.ok).length;
      failedSources += out.sources.filter((s) => !s.ok).length;
    }
  }

  const running = Boolean(activeTool) || (!hasFinalProse && isStreaming);

  const summaryHeadline = running
    ? activeTool
      ? `Executing ${String(activeTool.toolName ?? String(activeTool.type).replace(/^tool-/, ""))}…`
      : "Agent reasoning & planning next durable step…"
    : `Agent trace · ${toolParts.length} tool call${toolParts.length === 1 ? "" : "s"}${
        capturedSources > 0 ? ` · ${capturedSources} S3 sources` : ""
      }${failedSources > 0 ? ` · ${failedSources} DLQ` : ""}${
        reasoningCount > 0 ? ` · ${reasoningCount} thinking` : ""
      }`;

  return (
    <div
      style={{
        marginBottom: 16,
        borderRadius: "var(--wm-radius-md)",
        border: `1px solid ${running ? "rgba(245, 166, 35, 0.35)" : "var(--wm-line-strong)"}`,
        background: "var(--wm-panel)",
        overflow: "hidden",
      }}
    >
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="mono"
        style={{
          width: "100%",
          padding: "9px 13px",
          background: running ? "rgba(245, 166, 35, 0.05)" : "transparent",
          border: "none",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          cursor: "pointer",
          color: running ? "var(--wm-accent)" : "var(--wm-text)",
          fontSize: 11.5,
        }}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          {running ? (
            <Loader2 size={13} className="spin-slow" color="var(--wm-accent)" />
          ) : (
            <Sparkles size={13} color="var(--wm-ok)" />
          )}
          <span style={{ fontWeight: 550, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {summaryHeadline}
          </span>
        </span>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 5, color: "var(--wm-muted)", fontSize: 10.5, flexShrink: 0 }}>
          {expanded ? "Hide" : "Inspect"}
          <ChevronDown
            size={13}
            style={{ transform: expanded ? "rotate(180deg)" : "none", transition: "transform 0.15s" }}
          />
        </span>
      </button>

      {expanded && (
        <div
          style={{
            borderTop: "1px solid var(--wm-line)",
            padding: "10px 13px 12px",
            display: "flex",
            flexDirection: "column",
            gap: 8,
            background: "rgba(7, 8, 11, 0.45)",
          }}
        >
          {parts.map((part, idx) => {
            const partType = String(part.type ?? "");

            // Compact Reasoning disclosure
            if (partType === "reasoning" && typeof part.text === "string" && part.text.trim()) {
              const isThinking = part.state === "streaming";
              return (
                <details
                  key={idx}
                  open={isThinking}
                  style={{
                    borderRadius: 7,
                    border: "1px solid var(--wm-line)",
                    background: "rgba(192, 132, 252, 0.04)",
                  }}
                >
                  <summary
                    className="mono"
                    style={{
                      padding: "6px 10px",
                      fontSize: 11,
                      color: isThinking ? "var(--wm-replay)" : "var(--wm-muted)",
                      cursor: "pointer",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      userSelect: "none",
                    }}
                  >
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <Brain size={12} color="var(--wm-replay)" />
                      {isThinking ? "Thinking…" : "Thought process"}
                    </span>
                    <span style={{ color: "var(--wm-faint)", fontSize: 10 }}>{part.text.length} chars</span>
                  </summary>
                  <div
                    className="mono"
                    style={{
                      padding: "7px 10px",
                      borderTop: "1px solid var(--wm-line)",
                      fontSize: 11,
                      lineHeight: 1.55,
                      color: "var(--wm-muted)",
                      whiteSpace: "pre-wrap",
                      maxHeight: 180,
                      overflowY: "auto",
                    }}
                  >
                    {part.text}
                  </div>
                </details>
              );
            }

            // Tool steps
            if (partType.startsWith("tool-") || partType === "dynamic-tool") {
              const toolName =
                typeof part.toolName === "string"
                  ? part.toolName
                  : partType.replace(/^tool-/, "");
              const state = String(part.state ?? "");
              const toolCallId = String(part.toolCallId ?? `call-${idx}`);
              const inputObj = (part.input ?? {}) as Record<string, unknown>;
              const outputObj = part.output as Record<string, unknown> | undefined;

              if (toolName === "planResearch") {
                const subQueries = Array.isArray(inputObj.subQueries)
                  ? (inputObj.subQueries as string[])
                  : [];
                return (
                  <div
                    key={toolCallId}
                    style={{
                      padding: "9px 11px",
                      borderRadius: 7,
                      border: "1px solid var(--wm-line)",
                      background: "var(--wm-panel)",
                    }}
                  >
                    <div
                      className="mono"
                      style={{
                        fontSize: 10.5,
                        color: "var(--wm-accent)",
                        display: "flex",
                        justifyContent: "space-between",
                        marginBottom: 5,
                      }}
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
                        <ListChecks size={12} /> RESEARCH PLAN
                      </span>
                      <span style={{ color: "var(--wm-ok)" }}>✓ journaled</span>
                    </div>
                    <div style={{ fontSize: 13, fontWeight: 550, color: "var(--wm-ink)", marginBottom: 4 }}>
                      {String(inputObj.question ?? "")}
                    </div>
                    <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12, color: "var(--wm-text)", lineHeight: 1.5 }}>
                      {subQueries.map((sq, i) => (
                        <li key={i}>{sq}</li>
                      ))}
                    </ul>
                  </div>
                );
              }

              if (toolName === "extractSources" || toolName === "runDeepCrawl") {
                const targetUrls = Array.isArray(inputObj.urls) ? (inputObj.urls as string[]) : [];
                const sources = Array.isArray(outputObj?.sources)
                  ? (outputObj.sources as ExtractedSource[])
                  : [];
                return (
                  <div
                    key={toolCallId}
                    style={{
                      padding: "9px 11px",
                      borderRadius: 7,
                      border: "1px solid var(--wm-line)",
                      background: "var(--wm-panel)",
                    }}
                  >
                    <div
                      className="mono"
                      style={{
                        fontSize: 10.5,
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        marginBottom: 7,
                      }}
                    >
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--wm-ink)", fontWeight: 600 }}>
                        <Layers size={12} color="var(--wm-ok)" />
                        {toolName === "runDeepCrawl"
                          ? "APPROVED DEEP CRAWL · crawl/source-fetch"
                          : "DURABLE QUEUE FAN-OUT · crawl/source-fetch"}
                      </span>
                      <span
                        className={`badge ${
                          state === "output-available"
                            ? "badge-ok"
                            : state === "output-denied"
                              ? "badge-wait"
                              : "badge-accent"
                        }`}
                        style={{ fontSize: 10, padding: "1px 7px" }}
                      >
                        {state === "output-available"
                          ? `✓ ${sources.filter((s) => s.ok).length}/${sources.length} captured`
                          : state === "output-denied"
                            ? "skipped by human"
                            : "◎ draining queue (0 B RAM)…"}
                      </span>
                    </div>

                    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                      {(sources.length > 0
                        ? sources
                        : targetUrls.map((url) => ({
                            ok: false,
                            url,
                            invocationId: "",
                            pending: true,
                          }))
                      ).map((s, si) => {
                        const pending = "pending" in s && s.pending;
                        return (
                          <div
                            key={si}
                            className="mono"
                            style={{
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "space-between",
                              gap: 8,
                              fontSize: 11,
                              padding: "4px 8px",
                              borderRadius: 5,
                              background: "var(--wm-surface)",
                            }}
                          >
                            <span
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 6,
                                color: pending
                                  ? "var(--wm-text)"
                                  : s.ok
                                    ? "var(--wm-ok)"
                                    : "var(--wm-fail)",
                                overflow: "hidden",
                                textOverflow: "ellipsis",
                                whiteSpace: "nowrap",
                              }}
                            >
                              <Globe size={11} />
                              {s.url}
                            </span>
                            <span style={{ color: "var(--wm-muted)", flexShrink: 0, fontSize: 10.5 }}>
                              {pending
                                ? state === "output-denied"
                                  ? "skipped"
                                  : "queued"
                                : s.ok
                                  ? `${"wordCount" in s && s.wordCount ? s.wordCount : 0}w · S3`
                                  : "DLQ"}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              }

              // Compact searchWeb / inspectGithubRepo row
              const compactDetail =
                toolName === "inspectGithubRepo"
                  ? `${typeof inputObj.repoName === "string" ? ` · ${inputObj.repoName}` : ""}${
                      typeof inputObj.action === "string" ? ` (${inputObj.action})` : ""
                    }${
                      typeof inputObj.filePath === "string"
                        ? `: ${inputObj.filePath}`
                        : typeof inputObj.query === "string"
                          ? `: "${inputObj.query}"`
                          : ""
                    }`
                  : typeof inputObj.query === "string"
                    ? `: "${inputObj.query}"`
                    : "";
              return (
                <div
                  key={toolCallId}
                  className="mono"
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 8,
                    padding: "5px 9px",
                    borderRadius: 6,
                    background: "var(--wm-panel)",
                    border: "1px solid var(--wm-line)",
                    fontSize: 11,
                    color: "var(--wm-muted)",
                  }}
                >
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    <Search size={11} color="var(--wm-accent)" />
                    {toolName === "inspectGithubRepo" ? "Zread GitHub" : toolName}
                    {compactDetail}
                  </span>
                  <span style={{ color: state === "output-available" ? "var(--wm-ok)" : "var(--wm-accent)", flexShrink: 0 }}>
                    {state === "output-available" ? "✓ done" : "● running"}
                  </span>
                </div>
              );
            }

            return null;
          })}
        </div>
      )}
    </div>
  );
});

function StudioInner({
  chatId,
  initialMessages,
  initialPrompt,
  initialModel,
  initialPlaybook,
}: {
  chatId: string;
  initialMessages: UIMessage[];
  initialPrompt: string | null;
  initialModel: string;
  initialPlaybook: string | null;
}) {
  const transport = useMemo(
    () =>
      cairnChatTransport({
        baseUrl: "/api/chat-proxy",
        service: "ResearchChat",
        scope: "sandbox",
      }),
    [],
  );

  const shouldAutoSend = Boolean(initialPrompt && initialMessages.length === 0);

  const { messages, sendMessage, stop, status, error, setMessages } = useChat({
    id: chatId,
    transport,
    messages: initialMessages,
    resume: !shouldAutoSend,
  });

  const [model, setModel] = useState<string>(initialModel);
  const [llmSettings, setLlmSettings] = useState<PublicLlmSettings | null>(null);
  const [llmSettingsOpen, setLlmSettingsOpen] = useState(false);
  const [autoPilot, setAutoPilot] = useState(false);
  const [xrayOpen, setXrayOpen] = useState(true);
  const [activeView, setActiveView] = useState<"thread" | "canvas">("thread");
  const [canvasTab, setCanvasTab] = useState<CanvasTab>("brief");
  const [activeCitation, setActiveCitation] = useState<CitationEntry | null>(null);
  const [uploadedSources, setUploadedSources] = useState<UploadedSourceView[]>([]);
  const [uploadingSource, setUploadingSource] = useState(false);
  const [xrayData, setXrayData] = useState<XRaySessionData | null>(null);
  const [publishOpen, setPublishOpen] = useState(false);
  const [radarOpen, setRadarOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [publishedSlug, setPublishedSlug] = useState<string | undefined>(undefined);
  const [previewArtifact, setPreviewArtifact] = useState<{
    url: string;
    title: string;
    type: "image" | "markdown";
  } | null>(null);
  const [markdownContent, setMarkdownContent] = useState<string>("");

  const autoSentRef = useRef(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const shouldAutoScrollRef = useRef(true);
  const isProgrammaticScrollRef = useRef(false);
  const scrollRafRef = useRef<number | null>(null);
  const [showJumpToBottom, setShowJumpToBottom] = useState(false);
  const killTriggerRef = useRef<(() => void) | null>(null);

  const isStreaming = status === "streaming" || status === "submitted";

  // Load active LLM provider settings once on mount
  useEffect(() => {
    let active = true;
    fetch("/api/settings/llm", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((data: PublicLlmSettings | null) => {
        if (!active || !data) return;
        setLlmSettings(data);
        setModel((prev) => (prev && data.availableModels.includes(prev) ? prev : data.model));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  // React 19 StrictMode-safe auto-send for Trailhead landing launches
  useEffect(() => {
    if (autoSentRef.current) return;
    if (!shouldAutoSend || !initialPrompt || status !== "ready") return;

    const timer = window.setTimeout(() => {
      if (autoSentRef.current) return;
      autoSentRef.current = true;
      void sendMessage(
        { text: initialPrompt },
        { body: { model: initialModel, autoPilot: false, ...(initialPlaybook ? { playbookId: initialPlaybook } : {}) } },
      );
      window.history.replaceState({}, "", `/w/${chatId}`);
    }, 0);

    return () => {
      window.clearTimeout(timer);
    };
  }, [chatId, initialModel, initialPrompt, sendMessage, shouldAutoSend, status]);

  // Load Bring-Your-Own-Sources attached to this session (SessionSources Virtual Object)
  const loadUploadedSources = useCallback(async () => {
    try {
      const res = await fetch(`/api/sources/${encodeURIComponent(chatId)}`, { cache: "no-store" });
      if (res.ok) {
        const json = (await res.json()) as { sources?: UploadedSourceView[] };
        setUploadedSources(json.sources ?? []);
      }
    } catch {
      // ignore transient errors
    }
  }, [chatId]);

  useEffect(() => {
    void loadUploadedSources();
  }, [loadUploadedSources]);

  const handleUploadFiles = useCallback(
    async (files: File[]) => {
      if (files.length === 0 || uploadingSource) return;
      setUploadingSource(true);
      try {
        for (const file of files) {
          const fd = new FormData();
          fd.append("file", file);
          await fetch(`/api/sources/${encodeURIComponent(chatId)}`, {
            method: "POST",
            body: fd,
          });
        }
        await loadUploadedSources();
      } finally {
        setUploadingSource(false);
      }
    },
    [chatId, loadUploadedSources, uploadingSource],
  );

  const handleRemoveUploadedSource = useCallback(
    async (sourceId: string) => {
      await fetch(
        `/api/sources/${encodeURIComponent(chatId)}?sourceId=${encodeURIComponent(sourceId)}`,
        { method: "DELETE" },
      );
      await loadUploadedSources();
    },
    [chatId, loadUploadedSources],
  );

  // Keyboard shortcut: X toggles X-Ray
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.key === "x" || e.key === "X") {
        setXrayOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const handleStudioScroll = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    if (isProgrammaticScrollRef.current) return;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const nearBottom = distanceFromBottom <= 120;
    shouldAutoScrollRef.current = nearBottom;
    setShowJumpToBottom((prev) => (prev === !nearBottom ? prev : !nearBottom));
  }, []);

  const scrollToBottomNow = useCallback(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    isProgrammaticScrollRef.current = true;
    el.scrollTop = el.scrollHeight;
    requestAnimationFrame(() => {
      isProgrammaticScrollRef.current = false;
    });
  }, []);

  const jumpToBottom = useCallback(() => {
    shouldAutoScrollRef.current = true;
    setShowJumpToBottom(false);
    scrollToBottomNow();
  }, [scrollToBottomNow]);

  useEffect(() => {
    if (!isStreaming || !shouldAutoScrollRef.current) return;
    if (scrollRafRef.current !== null) cancelAnimationFrame(scrollRafRef.current);
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      if (!shouldAutoScrollRef.current) return;
      scrollToBottomNow();
    });
    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
    };
  }, [messages, isStreaming, scrollToBottomNow]);

  const handleApprove = useCallback(
    async (approvalId: string, approved: boolean, reason?: string) => {
      await transport.approve(chatId, approvalId, { approved, reason });
    },
    [chatId, transport],
  );

  const handleExplicitStop = useCallback(async () => {
    await stop();
    await transport.cancel(chatId);
  }, [chatId, stop, transport]);

  const handleReloadHistory = useCallback(async () => {
    const fresh = (await transport.messages(chatId)) as UIMessage[];
    setMessages(fresh);
  }, [chatId, setMessages, transport]);

  const openMarkdownArtifact = async (url: string, title: string) => {
    setPreviewArtifact({ url, title, type: "markdown" });
    setMarkdownContent("Loading content-addressed Markdown artifact from S3…");
    try {
      const res = await fetch(url);
      setMarkdownContent(res.ok ? await res.text() : `Failed to load artifact (HTTP ${res.status})`);
    } catch {
      setMarkdownContent("Failed to fetch artifact.");
    }
  };

  // Collect all S3 evidence artifacts across messages
  const evidenceItems = useMemo(() => {
    const seen = new Set<string>();
    const items: ExtractedSource[] = [];
    for (const msg of messages) {
      for (const part of msg.parts ?? []) {
        const p = part as Record<string, unknown>;
        const out = p.output as { sources?: ExtractedSource[] } | undefined;
        if (out && Array.isArray(out.sources)) {
          for (const src of out.sources) {
            if (src.ok && src.artifacts && !seen.has(src.url)) {
              seen.add(src.url);
              items.push(src);
            }
          }
        }
      }
    }
    return items;
  }, [messages]);

  // Extract latest structured Comparison Matrix & Slide Deck deliverables from tool outputs
  const { latestMatrix, latestSlideDeck } = useMemo(() => {
    let matrix: ComparisonMatrixData | null = null;
    let deck: SlideDeckData | null = null;
    for (const msg of messages) {
      if (msg.role !== "assistant") continue;
      for (const raw of msg.parts ?? []) {
        const p = raw as Record<string, unknown>;
        const partType = String(p.type ?? "");
        const toolName = typeof p.toolName === "string" ? p.toolName : partType.replace(/^tool-/, "");
        const out = p.output as Record<string, unknown> | undefined;
        if (!out) continue;
        if (toolName === "buildComparisonMatrix" && Array.isArray(out.columns) && Array.isArray(out.rows)) {
          matrix = out as unknown as ComparisonMatrixData;
        }
        if (toolName === "buildSlideDeck" && Array.isArray(out.slides)) {
          deck = out as unknown as SlideDeckData;
        }
      }
    }
    return { latestMatrix: matrix, latestSlideDeck: deck };
  }, [messages]);

  // Compute live 4-stage Agent Mission Rail state
  const missionStages = useMemo(() => {
    let planWaiting = false;
    let hasPlan = false;
    let hasExtract = false;
    let extractDone = false;
    let approvalWaiting = false;
    let approvalDone = false;
    let hasBrief = false;

    for (const msg of messages) {
      if (msg.role !== "assistant") continue;
      for (const raw of msg.parts ?? []) {
        const p = raw as Record<string, unknown>;
        const t = String(p.type ?? "");
        const st = String(p.state ?? "");
        if (t === "tool-planResearch") hasPlan = true;
        if (t === "tool-confirmResearchPlan") {
          if (st === "input-available" && !p.output) planWaiting = true;
          else if (st === "output-available" || Boolean(p.output)) hasPlan = true;
        }
        if (t === "tool-extractSources" || t === "tool-dispatchSpecialists") {
          hasExtract = true;
          if (st === "output-available") extractDone = true;
        }
        if (t === "tool-runDeepCrawl") {
          if (st === "approval-requested") approvalWaiting = true;
          else if (st === "output-available" || st === "output-denied") approvalDone = true;
        }
        if (t === "text" && typeof p.text === "string" && p.text.trim().length > 180) {
          hasBrief = true;
        }
      }
    }

    return [
      {
        num: "01",
        label: planWaiting ? "Edit Plan" : "Plan",
        state: planWaiting ? "wait" : hasPlan ? "done" : isStreaming ? "active" : "idle",
      },
      {
        num: "02",
        label: `Specialists${evidenceItems.length > 0 ? ` (${evidenceItems.length})` : ""}`,
        state: extractDone ? "done" : hasExtract ? "active" : "idle",
      },
      {
        num: "03",
        label: approvalWaiting ? "Approval" : "Gate",
        state: approvalWaiting ? "wait" : approvalDone ? "done" : "idle",
      },
      {
        num: "04",
        label: latestMatrix || latestSlideDeck ? "Canvas" : "Brief",
        state: hasBrief && !isStreaming ? "done" : hasBrief ? "active" : "idle",
      },
    ] as const;
  }, [evidenceItems.length, isStreaming, latestMatrix, latestSlideDeck, messages]);

  const latestBrief = useMemo(() => {
    let markdown = "";
    for (let i = messages.length - 1; i >= 0; i--) {
      const m = messages[i];
      if (m.role !== "assistant") continue;
      const textParts = (m.parts ?? [])
        .filter((p) => (p as { type?: string; text?: string }).type === "text")
        .map((p) => String((p as { text?: string }).text ?? ""))
        .filter((t) => t.trim().length > 0);
      if (textParts.length > 0) {
        markdown = textParts.join("\n\n");
        break;
      }
    }
    const headingMatch = markdown.match(/^#\s+(.+)$/m);
    const firstUserText = messages
      .find((m) => m.role === "user")
      ?.parts?.find((p) => (p as { type?: string }).type === "text") as { text?: string } | undefined;
    const title = (headingMatch?.[1] || firstUserText?.text || `Waymark Brief ${chatId}`)
      .replace(/[*_`#]/g, "")
      .trim()
      .slice(0, 90);
    return { title, markdown };
  }, [chatId, messages]);

  // Build unified numbered Citation Index ([1]..[N]) across S3 evidence & brief links
  const citations = useMemo<CitationEntry[]>(() => {
    const map = new Map<string, CitationEntry>();
    const list: CitationEntry[] = [];
    for (const src of evidenceItems) {
      const key = normalizeUrlKey(src.url);
      if (map.has(key)) continue;
      const entry: CitationEntry = {
        index: list.length + 1,
        url: src.url,
        host: hostFromUrl(src.url),
        title: src.title || hostFromUrl(src.url),
        source: src,
      };
      map.set(key, entry);
      list.push(entry);
    }
    const linkRe = /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g;
    let m: RegExpExecArray | null;
    while ((m = linkRe.exec(latestBrief.markdown)) !== null) {
      const url = m[2];
      const key = normalizeUrlKey(url);
      if (map.has(key)) continue;
      const entry: CitationEntry = {
        index: list.length + 1,
        url,
        host: hostFromUrl(url),
        title: m[1].trim() || hostFromUrl(url),
      };
      map.set(key, entry);
      list.push(entry);
    }
    return list;
  }, [evidenceItems, latestBrief.markdown]);

  const citationByNormUrl = useMemo(() => {
    const map = new Map<string, CitationEntry>();
    for (const c of citations) {
      map.set(normalizeUrlKey(c.url), c);
    }
    return map;
  }, [citations]);

  const openCanvasAt = useCallback((tab: CanvasTab) => {
    setCanvasTab(tab);
    setActiveView("canvas");
  }, []);

  const handleRequestDeliverable = useCallback(
    (kind: "matrix" | "slides") => {
      if (isStreaming) return;
      const promptText =
        kind === "matrix"
          ? "Using the sources already gathered in this research session, call `buildComparisonMatrix` now to produce a crisp, structured comparison matrix with citation URLs and a bottom-line verdict."
          : "Using the findings and sources already gathered in this research session, call `buildSlideDeck` now to produce a 5-6 slide executive presentation deck.";
      setActiveView("thread");
      void sendMessage({ text: promptText }, { body: { model, autoPilot: true } });
    },
    [isStreaming, model, sendMessage],
  );

  const handlePinToMemory = useCallback(async (text: string, sourceTitle: string) => {
    await fetch("/api/memory", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "pin", text, sourceTitle }),
    });
  }, []);

  const errorMessage = error?.message ?? "";
  const isThrottled =
    errorMessage.includes("429") || errorMessage.toLowerCase().includes("throttled");
  const isStale = errorMessage.startsWith(STALE_HISTORY_CODE);

  return (
    <div className="workspace-shell">
      {/* Single Unified 46px Top Bar (shadcn Tabs + Button + Separator) */}
      <header className="grid h-11.5 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-3 border-b border-white/[0.07] bg-[#08090b] px-3.5">
        {/* Left: Breadcrumb */}
        <div className="flex min-w-0 items-center gap-2">
          <Button asChild variant="ghost" size="sm" className="px-1.5">
            <Link href="/">
              <ArrowLeft className="h-3.5 w-3.5" />
              <span className="font-bold text-primary">△</span>
              <span className="font-semibold tracking-tight text-foreground">Waymark</span>
            </Link>
          </Button>
          <span className="text-white/20">/</span>
          <span
            className="max-w-[260px] truncate text-[12.5px] font-medium text-foreground/85"
            title={latestBrief.title}
          >
            {latestBrief.title}
          </span>
          {isStreaming && <Loader2 className="h-3 w-3 shrink-0 text-primary spin-slow" />}
        </div>

        {/* Center: Single Authoritative Radix Tabs Mode Switcher */}
        <Tabs value={activeView} onValueChange={(v) => setActiveView(v as "thread" | "canvas")}>
          <TabsList>
            <TabsTrigger value="thread">Thread</TabsTrigger>
            <TabsTrigger value="canvas">
              <LayoutGrid className="h-3 w-3" />
              Deliverables
              {(latestMatrix || latestSlideDeck) && (
                <span className="mono text-[10px] text-primary">
                  {[latestMatrix ? "M" : null, latestSlideDeck ? "S" : null]
                    .filter(Boolean)
                    .join("+")}
                </span>
              )}
            </TabsTrigger>
          </TabsList>
        </Tabs>

        {/* Right: Restrained Monochrome Controls + Single Primary Publish CTA */}
        <div className="flex items-center justify-end gap-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setLlmSettingsOpen(true)}
            title={
              llmSettings
                ? `LLM Settings (${llmSettings.providerName} · ${llmSettings.model})`
                : "LLM Provider & Model Settings"
            }
          >
            <Sliders className="h-3.5 w-3.5 text-primary" />
            <span className="hidden xl:inline mono text-[11px]">
              {llmSettings ? llmSettings.providerName : "LLM"}
            </span>
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setMemoryOpen(true)}
            title="Persistent Workspace Memory"
          >
            <Brain className="h-3.5 w-3.5" />
            Memory
          </Button>

          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={() => setRadarOpen(true)}
            title="Schedule Living Radar change alerts"
          >
            <Radio className="h-3.5 w-3.5" />
            Radar
          </Button>

          <Button
            type="button"
            variant={latestBrief.markdown ? "default" : "ghost"}
            size="sm"
            className="ml-0.5"
            onClick={() => setPublishOpen(true)}
          >
            <Send className="h-3 w-3" />
            Publish
          </Button>

          <Separator orientation="vertical" className="mx-1" />

          <Button
            type="button"
            variant="ghost"
            size="sm"
            data-active={xrayOpen}
            onClick={() => setXrayOpen((v) => !v)}
            title="Toggle Cairnflow X-Ray (X)"
          >
            {xrayOpen ? (
              <PanelRightClose className="h-3.5 w-3.5" />
            ) : (
              <PanelRightOpen className="h-3.5 w-3.5" />
            )}
            X-Ray
          </Button>
        </div>
      </header>

      {/* Main Split: Agent Studio (>=66%) × Cairnflow X-Ray (<=34%) */}
      <div className="workspace-body">
        <section className="studio-pane" aria-label="Agent Mission Studio" style={{ position: "relative" }}>
          {/* Smart Slim Progress Bar — visible ONLY while agent is actively running or paused at a gate */}
          {(isStreaming || missionStages.some((s) => s.state === "wait")) && (
            <div
              style={{
                height: 30,
                flexShrink: 0,
                padding: "0 20px",
                borderBottom: "1px solid var(--wm-line)",
                background: "var(--wm-bg-0)",
                display: "flex",
                alignItems: "center",
                gap: 10,
                overflowX: "auto",
              }}
            >
              {missionStages.map((stage, i) => {
                const color =
                  stage.state === "done"
                    ? "var(--wm-ok)"
                    : stage.state === "active"
                      ? "var(--wm-accent)"
                      : stage.state === "wait"
                        ? "var(--wm-wait)"
                        : "var(--wm-faint)";
                return (
                  <div key={stage.num} style={{ display: "inline-flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                    {i > 0 && <span style={{ color: "var(--wm-line-max)", fontSize: 11 }}>›</span>}
                    <span
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 5,
                        fontSize: 11.5,
                        color,
                        fontWeight: stage.state === "idle" ? 400 : 500,
                      }}
                    >
                      <span className="mono" style={{ fontSize: 10.5 }}>
                        {stage.state === "done"
                          ? "✓"
                          : stage.state === "active"
                            ? "●"
                            : stage.state === "wait"
                              ? "◐"
                              : stage.num}
                      </span>
                      <span>{stage.label}</span>
                    </span>
                  </div>
                );
              })}
            </div>
          )}

          {activeView === "canvas" && xrayOpen ? (
            <div style={{ flex: 1, minHeight: 0, overflow: "hidden" }}>
              <DeliverablesCanvas
                activeTab={canvasTab}
                onTabChange={setCanvasTab}
                briefTitle={latestBrief.title}
                briefMarkdown={latestBrief.markdown}
                matrix={latestMatrix}
                slideDeck={latestSlideDeck}
                evidenceItems={evidenceItems}
                citations={citations}
                onSelectCitation={setActiveCitation}
                onRequestDeliverable={handleRequestDeliverable}
                onPinToMemory={handlePinToMemory}
                isStreaming={isStreaming}
              />
            </div>
          ) : (
            <div
              style={{
                flex: 1,
                minHeight: 0,
                display: !xrayOpen && activeView === "canvas" ? "grid" : "flex",
                gridTemplateColumns: !xrayOpen && activeView === "canvas" ? "minmax(380px, 44%) 1fr" : undefined,
                flexDirection: "column",
                overflow: "hidden",
              }}
            >
          {/* Left Thread Column (Scrollable Messages + Floating Jump Pill + Anchored 2-Row Composer) */}
          <div
            style={{
              flex: 1,
              minHeight: 0,
              display: "flex",
              flexDirection: "column",
              position: "relative",
              borderRight: !xrayOpen && activeView === "canvas" ? "1px solid var(--wm-line)" : undefined,
            }}
          >
          <div style={{ flex: 1, minHeight: 0, position: "relative", display: "flex", flexDirection: "column" }}>
          <div
            ref={scrollContainerRef}
            onScroll={handleStudioScroll}
            onWheel={(e) => {
              if (e.deltaY < 0) {
                shouldAutoScrollRef.current = false;
                setShowJumpToBottom((prev) => (prev ? prev : true));
              }
            }}
            style={{
              flex: 1,
              minHeight: 0,
              overflowY: "auto",
              overflowAnchor: "none",
              overscrollBehavior: "contain",
              padding: "22px 28px 40px",
            }}
          >
            <div style={{ maxWidth: 740, margin: "0 auto" }}>
              {/* Compact Context Strip: Attached Docs + Captured Sources (replaces 260px filmstrip bloat) */}
              {(uploadedSources.length > 0 || evidenceItems.length > 0) && (
                <div
                  style={{
                    marginBottom: 16,
                    padding: "8px 12px",
                    borderRadius: "var(--wm-radius-sm)",
                    border: "1px solid var(--wm-line)",
                    background: "var(--wm-panel)",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    flexWrap: "wrap",
                    gap: 8,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6 }}>
                    {uploadedSources.map((s, idx) => (
                      <span
                        key={s.id}
                        className="badge"
                        style={{
                          padding: "2px 8px",
                          background: "var(--wm-bg)",
                          color: "var(--wm-text)",
                        }}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            setActiveCitation({
                              index: idx + 1,
                              url: `s3://waymark/user-upload/${s.filename}`,
                              host: "Uploaded Document",
                              title: s.filename,
                              source: {
                                ok: true,
                                url: `s3://waymark/user-upload/${s.filename}`,
                                invocationId: s.invocationId,
                                title: s.filename,
                                excerpt: s.excerpt,
                                wordCount: s.wordCount,
                                artifacts: { markdown: s.artifact },
                              },
                            })
                          }
                          style={{
                            background: "transparent",
                            border: "none",
                            color: "inherit",
                            cursor: "pointer",
                            padding: 0,
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            fontSize: 11.5,
                          }}
                        >
                          <FileText size={11} color="var(--wm-ok)" />
                          <span>{s.filename}</span>
                          <span className="mono" style={{ color: "var(--wm-faint)", fontSize: 10 }}>
                            {s.wordCount}w
                          </span>
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRemoveUploadedSource(s.id)}
                          title="Remove document"
                          style={{
                            background: "transparent",
                            border: "none",
                            color: "var(--wm-faint)",
                            cursor: "pointer",
                            padding: 0,
                            display: "inline-flex",
                          }}
                        >
                          <X size={11} />
                        </button>
                      </span>
                    ))}

                    {evidenceItems.length > 0 && (
                      <span style={{ fontSize: 12, color: "var(--wm-muted)" }}>
                        <strong className="mono" style={{ color: "var(--wm-ink)", fontWeight: 500 }}>
                          {evidenceItems.length}
                        </strong>{" "}
                        verified S3 sources
                      </span>
                    )}
                  </div>

                  {evidenceItems.length > 0 && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => openCanvasAt("evidence")}
                    >
                      Inspect sources →
                    </Button>
                  )}
                </div>
              )}

              {/* Empty state */}
              {messages.length === 0 && !isStreaming && (
                <div
                  style={{
                    padding: "56px 20px",
                    textAlign: "center",
                    color: "var(--wm-muted)",
                    fontSize: 14,
                  }}
                >
                  Enter a research mission below to launch a durable Cairnflow agent.
                </div>
              )}

              {/* Mission Turns (Clean Question Header + Collapsible Agent Trace + Editorial Brief) */}
              {messages.map((msg, msgIdx) => {
                const isUser = msg.role === "user";
                const rawParts = (msg.parts ?? []) as Array<Record<string, unknown>>;

                if (isUser) {
                  const userText = rawParts
                    .filter((p) => p.type === "text" && typeof p.text === "string")
                    .map((p) => String(p.text))
                    .join("\n");
                  return (
                    <div
                      key={msg.id}
                      style={{
                        marginBottom: 18,
                        padding: "14px 18px",
                        borderRadius: "var(--wm-radius-md)",
                        border: "1px solid var(--wm-line-strong)",
                        background: "linear-gradient(180deg, rgba(19,22,31,0.75), rgba(14,16,22,0.75))",
                      }}
                    >
                      <div
                        className="mono"
                        style={{ fontSize: 10, color: "var(--wm-accent)", letterSpacing: "0.08em", marginBottom: 6 }}
                      >
                        MISSION BRIEF #{Math.floor(msgIdx / 2) + 1}
                      </div>
                      <div style={{ fontSize: 15.5, fontWeight: 500, color: "var(--wm-ink)", lineHeight: 1.55 }}>
                        {userText}
                      </div>
                    </div>
                  );
                }

                // Assistant turn: separate into (1) plan editor gates, (2) parallel specialist swarm cards, (3) activity trace parts, (4) pending approval checkpoints, (5) deliverable banners, (6) editorial text
                const planGateParts: Array<{
                  toolCallId: string;
                  state: string;
                  input: Record<string, unknown>;
                  output?: Record<string, unknown>;
                }> = [];
                const specialistSwarmParts: Array<{
                  toolCallId: string;
                  state: string;
                  input: Record<string, unknown>;
                  output?: Record<string, unknown>;
                }> = [];
                const activityParts: Array<Record<string, unknown>> = [];
                const pendingApprovalParts: ApprovalToolPart[] = [];
                const deliverableBanners: Array<{ kind: "matrix" | "slides"; title: string; meta: string }> = [];
                const proseTexts: string[] = [];

                for (let idx = 0; idx < rawParts.length; idx++) {
                  const part = rawParts[idx];
                  const partType = String(part.type ?? "");
                  if (partType === "text" && typeof part.text === "string" && part.text.trim()) {
                    proseTexts.push(part.text);
                  } else if (partType === "reasoning") {
                    activityParts.push(part);
                  } else if (partType.startsWith("tool-") || partType === "dynamic-tool") {
                    const toolName =
                      typeof part.toolName === "string"
                        ? part.toolName
                        : partType.replace(/^tool-/, "");
                    const state = String(part.state ?? "");
                    const approval = part.approval as { id?: string } | undefined;

                    if (toolName === "confirmResearchPlan") {
                      planGateParts.push({
                        toolCallId: String(part.toolCallId ?? `plan-${idx}`),
                        state,
                        input: (part.input ?? {}) as Record<string, unknown>,
                        output: part.output as Record<string, unknown> | undefined,
                      });
                    } else if (toolName === "dispatchSpecialists") {
                      specialistSwarmParts.push({
                        toolCallId: String(part.toolCallId ?? `spec-${idx}`),
                        state,
                        input: (part.input ?? {}) as Record<string, unknown>,
                        output: part.output as Record<string, unknown> | undefined,
                      });
                    } else if (toolName === "buildComparisonMatrix" && part.output) {
                      const out = part.output as { title?: string; rows?: unknown[]; columns?: unknown[] };
                      deliverableBanners.push({
                        kind: "matrix",
                        title: out.title || "Comparison Matrix",
                        meta: `${out.rows?.length ?? 0} entities × ${out.columns?.length ?? 0} criteria · CSV ready`,
                      });
                    } else if (toolName === "buildSlideDeck" && part.output) {
                      const out = part.output as { deckTitle?: string; slides?: unknown[] };
                      deliverableBanners.push({
                        kind: "slides",
                        title: out.deckTitle || "Executive Slide Deck",
                        meta: `${out.slides?.length ?? 0} slides · HTML/PDF export ready`,
                      });
                    } else if (state === "approval-requested" && approval?.id) {
                      pendingApprovalParts.push({
                        toolName,
                        toolCallId: String(part.toolCallId ?? `call-${idx}`),
                        approvalId: approval.id,
                        input: (part.input ?? {}) as Record<string, unknown>,
                      });
                    } else {
                      activityParts.push(part);
                    }
                  }
                }

                const combinedProse = proseTexts.join("\n\n");
                const isLastTurn = msgIdx === messages.length - 1;
                const hasBriefProse = combinedProse.length > 160;

                return (
                  <div key={msg.id} style={{ marginBottom: 32 }}>
                    {planGateParts.map((pg) => (
                      <div key={pg.toolCallId} style={{ marginBottom: 8 }}>
                        <PlanEditorCard
                          chatId={chatId}
                          toolCallId={pg.toolCallId}
                          state={pg.state}
                          collapseWhenDone={hasBriefProse}
                          input={pg.input as Parameters<typeof PlanEditorCard>[0]["input"]}
                          output={pg.output as Parameters<typeof PlanEditorCard>[0]["output"]}
                        />
                      </div>
                    ))}

                    {specialistSwarmParts.map((sp) => (
                      <SpecialistSwarmCard
                        key={sp.toolCallId}
                        state={sp.state}
                        collapseWhenDone={hasBriefProse}
                        onInspectUrl={(url, title) => {
                          const cit = citationByNormUrl.get(normalizeUrlKey(url)) ?? {
                            index: citations.length + 1,
                            url,
                            host: hostFromUrl(url),
                            title: title || hostFromUrl(url),
                          };
                          setActiveCitation(cit);
                        }}
                        input={sp.input as Parameters<typeof SpecialistSwarmCard>[0]["input"]}
                        output={sp.output as Parameters<typeof SpecialistSwarmCard>[0]["output"]}
                      />
                    ))}

                    {activityParts.length > 0 && (
                      <AgentActivityGroup
                        parts={activityParts}
                        hasFinalProse={hasBriefProse}
                        isStreaming={isStreaming && isLastTurn}
                      />
                    )}

                    {pendingApprovalParts.map((ap) => (
                      <ApprovalCard
                        key={ap.toolCallId}
                        chatId={chatId}
                        part={ap}
                        onResolve={handleApprove}
                      />
                    ))}

                    {/* Compact Deliverable Action Strip */}
                    {deliverableBanners.length > 0 && (
                      <div className="my-3 flex flex-wrap gap-2">
                        {deliverableBanners.map((b, idx) => (
                          <Button
                            key={`${b.kind}-${idx}`}
                            type="button"
                            variant="outline"
                            onClick={() => openCanvasAt(b.kind)}
                          >
                            {b.kind === "matrix" ? (
                              <Table2 className="h-3.5 w-3.5 text-emerald-400" />
                            ) : (
                              <Presentation className="h-3.5 w-3.5 text-primary" />
                            )}
                            <span>{b.kind === "matrix" ? "Open Matrix" : "Open Slide Deck"}</span>
                            <span className="mono text-[10.5px] text-muted-foreground">
                              {b.meta.split(" · ")[0]}
                            </span>
                          </Button>
                        ))}
                      </div>
                    )}

                    {combinedProse && (
                      <MemoizedProse
                        content={combinedProse}
                        citationByNormUrl={citationByNormUrl}
                        citationsCount={citations.length}
                        onSelectCitation={setActiveCitation}
                      />
                    )}
                  </div>
                );
              })}

              {/* Throttled / Stale / Error Banner */}
              {error && (
                <div
                  role="alert"
                  className="mono"
                  style={{
                    margin: "12px 0",
                    padding: 12,
                    borderRadius: "var(--wm-radius-md)",
                    border: `1px solid ${isThrottled ? "rgba(245, 166, 35, 0.5)" : "rgba(244, 91, 91, 0.5)"}`,
                    background: isThrottled ? "var(--wm-accent-soft)" : "var(--wm-fail-soft)",
                    fontSize: 12,
                    lineHeight: 1.5,
                    color: isThrottled ? "var(--wm-accent)" : "var(--wm-fail)",
                  }}
                >
                  {isThrottled ? (
                    <>
                      Queued by Cairnflow Flow Control (sandbox concurrency cap reached) — your
                      invocation is durable in S3 and will start automatically once a slot opens.
                    </>
                  ) : isStale ? (
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                      <span>Chat history updated in another tab. Reload history to continue.</span>
                      <button
                        type="button"
                        onClick={handleReloadHistory}
                        style={{
                          padding: "5px 10px",
                          borderRadius: 6,
                          border: "none",
                          background: "var(--wm-accent)",
                          color: "var(--wm-accent-ink)",
                          fontWeight: 600,
                          cursor: "pointer",
                        }}
                      >
                        Reload History
                      </button>
                    </div>
                  ) : (
                    errorMessage
                  )}
                </div>
              )}

            </div>
          </div>

          {showJumpToBottom && (
            <div
              style={{
                position: "absolute",
                bottom: 12,
                left: "50%",
                transform: "translateX(-50%)",
                zIndex: 20,
                pointerEvents: "none",
              }}
            >
              <button
                type="button"
                onClick={jumpToBottom}
                className="mono"
                style={{
                  pointerEvents: "auto",
                  padding: "6px 14px",
                  borderRadius: 999,
                  border: "1px solid var(--wm-line-max)",
                  background: "rgba(19, 22, 31, 0.96)",
                  color: "var(--wm-accent)",
                  fontSize: 11.5,
                  cursor: "pointer",
                  boxShadow: "0 8px 24px rgba(0, 0, 0, 0.55)",
                }}
              >
                ↓ Jump to latest{isStreaming ? " (live)" : ""}
              </button>
            </div>
          )}
          </div>

          {/* 2-Row Follow-Up Composer (isolated state so keystrokes never re-render the thread) */}
          <FollowUpComposer
            model={model || llmSettings?.model || ""}
            availableModels={llmSettings?.availableModels ?? (model ? [model] : [])}
            onModelChange={setModel}
            onOpenSettings={() => setLlmSettingsOpen(true)}
            autoPilot={autoPilot}
            onToggleAutoPilot={() => setAutoPilot((v) => !v)}
            uploadingSource={uploadingSource}
            uploadedCount={uploadedSources.length}
            onUploadFiles={(files) => void handleUploadFiles(files)}
            isStreaming={isStreaming}
            onStop={() => void handleExplicitStop()}
            onSend={(text) => {
              shouldAutoScrollRef.current = true;
              setShowJumpToBottom(false);
              sendMessage(
                { text },
                { body: { model, autoPilot, ...(initialPlaybook ? { playbookId: initialPlaybook } : {}) } },
              );
            }}
          />
          </div>

          {!xrayOpen && activeView === "canvas" && (
            <div style={{ minHeight: 0, overflow: "hidden" }}>
              <DeliverablesCanvas
                activeTab={canvasTab}
                onTabChange={setCanvasTab}
                briefTitle={latestBrief.title}
                briefMarkdown={latestBrief.markdown}
                matrix={latestMatrix}
                slideDeck={latestSlideDeck}
                evidenceItems={evidenceItems}
                citations={citations}
                onSelectCitation={setActiveCitation}
                onRequestDeliverable={handleRequestDeliverable}
                onPinToMemory={handlePinToMemory}
                isStreaming={isStreaming}
              />
            </div>
          )}
            </div>
          )}
        </section>

        {/* Right Plane: Cairnflow Live Mission Control X-Ray */}
        {xrayOpen && (
          <XRayDrawer
            chatId={chatId}
            isStreaming={isStreaming}
            onDataUpdate={setXrayData}
            killTriggerRef={killTriggerRef}
            sessionArtifacts={evidenceItems.flatMap((src) => {
              let host = src.url;
              try {
                host = new URL(src.url).hostname.replace(/^www\./, "");
              } catch {
                // keep raw url
              }
              const list: Array<{
                id: string;
                sha256: string;
                size: number;
                content_type: string;
                label?: string;
              }> = [];
              if (src.artifacts?.visual) {
                list.push({
                  id: src.invocationId,
                  sha256: src.artifacts.visual.sha256,
                  size: src.artifacts.visual.size,
                  content_type: src.artifacts.visual.contentType,
                  label: host,
                });
              }
              if (src.artifacts?.markdown) {
                list.push({
                  id: src.invocationId,
                  sha256: src.artifacts.markdown.sha256,
                  size: src.artifacts.markdown.size,
                  content_type: src.artifacts.markdown.contentType,
                  label: host,
                });
              }
              return list;
            })}
          />
        )}
      </div>

      {publishOpen && (
        <PublishModal
          chatId={chatId}
          defaultTitle={latestBrief.title}
          markdown={latestBrief.markdown}
          artifacts={evidenceItems.map((s) => ({
            invocationId: s.invocationId,
            url: s.url,
            title: s.title || s.url,
            markdown: s.artifacts?.markdown,
            visual: s.artifacts?.visual,
          }))}
          onClose={() => setPublishOpen(false)}
          onPublished={(slug) => setPublishedSlug(slug)}
        />
      )}

      {radarOpen && (
        <RadarModal
          briefId={chatId}
          slug={publishedSlug}
          defaultTitle={latestBrief.title}
          defaultUrls={[...new Set(evidenceItems.map((s) => s.url))]}
          onClose={() => setRadarOpen(false)}
        />
      )}

      <MemoryDrawer open={memoryOpen} onClose={() => setMemoryOpen(false)} />

      <LlmSettingsModal
        open={llmSettingsOpen}
        onClose={() => setLlmSettingsOpen(false)}
        onSaved={(next) => {
          setLlmSettings(next);
          setModel(next.model);
        }}
      />

      <CitationProofDrawer
        citation={activeCitation}
        onClose={() => setActiveCitation(null)}
      />

      {previewArtifact && (
        <div
          onClick={() => setPreviewArtifact(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0, 0, 0, 0.8)",
            zIndex: 80,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 24,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 820,
              maxHeight: "85vh",
              background: "var(--wm-panel)",
              border: "1px solid var(--wm-line-max)",
              borderRadius: "var(--wm-radius-lg)",
              overflow: "hidden",
              display: "flex",
              flexDirection: "column",
            }}
          >
            <div
              style={{
                padding: "12px 16px",
                borderBottom: "1px solid var(--wm-line)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <span className="mono" style={{ fontSize: 12.5, color: "var(--wm-ink)" }}>
                {previewArtifact.title}
              </span>
              <button
                type="button"
                onClick={() => setPreviewArtifact(null)}
                style={{ background: "transparent", border: "none", color: "var(--wm-muted)", cursor: "pointer" }}
              >
                <X size={16} />
              </button>
            </div>
            <div style={{ flex: 1, overflow: "auto", padding: 16 }}>
              {previewArtifact.type === "image" ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={previewArtifact.url}
                  alt={previewArtifact.title}
                  style={{ width: "100%", borderRadius: 8, display: "block" }}
                />
              ) : (
                <pre
                  className="mono"
                  style={{
                    margin: 0,
                    whiteSpace: "pre-wrap",
                    fontSize: 12,
                    lineHeight: 1.6,
                    color: "var(--wm-code)",
                  }}
                >
                  {markdownContent}
                </pre>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function ResearchStudio({
  chatId,
  initialPrompt,
  initialModel,
  initialPlaybook = null,
}: {
  chatId: string;
  initialPrompt: string | null;
  initialModel: string;
  initialPlaybook?: string | null;
}) {
  const [hydrated, setHydrated] = useState(false);
  const [initialMessages, setInitialMessages] = useState<UIMessage[]>([]);

  useEffect(() => {
    let active = true;
    const transport = cairnChatTransport({
      baseUrl: "/api/chat-proxy",
      service: "ResearchChat",
      scope: "sandbox",
    });

    transport
      .messages(chatId)
      .then((msgs) => {
        if (active) {
          setInitialMessages(Array.isArray(msgs) ? (msgs as UIMessage[]) : []);
          setHydrated(true);
        }
      })
      .catch(() => {
        if (active) {
          setInitialMessages([]);
          setHydrated(true);
        }
      });

    return () => {
      active = false;
    };
  }, [chatId]);

  if (!hydrated) {
    return (
      <div
        className="mono"
        style={{
          height: "100vh",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 10,
          color: "var(--wm-muted)",
          fontSize: 13,
        }}
      >
        <Loader2 size={16} className="spin-slow" color="var(--wm-accent)" />
        Rehydrating durable agent state from S3 ({chatId})…
      </div>
    );
  }

  return (
    <StudioInner
      chatId={chatId}
      initialMessages={initialMessages}
      initialPrompt={initialPrompt}
      initialModel={initialModel}
      initialPlaybook={initialPlaybook}
    />
  );
}
