export interface ExtractedSource {
  ok: boolean;
  url: string;
  invocationId: string;
  title?: string;
  excerpt?: string;
  wordCount?: number;
  contentHash?: string;
  fetchedAtIso?: string;
  error?: string;
  artifacts?: {
    markdown?: { sha256: string; size: number; contentType: string };
    visual?: { sha256: string; size: number; contentType: string };
  };
}

export interface ComparisonMatrixColumn {
  key: string;
  label: string;
  kind?: "text" | "metric" | "badge";
}

export interface ComparisonMatrixCell {
  value: string;
  sentiment?: "positive" | "neutral" | "caution";
  citationUrl?: string;
}

export interface ComparisonMatrixRow {
  entity: string;
  tagline?: string;
  highlight?: boolean;
  cells: Record<string, ComparisonMatrixCell>;
}

export interface ComparisonMatrixData {
  title: string;
  subtitle: string;
  columns: ComparisonMatrixColumn[];
  rows: ComparisonMatrixRow[];
  verdict: string;
}

export interface SlideMetric {
  label: string;
  value: string;
  note?: string;
}

export interface SlideItem {
  layout: "cover" | "verdict" | "metrics" | "comparison" | "bullets" | "risks";
  kicker: string;
  title: string;
  summary?: string;
  bullets?: string[];
  metrics?: SlideMetric[];
  callout?: string;
  citationUrls?: string[];
}

export interface SlideDeckData {
  deckTitle: string;
  subtitle: string;
  slides: SlideItem[];
}

export interface CitationEntry {
  index: number;
  url: string;
  host: string;
  title: string;
  source?: ExtractedSource;
}

export function normalizeUrlKey(url: string): string {
  try {
    const u = new URL(url.trim());
    return `${u.hostname.replace(/^www\./, "").toLowerCase()}${u.pathname.replace(/\/+$/, "")}`;
  } catch {
    return url.trim().toLowerCase().replace(/\/+$/, "");
  }
}

export function hostFromUrl(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Export Comparison Matrix to RFC-4180 CSV */
export function matrixToCsv(matrix: ComparisonMatrixData): string {
  const esc = (v: string) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const header = ["Entity", "Tagline", ...matrix.columns.map((c) => c.label)];
  const lines = [header.map(esc).join(",")];
  for (const row of matrix.rows) {
    const cells = matrix.columns.map((c) => row.cells[c.key]?.value ?? "—");
    lines.push([row.entity, row.tagline ?? "", ...cells].map(esc).join(","));
  }
  return lines.join("\n");
}

function escapeHtml(input: string): string {
  return String(input ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** Export Slide Deck as a self-contained dark Night Trail HTML presentation (printable to PDF) */
export function slideDeckToStandaloneHtml(deck: SlideDeckData): string {
  const slideSections = deck.slides
    .map((s, idx) => {
      const metricsHtml =
        s.metrics && s.metrics.length > 0
          ? `<div class="metrics">${s.metrics
              .map(
                (m) =>
                  `<div class="metric"><div class="m-label">${escapeHtml(m.label)}</div><div class="m-val">${escapeHtml(m.value)}</div>${m.note ? `<div class="m-note">${escapeHtml(m.note)}</div>` : ""}</div>`,
              )
              .join("")}</div>`
          : "";

      const bulletsHtml =
        s.bullets && s.bullets.length > 0
          ? `<ul class="bullets">${s.bullets.map((b) => `<li>${escapeHtml(b)}</li>`).join("")}</ul>`
          : "";

      const calloutHtml = s.callout
        ? `<div class="callout">${escapeHtml(s.callout)}</div>`
        : "";

      return `<section class="slide">
        <div class="meta"><span>${escapeHtml(s.kicker)}</span><span>${idx + 1} / ${deck.slides.length}</span></div>
        <h1>${escapeHtml(s.title)}</h1>
        ${s.summary ? `<p class="summary">${escapeHtml(s.summary)}</p>` : ""}
        ${metricsHtml}
        ${bulletsHtml}
        ${calloutHtml}
      </section>`;
    })
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${escapeHtml(deck.deckTitle)} — Waymark Deck</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif; background: #07080b; color: #f4f6f9; }
  .slide { min-height: 100vh; padding: 64px 80px; display: flex; flex-direction: column; justify-content: center; border-bottom: 1px solid #1e2330; page-break-after: always; }
  .meta { display: flex; justify-content: space-between; font-family: ui-monospace, monospace; font-size: 13px; color: #f5a623; letter-spacing: 0.08em; text-transform: uppercase; margin-bottom: 24px; }
  h1 { font-size: 44px; line-height: 1.15; letter-spacing: -0.03em; margin: 0 0 18px; max-width: 24ch; }
  .summary { font-size: 20px; line-height: 1.55; color: #b5bcc9; max-width: 66ch; margin: 0 0 28px; }
  .metrics { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 16px; margin-bottom: 24px; }
  .metric { background: #10131c; border: 1px solid #242a3a; border-radius: 12px; padding: 18px 20px; }
  .m-label { font-family: ui-monospace, monospace; font-size: 11px; color: #8c95a6; text-transform: uppercase; }
  .m-val { font-size: 28px; font-weight: 700; color: #34d399; margin-top: 6px; }
  .m-note { font-size: 13px; color: #9aa2b1; margin-top: 4px; }
  .bullets { margin: 0 0 24px; padding-left: 22px; font-size: 19px; line-height: 1.65; color: #d8dde7; max-width: 68ch; }
  .bullets li { margin-bottom: 10px; }
  .callout { background: rgba(245, 166, 35, 0.1); border: 1px solid rgba(245, 166, 35, 0.35); color: #fcd38a; border-radius: 10px; padding: 16px 20px; font-size: 16px; line-height: 1.5; max-width: 68ch; }
  @media print { .slide { min-height: 0; height: 100vh; } }
</style>
</head>
<body>
${slideSections}
</body>
</html>`;
}
