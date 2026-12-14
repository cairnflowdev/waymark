"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { Activity, ArrowLeft, ExternalLink, FileText, Image as ImageIcon, Layers, Sparkles } from "lucide-react";

interface BriefData {
  brief: {
    slug: string;
    version: number;
    title: string;
    summary: string;
    markdown: string;
    chatId: string;
    invocationId: string;
    killCount: number;
    radarSchedule?: string;
    publishedAtIso: string;
    artifacts: Array<{
      invocationId: string;
      url: string;
      title: string;
      markdown?: { sha256: string; size: number; contentType: string };
      visual?: { sha256: string; size: number; contentType: string };
    }>;
  };
  revisions: Array<{ version: number; publishedAtIso: string }>;
  trace: {
    invocationId: string;
    journal: Array<{ index: number; name: string; payload_len: number; entry_lite: string | null }>;
    spans: Array<{
      span_id: string;
      name: string;
      status: string | null;
      input_tokens: number | null;
      output_tokens: number | null;
      step: number | null;
    }>;
  };
}

export function BriefPageClient({ slug }: { slug: string }) {
  const [data, setData] = useState<BriefData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"report" | "evidence" | "trace">("report");

  useEffect(() => {
    fetch(`/api/briefs/${encodeURIComponent(slug)}`, { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) {
          const j = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(j.error || `HTTP ${res.status}`);
        }
        return (await res.json()) as BriefData;
      })
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load brief"));
  }, [slug]);

  if (error) {
    return (
      <div style={{ minHeight: "100vh", padding: 48, textAlign: "center" }}>
        <div className="mono" style={{ color: "var(--wm-fail)", marginBottom: 16 }}>
          {error}
        </div>
        <Link href="/" style={{ color: "var(--wm-accent)" }}>
          ← Return to Waymark Trailhead
        </Link>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="mono" style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--wm-muted)" }}>
        Loading immutable brief from PublicBriefs/{slug} (S3)…
      </div>
    );
  }

  const { brief, trace } = data;
  const totalIn = trace.spans.reduce((s, x) => s + (x.input_tokens ?? 0), 0);
  const totalOut = trace.spans.reduce((s, x) => s + (x.output_tokens ?? 0), 0);

  return (
    <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column" }}>
      <header
        style={{
          height: 54,
          borderBottom: "1px solid var(--wm-line)",
          background: "var(--wm-panel)",
          padding: "0 24px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Link href="/" style={{ display: "inline-flex", alignItems: "center", gap: 6, color: "var(--wm-muted)", fontSize: 13 }}>
            <ArrowLeft size={14} />
            <span style={{ fontWeight: 600, color: "var(--wm-ink)" }}>WAYMARK</span>
          </Link>
          <span className="mono" style={{ fontSize: 11.5, color: "var(--wm-muted)" }}>
            Published Brief · Verified on Cairnflow
          </span>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <Link href="/ops" className="mono" style={{ fontSize: 12, color: "var(--wm-muted)" }}>
            Ops &amp; SQL
          </Link>
          <Link
            href="/"
            style={{
              padding: "6px 12px",
              borderRadius: 6,
              background: "var(--wm-accent)",
              color: "var(--wm-accent-ink)",
              fontWeight: 600,
              fontSize: 12.5,
            }}
          >
            Start your own
          </Link>
        </div>
      </header>

      <main style={{ maxWidth: 880, width: "100%", margin: "0 auto", padding: "36px 24px 64px" }}>
        {/* Meta pills */}
        <div className="mono" style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 14 }}>
          <span className="badge badge-ok">PUBLISHED · v{brief.version}</span>
          {brief.radarSchedule && <span className="badge badge-wait">LIVING RADAR · {brief.radarSchedule}</span>}
          <span className="badge badge-accent">{brief.artifacts.length} S3 sources</span>
          <span className="badge badge-replay">{brief.killCount} kill-9 survived</span>
          <span className="badge">0 databases</span>
        </div>

        <h1 style={{ fontSize: "clamp(1.6rem, 3vw, 2.2rem)", letterSpacing: "-0.03em", margin: "0 0 10px" }}>
          {brief.title}
        </h1>
        <div className="mono" style={{ fontSize: 12, color: "var(--wm-muted)", marginBottom: 24 }}>
          Published {new Date(brief.publishedAtIso).toLocaleString()} · {totalIn.toLocaleString()} in /{" "}
          {totalOut.toLocaleString()} out tokens · {trace.journal.length} journal entries
        </div>

        {/* Tabs */}
        <div
          style={{
            display: "flex",
            gap: 4,
            borderBottom: "1px solid var(--wm-line-strong)",
            marginBottom: 24,
          }}
        >
          {(
            [
              { id: "report", label: "Report", icon: FileText },
              { id: "evidence", label: `Evidence Gallery (${brief.artifacts.length})`, icon: ImageIcon },
              { id: "trace", label: `✦ Cairnflow Journal & Trace (${trace.journal.length})`, icon: Activity },
            ] as const
          ).map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className="mono"
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 6,
                  padding: "10px 14px",
                  background: "transparent",
                  border: "none",
                  borderBottom: active ? "2px solid var(--wm-accent)" : "2px solid transparent",
                  color: active ? "var(--wm-ink)" : "var(--wm-muted)",
                  fontSize: 12.5,
                  fontWeight: active ? 600 : 500,
                  cursor: "pointer",
                }}
              >
                <Icon size={13} />
                {t.label}
              </button>
            );
          })}
        </div>

        {tab === "report" && (
          <article className="prose" style={{ maxWidth: "100%" }}>
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{brief.markdown}</ReactMarkdown>
          </article>
        )}

        {tab === "evidence" && (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(260px, 1fr))", gap: 14 }}>
            {brief.artifacts.map((art, i) => (
              <div
                key={i}
                style={{
                  borderRadius: 10,
                  border: "1px solid var(--wm-line-strong)",
                  background: "var(--wm-panel)",
                  overflow: "hidden",
                }}
              >
                {art.visual && (
                  /* eslint-disable-next-line @next/next/no-img-element */
                  <img
                    src={`/api/artifacts/${art.invocationId}/${art.visual.sha256}`}
                    alt={art.title}
                    style={{ width: "100%", height: 150, objectFit: "cover", display: "block" }}
                  />
                )}
                <div style={{ padding: 12 }}>
                  <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 6 }}>{art.title}</div>
                  <div className="mono" style={{ display: "flex", gap: 10, fontSize: 11.5 }}>
                    {art.markdown && (
                      <a
                        href={`/api/artifacts/${art.invocationId}/${art.markdown.sha256}`}
                        target="_blank"
                        rel="noreferrer"
                        style={{ color: "var(--wm-wait)" }}
                      >
                        Markdown artifact
                      </a>
                    )}
                    <a
                      href={art.url}
                      target="_blank"
                      rel="noreferrer"
                      style={{ color: "var(--wm-accent)", display: "inline-flex", alignItems: "center", gap: 4 }}
                    >
                      Source <ExternalLink size={11} />
                    </a>
                  </div>
                </div>
              </div>
            ))}
            {brief.artifacts.length === 0 && (
              <div className="mono" style={{ color: "var(--wm-muted)", fontSize: 12.5 }}>
                No external source artifacts attached to this brief.
              </div>
            )}
          </div>
        )}

        {tab === "trace" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
            <div className="mono" style={{ fontSize: 12, color: "var(--wm-muted)" }}>
              Invocation ID: <span style={{ color: "var(--wm-ink)" }}>{trace.invocationId || "n/a"}</span>
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 8 }}>
              {trace.spans
                .filter((s) => s.name.startsWith("llm ") || s.name.startsWith("tool "))
                .map((sp) => (
                  <div
                    key={sp.span_id}
                    className="mono"
                    style={{
                      padding: 10,
                      borderRadius: 6,
                      border: "1px solid var(--wm-line-strong)",
                      background: "var(--wm-panel)",
                      fontSize: 11.5,
                    }}
                  >
                    <div style={{ color: sp.name.startsWith("llm ") ? "var(--wm-accent)" : "var(--wm-ok)", fontWeight: 600 }}>
                      {sp.name}
                    </div>
                    <div style={{ color: "var(--wm-muted)", marginTop: 4, fontSize: 10.5 }}>
                      step #{sp.step ?? 0} · {sp.status ?? "ok"}
                      {sp.input_tokens ? ` · ${sp.input_tokens}/${sp.output_tokens} tok` : ""}
                    </div>
                  </div>
                ))}
            </div>
            <div
              style={{
                border: "1px solid var(--wm-line-strong)",
                borderRadius: 8,
                overflow: "hidden",
                background: "var(--wm-panel)",
              }}
            >
              {trace.journal.map((j, i) => (
                <div
                  key={j.index}
                  className="mono"
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    padding: "6px 12px",
                    borderTop: i === 0 ? "none" : "1px solid var(--wm-line)",
                    fontSize: 11.5,
                  }}
                >
                  <span>
                    <span style={{ color: "var(--wm-faint)" }}>#{j.index}</span>{" "}
                    <span style={{ color: "var(--wm-ink)" }}>{j.name}</span>
                  </span>
                  <span style={{ color: "var(--wm-muted)" }}>{j.payload_len} B</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Footer proof callout */}
        <div
          style={{
            marginTop: 42,
            padding: 18,
            borderRadius: 10,
            border: "1px solid var(--wm-line-strong)",
            background: "var(--wm-panel)",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 12,
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <Layers size={18} color="var(--wm-accent)" />
            <div style={{ fontSize: 13.5, color: "var(--wm-text)" }}>
              Generated &amp; published with <strong style={{ color: "var(--wm-ink)" }}>0 databases</strong> on Cairnflow Virtual Objects + S3.
            </div>
          </div>
          <div className="mono" style={{ display: "flex", gap: 12, fontSize: 12 }}>
            <Link href={`/w/${brief.chatId}`} style={{ color: "var(--wm-wait)" }}>
              Open original studio →
            </Link>
            <Link href="/ops" style={{ color: "var(--wm-accent)", display: "inline-flex", alignItems: "center", gap: 4 }}>
              <Sparkles size={12} /> Inspect /ops →
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
