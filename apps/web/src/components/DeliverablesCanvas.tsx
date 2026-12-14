"use client";

import { useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowUpDown,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  FileText,
  Pin,
  Presentation,
  Search,
  ShieldCheck,
  Sparkles,
  Star,
  Table2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  hostFromUrl,
  matrixToCsv,
  normalizeUrlKey,
  slideDeckToStandaloneHtml,
  type CitationEntry,
  type ComparisonMatrixData,
  type ExtractedSource,
  type SlideDeckData,
} from "@/lib/deliverables";

export type CanvasTab = "brief" | "matrix" | "slides" | "evidence";

interface DeliverablesCanvasProps {
  activeTab: CanvasTab;
  onTabChange: (tab: CanvasTab) => void;
  briefTitle: string;
  briefMarkdown: string;
  matrix: ComparisonMatrixData | null;
  slideDeck: SlideDeckData | null;
  evidenceItems: ExtractedSource[];
  citations: CitationEntry[];
  onSelectCitation: (citation: CitationEntry) => void;
  onRequestDeliverable?: (kind: "matrix" | "slides") => void;
  onPinToMemory?: (text: string, sourceTitle: string) => Promise<void>;
  isStreaming?: boolean;
}

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function slugify(s: string): string {
  return (
    s
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || "waymark-deliverable"
  );
}

export function DeliverablesCanvas({
  activeTab,
  onTabChange,
  briefTitle,
  briefMarkdown,
  matrix,
  slideDeck,
  evidenceItems,
  citations,
  onSelectCitation,
  onRequestDeliverable,
  onPinToMemory,
  isStreaming = false,
}: DeliverablesCanvasProps) {
  const [copiedBrief, setCopiedBrief] = useState(false);
  const [pinnedBrief, setPinnedBrief] = useState(false);

  // Matrix state
  const [matrixFilter, setMatrixFilter] = useState("");
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortAsc, setSortAsc] = useState(true);

  // Slide deck state
  const [slideIdx, setSlideIdx] = useState(0);

  // Fast citation lookup by normalized URL
  const citationByNormUrl = useMemo(() => {
    const map = new Map<string, CitationEntry>();
    for (const c of citations) {
      map.set(normalizeUrlKey(c.url), c);
    }
    return map;
  }, [citations]);

  const findCitation = (url?: string): CitationEntry | null => {
    if (!url) return null;
    const direct = citationByNormUrl.get(normalizeUrlKey(url));
    if (direct) return direct;
    return {
      index: citations.length + 1,
      url,
      host: hostFromUrl(url),
      title: hostFromUrl(url),
    };
  };

  // Keep slide index in bounds if deck changes
  useEffect(() => {
    if (slideDeck && slideIdx >= slideDeck.slides.length) {
      setSlideIdx(0);
    }
  }, [slideDeck, slideIdx]);

  // Keyboard slide navigation when Slides tab is active
  useEffect(() => {
    if (activeTab !== "slides" || !slideDeck || slideDeck.slides.length === 0) return;
    const onKey = (e: KeyboardEvent) => {
      if (
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (e.key === "ArrowRight") {
        setSlideIdx((i) => Math.min(slideDeck.slides.length - 1, i + 1));
      } else if (e.key === "ArrowLeft") {
        setSlideIdx((i) => Math.max(0, i - 1));
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [activeTab, slideDeck]);

  const filteredMatrixRows = useMemo(() => {
    if (!matrix) return [];
    const q = matrixFilter.trim().toLowerCase();
    let rows = matrix.rows.filter((r) => {
      if (!q) return true;
      if (r.entity.toLowerCase().includes(q)) return true;
      if ((r.tagline ?? "").toLowerCase().includes(q)) return true;
      return Object.values(r.cells).some((c) => c.value.toLowerCase().includes(q));
    });
    if (sortKey) {
      rows = [...rows].sort((a, b) => {
        const av = sortKey === "__entity" ? a.entity : (a.cells[sortKey]?.value ?? "");
        const bv = sortKey === "__entity" ? b.entity : (b.cells[sortKey]?.value ?? "");
        return sortAsc ? av.localeCompare(bv) : bv.localeCompare(av);
      });
    }
    return rows;
  }, [matrix, matrixFilter, sortKey, sortAsc]);

  const toggleSort = (key: string) => {
    if (sortKey === key) {
      setSortAsc((a) => !a);
    } else {
      setSortKey(key);
      setSortAsc(true);
    }
  };

  const tabs: Array<{ id: CanvasTab; label: string; icon: typeof FileText; badge?: string }> = [
    { id: "brief", label: "Brief", icon: FileText, badge: briefMarkdown ? "ready" : undefined },
    {
      id: "matrix",
      label: "Matrix",
      icon: Table2,
      badge: matrix ? `${matrix.rows.length}×${matrix.columns.length}` : undefined,
    },
    {
      id: "slides",
      label: "Slides",
      icon: Presentation,
      badge: slideDeck ? `${slideDeck.slides.length}` : undefined,
    },
    {
      id: "evidence",
      label: "Evidence",
      icon: ShieldCheck,
      badge: `${evidenceItems.length}`,
    },
  ];

  const activeSlide = slideDeck?.slides[slideIdx] ?? null;

  return (
    <section
      aria-label="Deliverables Canvas"
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minWidth: 0,
        background: "var(--wm-bg)",
      }}
    >
      {/* Quiet 44px Canvas Sub-Bar (Radix Tabs + shadcn Outline Export Buttons) */}
      <div className="flex h-11 shrink-0 items-center justify-between gap-2.5 border-b border-white/[0.07] bg-[#08090b] px-5">
        <Tabs value={activeTab} onValueChange={(v) => onTabChange(v as CanvasTab)}>
          <TabsList>
            {tabs.map((t) => {
              const Icon = t.icon;
              return (
                <TabsTrigger key={t.id} value={t.id}>
                  <Icon className="h-3 w-3" />
                  <span>{t.label}</span>
                  {t.badge && (
                    <span className="mono text-[10px] text-muted-foreground">{t.badge}</span>
                  )}
                </TabsTrigger>
              );
            })}
          </TabsList>
        </Tabs>

        <div className="flex items-center gap-1.5">
          {activeTab === "brief" && briefMarkdown && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => {
                  navigator.clipboard.writeText(briefMarkdown);
                  setCopiedBrief(true);
                  setTimeout(() => setCopiedBrief(false), 1800);
                }}
              >
                {copiedBrief ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                {copiedBrief ? "Copied" : "Copy"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  triggerDownload(
                    `${slugify(briefTitle)}.md`,
                    briefMarkdown,
                    "text/markdown;charset=utf-8",
                  )
                }
              >
                <Download className="h-3 w-3" /> .md
              </Button>
              {onPinToMemory && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={async () => {
                    const firstParagraph = briefMarkdown
                      .replace(/^#.*$/gm, "")
                      .trim()
                      .split(/\n\n/)[0]
                      ?.slice(0, 360);
                    await onPinToMemory(firstParagraph || briefTitle, briefTitle);
                    setPinnedBrief(true);
                    setTimeout(() => setPinnedBrief(false), 2000);
                  }}
                >
                  {pinnedBrief ? <Check className="h-3 w-3 text-emerald-400" /> : <Pin className="h-3 w-3" />}
                  {pinnedBrief ? "Pinned" : "Pin"}
                </Button>
              )}
            </>
          )}

          {activeTab === "matrix" && matrix && (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  triggerDownload(
                    `${slugify(matrix.title)}.csv`,
                    matrixToCsv(matrix),
                    "text/csv;charset=utf-8",
                  )
                }
              >
                <Download className="h-3 w-3" /> CSV
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() =>
                  triggerDownload(
                    `${slugify(matrix.title)}.json`,
                    JSON.stringify(matrix, null, 2),
                    "application/json;charset=utf-8",
                  )
                }
              >
                <Download className="h-3 w-3" /> JSON
              </Button>
            </>
          )}

          {activeTab === "slides" && slideDeck && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                triggerDownload(
                  `${slugify(slideDeck.deckTitle)}-deck.html`,
                  slideDeckToStandaloneHtml(slideDeck),
                  "text/html;charset=utf-8",
                )
              }
            >
              <Download className="h-3 w-3" /> Export HTML / PDF
            </Button>
          )}
        </div>
      </div>

      {/* Canvas Body */}
      <div style={{ flex: 1, overflowY: "auto", padding: "20px 24px 36px" }}>
        {/* TAB 1: EXECUTIVE BRIEF WITH CLICKABLE INLINE CITATIONS */}
        {activeTab === "brief" && (
          <div style={{ maxWidth: 760, margin: "0 auto" }}>
            {!briefMarkdown ? (
              <div
                style={{
                  padding: "42px 24px",
                  borderRadius: "var(--wm-radius-md)",
                  border: "1px dashed var(--wm-line-strong)",
                  textAlign: "center",
                }}
              >
                <Sparkles size={20} color="var(--wm-accent)" style={{ marginBottom: 8 }} />
                <div style={{ fontSize: 15, fontWeight: 600, color: "var(--wm-ink)" }}>
                  Executive Brief will appear here
                </div>
                <div className="mono" style={{ fontSize: 12, color: "var(--wm-muted)", marginTop: 6 }}>
                  Once the agent finishes synthesizing S3 evidence, you can inspect citations and export here.
                </div>
              </div>
            ) : (
              <>
                <div className="prose">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    components={{
                      a: ({ href, children }) => {
                        const cit = findCitation(href);
                        if (!href || !cit) {
                          return <span>{children}</span>;
                        }
                        return (
                          <button
                            type="button"
                            onClick={() => onSelectCitation(cit)}
                            title={`Audit S3 source: ${cit.url}`}
                            className="wm-cite-link"
                          >
                            <span>{children}</span>
                            <sup className="wm-cite-sup">{cit.index}</sup>
                          </button>
                        );
                      },
                    }}
                  >
                    {briefMarkdown}
                  </ReactMarkdown>
                </div>

                {/* Footnote Citation Bar */}
                {citations.length > 0 && (
                  <div
                    style={{
                      marginTop: 26,
                      paddingTop: 16,
                      borderTop: "1px solid var(--wm-line)",
                    }}
                  >
                    <div className="mono" style={{ fontSize: 10.5, color: "var(--wm-muted)", marginBottom: 8 }}>
                      VERIFIED CITATION INDEX ({citations.length})
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {citations.map((c) => (
                        <button
                          key={c.url}
                          type="button"
                          onClick={() => onSelectCitation(c)}
                          className="mono"
                          style={{
                            display: "inline-flex",
                            alignItems: "center",
                            gap: 5,
                            padding: "4px 9px",
                            borderRadius: 6,
                            border: "1px solid var(--wm-line-strong)",
                            background: "var(--wm-panel)",
                            color: "var(--wm-text)",
                            fontSize: 11,
                            cursor: "pointer",
                          }}
                        >
                          <span style={{ color: "var(--wm-accent)", fontWeight: 700 }}>[{c.index}]</span>
                          <span>{c.host}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        )}

        {/* TAB 2: ELICIT-STYLE INTERACTIVE COMPARISON MATRIX */}
        {activeTab === "matrix" && (
          <div style={{ maxWidth: 960, margin: "0 auto" }}>
            {!matrix ? (
              <div
                style={{
                  padding: "42px 24px",
                  borderRadius: "var(--wm-radius-md)",
                  border: "1px dashed var(--wm-line-strong)",
                  textAlign: "center",
                }}
              >
                <Table2 size={22} color="var(--wm-ok)" style={{ marginBottom: 8 }} />
                <div style={{ fontSize: 15, fontWeight: 600, color: "var(--wm-ink)" }}>
                  No Comparison Matrix in this mission yet
                </div>
                <div style={{ fontSize: 13, color: "var(--wm-muted)", marginTop: 6, marginBottom: 16 }}>
                  Generate a structured, sortable, CSV-exportable comparison table backed by your S3 sources.
                </div>
                {onRequestDeliverable && (
                  <button
                    type="button"
                    disabled={isStreaming}
                    onClick={() => onRequestDeliverable("matrix")}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 7,
                      padding: "8px 16px",
                      borderRadius: 8,
                      border: "none",
                      background: "var(--wm-accent)",
                      color: "var(--wm-accent-ink)",
                      fontWeight: 650,
                      fontSize: 13,
                      cursor: isStreaming ? "not-allowed" : "pointer",
                      opacity: isStreaming ? 0.5 : 1,
                    }}
                  >
                    <Sparkles size={14} />
                    Generate Comparison Matrix
                  </button>
                )}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                  <div>
                    <h2 style={{ margin: 0, fontSize: 19, fontWeight: 600, letterSpacing: "-0.02em", color: "var(--wm-ink)" }}>
                      {matrix.title}
                    </h2>
                    <p style={{ margin: "4px 0 0", fontSize: 13, color: "var(--wm-muted)" }}>
                      {matrix.subtitle}
                    </p>
                  </div>
                  <div className="relative w-52">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={matrixFilter}
                      onChange={(e) => setMatrixFilter(e.target.value)}
                      placeholder="Filter rows or attributes…"
                      className="mono h-7 pl-8 text-[11.5px]"
                    />
                  </div>
                </div>

                {/* Sortable Matrix Table */}
                <div
                  style={{
                    overflowX: "auto",
                    borderRadius: "var(--wm-radius-md)",
                    border: "1px solid var(--wm-line-strong)",
                    background: "var(--wm-panel)",
                  }}
                >
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                    <thead>
                      <tr style={{ borderBottom: "1px solid var(--wm-line-strong)", background: "var(--wm-surface)" }}>
                        <th
                          style={{
                            textAlign: "left",
                            padding: "10px 12px",
                            position: "sticky",
                            left: 0,
                            background: "var(--wm-surface)",
                            zIndex: 2,
                            borderRight: "1px solid var(--wm-line)",
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => toggleSort("__entity")}
                            className="mono"
                            style={{
                              display: "inline-flex",
                              alignItems: "center",
                              gap: 4,
                              background: "transparent",
                              border: "none",
                              color: "var(--wm-muted)",
                              fontSize: 11,
                              cursor: "pointer",
                              padding: 0,
                            }}
                          >
                            ENTITY <ArrowUpDown size={11} />
                          </button>
                        </th>
                        {matrix.columns.map((col) => (
                          <th key={col.key} style={{ textAlign: "left", padding: "10px 12px" }}>
                            <button
                              type="button"
                              onClick={() => toggleSort(col.key)}
                              className="mono"
                              style={{
                                display: "inline-flex",
                                alignItems: "center",
                                gap: 4,
                                background: "transparent",
                                border: "none",
                                color: sortKey === col.key ? "var(--wm-accent)" : "var(--wm-muted)",
                                fontSize: 11,
                                cursor: "pointer",
                                padding: 0,
                              }}
                            >
                              {col.label.toUpperCase()} <ArrowUpDown size={11} />
                            </button>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {filteredMatrixRows.map((row) => (
                        <tr
                          key={row.entity}
                          style={{
                            borderTop: "1px solid var(--wm-line)",
                            background: row.highlight ? "rgba(52, 211, 153, 0.05)" : "transparent",
                          }}
                        >
                          <td
                            style={{
                              padding: "11px 12px",
                              verticalAlign: "top",
                              minWidth: 150,
                              position: "sticky",
                              left: 0,
                              background: row.highlight ? "#121b1a" : "var(--wm-panel)",
                              zIndex: 1,
                              borderRight: "1px solid var(--wm-line)",
                            }}
                          >
                            <div style={{ display: "flex", alignItems: "center", gap: 6, fontWeight: 650, color: "var(--wm-ink)" }}>
                              {row.highlight && <Star size={12} color="var(--wm-accent)" fill="var(--wm-accent)" />}
                              {row.entity}
                            </div>
                            {row.tagline && (
                              <div style={{ fontSize: 11, color: "var(--wm-muted)", marginTop: 2 }}>
                                {row.tagline}
                              </div>
                            )}
                          </td>
                          {matrix.columns.map((col) => {
                            const cell = row.cells[col.key];
                            const cit = findCitation(cell?.citationUrl);
                            const sentColor =
                              cell?.sentiment === "positive"
                                ? "var(--wm-ok)"
                                : cell?.sentiment === "caution"
                                  ? "var(--wm-accent)"
                                  : "var(--wm-text)";
                            return (
                              <td
                                key={col.key}
                                style={{
                                  padding: "11px 12px",
                                  verticalAlign: "top",
                                  color: sentColor,
                                  lineHeight: 1.45,
                                }}
                              >
                                <span>{cell?.value ?? "—"}</span>
                                {cit && (
                                  <button
                                    type="button"
                                    onClick={() => onSelectCitation(cit)}
                                    className="mono"
                                    title={`Audit source: ${cit.url}`}
                                    style={{
                                      marginLeft: 5,
                                      padding: "0 5px",
                                      borderRadius: 4,
                                      border: "1px solid rgba(96, 165, 250, 0.35)",
                                      background: "rgba(96, 165, 250, 0.1)",
                                      color: "var(--wm-wait)",
                                      fontSize: 10,
                                      cursor: "pointer",
                                    }}
                                  >
                                    [{cit.index}]
                                  </button>
                                )}
                              </td>
                            );
                          })}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Bottom Verdict Callout */}
                {matrix.verdict && (
                  <div
                    style={{
                      padding: "12px 15px",
                      borderRadius: "var(--wm-radius-sm)",
                      border: "1px solid rgba(245, 166, 35, 0.35)",
                      background: "rgba(245, 166, 35, 0.07)",
                      fontSize: 13.5,
                      lineHeight: 1.55,
                      color: "var(--wm-ink)",
                    }}
                  >
                    <span className="mono" style={{ fontSize: 10.5, color: "var(--wm-accent)", marginRight: 8, fontWeight: 700 }}>
                      DECISION RULE
                    </span>
                    {matrix.verdict}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* TAB 3: INTERACTIVE SLIDE DECK STAGE */}
        {activeTab === "slides" && (
          <div style={{ maxWidth: 880, margin: "0 auto" }}>
            {!slideDeck || !activeSlide ? (
              <div
                style={{
                  padding: "42px 24px",
                  borderRadius: "var(--wm-radius-md)",
                  border: "1px dashed var(--wm-line-strong)",
                  textAlign: "center",
                }}
              >
                <Presentation size={22} color="var(--wm-accent)" style={{ marginBottom: 8 }} />
                <div style={{ fontSize: 15, fontWeight: 600, color: "var(--wm-ink)" }}>
                  No Slide Deck generated yet
                </div>
                <div style={{ fontSize: 13, color: "var(--wm-muted)", marginTop: 6, marginBottom: 16 }}>
                  Turn this research brief into an executive presentation deck with 1-click HTML/PDF export.
                </div>
                {onRequestDeliverable && (
                  <button
                    type="button"
                    disabled={isStreaming}
                    onClick={() => onRequestDeliverable("slides")}
                    style={{
                      display: "inline-flex",
                      alignItems: "center",
                      gap: 7,
                      padding: "8px 16px",
                      borderRadius: 8,
                      border: "none",
                      background: "var(--wm-accent)",
                      color: "var(--wm-accent-ink)",
                      fontWeight: 650,
                      fontSize: 13,
                      cursor: isStreaming ? "not-allowed" : "pointer",
                      opacity: isStreaming ? 0.5 : 1,
                    }}
                  >
                    <Sparkles size={14} />
                    Generate Slide Deck
                  </button>
                )}
              </div>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
                {/* Slide Stage (16:9 Calm Obsidian Card) */}
                <div
                  style={{
                    minHeight: 390,
                    padding: "30px 34px",
                    borderRadius: "var(--wm-radius-lg)",
                    border: "1px solid var(--wm-line-strong)",
                    background:
                      "radial-gradient(540px 220px at 90% 0%, rgba(245,166,35,0.07), transparent 65%), var(--wm-panel)",
                    display: "flex",
                    flexDirection: "column",
                    justifyContent: "space-between",
                    gap: 20,
                  }}
                >
                  <div>
                    <div
                      className="mono"
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        alignItems: "center",
                        fontSize: 11,
                        color: "var(--wm-accent)",
                        letterSpacing: "0.08em",
                        marginBottom: 14,
                      }}
                    >
                      <span>{activeSlide.kicker}</span>
                      <span style={{ color: "var(--wm-muted)" }}>
                        SLIDE {slideIdx + 1} / {slideDeck.slides.length}
                      </span>
                    </div>

                    <h2
                      style={{
                        margin: "0 0 12px",
                        fontSize: activeSlide.layout === "cover" ? 30 : 24,
                        lineHeight: 1.2,
                        letterSpacing: "-0.03em",
                        color: "var(--wm-ink)",
                      }}
                    >
                      {activeSlide.title}
                    </h2>

                    {activeSlide.summary && (
                      <p style={{ margin: "0 0 18px", fontSize: 15, lineHeight: 1.6, color: "#c1c8d6", maxWidth: "66ch" }}>
                        {activeSlide.summary}
                      </p>
                    )}

                    {/* Metrics KPI Cards */}
                    {activeSlide.metrics && activeSlide.metrics.length > 0 && (
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))",
                          gap: 10,
                          marginBottom: 18,
                        }}
                      >
                        {activeSlide.metrics.map((m, idx) => (
                          <div
                            key={idx}
                            style={{
                              padding: "12px 14px",
                              borderRadius: 10,
                              border: "1px solid var(--wm-line-strong)",
                              background: "rgba(16, 19, 28, 0.85)",
                            }}
                          >
                            <div className="mono" style={{ fontSize: 10, color: "var(--wm-muted)", textTransform: "uppercase" }}>
                              {m.label}
                            </div>
                            <div className="mono" style={{ fontSize: 22, fontWeight: 700, color: "var(--wm-ok)", marginTop: 4 }}>
                              {m.value}
                            </div>
                            {m.note && (
                              <div style={{ fontSize: 11.5, color: "var(--wm-text)", marginTop: 3 }}>
                                {m.note}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Bullets */}
                    {activeSlide.bullets && activeSlide.bullets.length > 0 && (
                      <ul
                        style={{
                          margin: "0 0 16px",
                          paddingLeft: 20,
                          display: "flex",
                          flexDirection: "column",
                          gap: 9,
                          fontSize: 14.5,
                          lineHeight: 1.55,
                          color: "#dce1eb",
                        }}
                      >
                        {activeSlide.bullets.map((b, idx) => (
                          <li key={idx}>{b}</li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div>
                    {activeSlide.callout && (
                      <div
                        style={{
                          padding: "11px 14px",
                          borderRadius: 8,
                          border: "1px solid rgba(245, 166, 35, 0.35)",
                          background: "rgba(245, 166, 35, 0.09)",
                          color: "#fcd38a",
                          fontSize: 13,
                          lineHeight: 1.5,
                          marginBottom: activeSlide.citationUrls?.length ? 10 : 0,
                        }}
                      >
                        {activeSlide.callout}
                      </div>
                    )}

                    {activeSlide.citationUrls && activeSlide.citationUrls.length > 0 && (
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                        {activeSlide.citationUrls.map((u) => {
                          const cit = findCitation(u);
                          if (!cit) return null;
                          return (
                            <button
                              key={u}
                              type="button"
                              onClick={() => onSelectCitation(cit)}
                              className="mono"
                              style={{
                                padding: "2px 8px",
                                borderRadius: 999,
                                border: "1px solid var(--wm-line-strong)",
                                background: "rgba(255,255,255,0.04)",
                                color: "var(--wm-muted)",
                                fontSize: 10.5,
                                cursor: "pointer",
                              }}
                            >
                              [{cit.index}] {cit.host}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>

                {/* Slide Controls & Filmstrip Selector */}
                <div className="flex items-center justify-between gap-2.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={slideIdx === 0}
                    onClick={() => setSlideIdx((i) => Math.max(0, i - 1))}
                  >
                    <ChevronLeft className="h-3.5 w-3.5" /> Prev
                  </Button>

                  <div className="flex gap-1.5 overflow-x-auto py-0.5">
                    {slideDeck.slides.map((s, idx) => {
                      const active = idx === slideIdx;
                      return (
                        <Button
                          key={idx}
                          type="button"
                          variant="ghost"
                          size="sm"
                          data-active={active}
                          onClick={() => setSlideIdx(idx)}
                          className="max-w-[150px] truncate"
                        >
                          {idx + 1}. {s.kicker}
                        </Button>
                      );
                    })}
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={slideIdx >= slideDeck.slides.length - 1}
                    onClick={() => setSlideIdx((i) => Math.min(slideDeck.slides.length - 1, i + 1))}
                  >
                    Next <ChevronRight className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* TAB 4: S3 EVIDENCE BOARD */}
        {activeTab === "evidence" && (
          <div style={{ maxWidth: 920, margin: "0 auto" }}>
            <div className="mono" style={{ fontSize: 11, color: "var(--wm-muted)", marginBottom: 12 }}>
              S3 CONTENT-ADDRESSED EVIDENCE ({evidenceItems.length} CAPTURED SOURCES)
            </div>
            {evidenceItems.length === 0 ? (
              <div className="mono" style={{ fontSize: 12, color: "var(--wm-faint)" }}>
                No sources captured in S3 yet.
              </div>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(250px, 1fr))", gap: 12 }}>
                {evidenceItems.map((src, idx) => {
                  const visualUrl = src.artifacts?.visual
                    ? `/api/artifacts/${src.invocationId}/${src.artifacts.visual.sha256}`
                    : null;
                  const cit = findCitation(src.url) ?? {
                    index: idx + 1,
                    url: src.url,
                    host: hostFromUrl(src.url),
                    title: src.title || src.url,
                    source: src,
                  };
                  return (
                    <button
                      key={`${src.invocationId}-${src.url}`}
                      type="button"
                      onClick={() => onSelectCitation(cit)}
                      style={{
                        textAlign: "left",
                        padding: 0,
                        borderRadius: "var(--wm-radius-md)",
                        border: "1px solid var(--wm-line-strong)",
                        background: "var(--wm-panel)",
                        overflow: "hidden",
                        cursor: "pointer",
                        display: "flex",
                        flexDirection: "column",
                      }}
                    >
                      {visualUrl && (
                        /* eslint-disable-next-line @next/next/no-img-element */
                        <img
                          src={visualUrl}
                          alt={src.title || src.url}
                          style={{
                            width: "100%",
                            height: 112,
                            objectFit: "cover",
                            borderBottom: "1px solid var(--wm-line)",
                            display: "block",
                          }}
                        />
                      )}
                      <div style={{ padding: "10px 12px" }}>
                        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6, marginBottom: 4 }}>
                          <span className="mono" style={{ fontSize: 10.5, color: "var(--wm-accent)", fontWeight: 700 }}>
                            [{cit.index}] {cit.host}
                          </span>
                          <span className="mono" style={{ fontSize: 10, color: "var(--wm-ok)" }}>
                            {src.wordCount ? `${src.wordCount}w` : "S3"}
                          </span>
                        </div>
                        <div style={{ fontSize: 13, fontWeight: 600, color: "var(--wm-ink)", lineHeight: 1.35 }}>
                          {src.title || cit.host}
                        </div>
                        {src.artifacts?.markdown && (
                          <div className="mono" style={{ fontSize: 10, color: "var(--wm-faint)", marginTop: 6 }}>
                            sha256: {src.artifacts.markdown.sha256.slice(0, 12)}…
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
