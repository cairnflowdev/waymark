import crypto from "node:crypto";
import { TerminalError } from "@cairnflow/sdk";
import { getActiveLlmConfig } from "./llm-config.ts";
import { assertSafeHttpsUrl } from "./ssrf.ts";

const MAX_BODY_BYTES = 5 * 1024 * 1024; // 5 MiB cap
const FETCH_TIMEOUT_MS = 10_000;

export interface ExtractedDocument {
  readonly url: string;
  readonly hostname: string;
  readonly statusCode: number;
  readonly title: string;
  readonly excerpt: string;
  readonly markdown: string;
  readonly wordCount: number;
  readonly contentHash: string;
  readonly fetchedAtIso: string;
  readonly evidenceSvg: string;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)));
}

function escapeXml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function htmlToMarkdown(html: string, url: string): { title: string; markdown: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = decodeHtmlEntities((titleMatch?.[1] ?? new URL(url).hostname).trim())
    .replace(/\s+/g, " ")
    .slice(0, 140);

  let cleaned = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|iframe|nav|footer|header)[^>]*>[\s\S]*?<\/\1>/gi, " ");

  // Preserve basic structure
  cleaned = cleaned
    .replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, "\n# $1\n")
    .replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, "\n## $1\n")
    .replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, "\n### $1\n")
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, "\n- $1")
    .replace(/<(p|div|section|article|tr|br)[^>]*>/gi, "\n")
    .replace(/<pre[^>]*>([\s\S]*?)<\/pre>/gi, "\n```\n$1\n```\n")
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, "`$1`")
    .replace(/<[^>]+>/g, " ");

  const text = decodeHtmlEntities(cleaned)
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .filter((line) => line.length > 0)
    .join("\n\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

  const header = `# ${title}\n\n> Source: ${url}\n\n`;
  return {
    title,
    markdown: (header + text).slice(0, 48_000),
  };
}

function wrapLines(text: string, maxChars: number, maxLines: number): string[] {
  const words = text.replace(/\s+/g, " ").trim().split(" ");
  const lines: string[] = [];
  let current = "";
  for (const w of words) {
    if ((current + " " + w).trim().length > maxChars) {
      if (current) lines.push(current.trim());
      current = w;
      if (lines.length >= maxLines) break;
    } else {
      current = current ? `${current} ${w}` : w;
    }
  }
  if (current && lines.length < maxLines) lines.push(current.trim());
  return lines;
}

function buildEvidenceSvg(doc: {
  hostname: string;
  url: string;
  title: string;
  excerpt: string;
  statusCode: number;
  wordCount: number;
  contentHash: string;
  fetchedAtIso: string;
}): string {
  const titleLines = wrapLines(doc.title, 48, 2);
  const excerptLines = wrapLines(doc.excerpt, 64, 5);
  const shortUrl = doc.url.length > 68 ? `${doc.url.slice(0, 65)}...` : doc.url;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="720" height="400" viewBox="0 0 720 400">
  <rect width="720" height="400" rx="12" fill="#0e1013" stroke="#24272e" stroke-width="1.5"/>
  <rect x="0" y="0" width="720" height="44" rx="12" fill="#131519"/>
  <rect x="0" y="32" width="720" height="12" fill="#131519"/>
  <line x1="0" y1="44" x2="720" y2="44" stroke="#1c1f24" stroke-width="1"/>
  <circle cx="22" cy="22" r="5" fill="#3fcf8e"/>
  <text x="38" y="26" fill="#ecedef" font-family="ui-monospace, Menlo, monospace" font-size="12" font-weight="600">${escapeXml(doc.hostname)}</text>
  <rect x="576" y="11" width="126" height="22" rx="6" fill="#182720" stroke="#3fcf8e" stroke-opacity="0.4"/>
  <text x="639" y="26" text-anchor="middle" fill="#3fcf8e" font-family="ui-monospace, Menlo, monospace" font-size="11">HTTP ${doc.statusCode} · CAPTURED</text>

  <text x="28" y="76" fill="#f2a93b" font-family="ui-monospace, Menlo, monospace" font-size="11" letter-spacing="0.06em">WAYMARK EVIDENCE SNAPSHOT</text>
  ${titleLines
    .map(
      (line, i) =>
        `<text x="28" y="${108 + i * 28}" fill="#ecedef" font-family="system-ui, -apple-system, sans-serif" font-size="21" font-weight="600">${escapeXml(line)}</text>`,
    )
    .join("\n  ")}
  <text x="28" y="162" fill="#8a8f98" font-family="ui-monospace, Menlo, monospace" font-size="11">${escapeXml(shortUrl)}</text>

  <rect x="28" y="182" width="664" height="146" rx="8" fill="#0b0c0e" stroke="#1c1f24"/>
  ${excerptLines
    .map(
      (line, i) =>
        `<text x="44" y="${210 + i * 22}" fill="#a3a8b0" font-family="system-ui, -apple-system, sans-serif" font-size="13">${escapeXml(line)}</text>`,
    )
    .join("\n  ")}

  <line x1="28" y1="350" x2="692" y2="350" stroke="#1c1f24"/>
  <text x="28" y="374" fill="#8a8f98" font-family="ui-monospace, Menlo, monospace" font-size="11">sha256: ${doc.contentHash.slice(0, 16)}… · ${doc.wordCount} words</text>
  <text x="692" y="374" text-anchor="end" fill="#6b717a" font-family="ui-monospace, Menlo, monospace" font-size="11">${escapeXml(doc.fetchedAtIso)}</text>
</svg>`;
}

async function fetchWithZaiReader(
  url: string,
): Promise<{ title: string; markdown: string } | null> {
  const active = getActiveLlmConfig();
  if (!active.apiKey || !/api\.z\.ai/i.test(active.baseUrl)) return null;
  try {
    const base = active.baseUrl.replace(/\/+$/, "");
    const res = await fetch(`${base}/reader`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${active.apiKey}`,
      },
      body: JSON.stringify({
        url,
        return_format: "markdown",
        retain_images: false,
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      reader_result?: { title?: string; content?: string; url?: string };
    };
    const content = data.reader_result?.content?.trim();
    if (!content || content.length < 40) return null;
    const title = (data.reader_result?.title || new URL(url).hostname).trim().slice(0, 140);
    const header = `# ${title}\n\n> Source: ${url}\n\n`;
    return {
      title,
      markdown: (header + content).slice(0, 48_000),
    };
  } catch {
    return null;
  }
}

export async function fetchAndExtractUrl(rawUrl: string): Promise<ExtractedDocument> {
  const safeUrl = await assertSafeHttpsUrl(rawUrl);

  let currentUrl = safeUrl;
  let response: Response | null = null;
  for (let hops = 0; hops < 4; hops++) {
    const res = await fetch(currentUrl, {
      method: "GET",
      redirect: "manual",
      headers: {
        "user-agent": "WaymarkResearchBot/0.1 (+https://cairnflow.dev)",
        accept: "text/html,text/markdown,text/plain,application/json;q=0.9,*/*;q=0.5",
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });

    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get("location");
      if (!location) {
        throw new TerminalError(`Redirect without location header from ${currentUrl.href}`, 400);
      }
      const nextUrl = new URL(location, currentUrl).href;
      currentUrl = await assertSafeHttpsUrl(nextUrl);
      continue;
    }

    response = res;
    break;
  }

  if (!response) {
    throw new TerminalError(`Too many redirects for ${rawUrl}`, 400);
  }

  let effectiveStatus = response.status;
  let parsed: { title: string; markdown: string } | null = null;

  if (response.status === 403) {
    // Retry via Z.ai Web Reader for JS/anti-bot gated public docs (after SSRF check passed)
    parsed = await fetchWithZaiReader(currentUrl.href);
    if (parsed) {
      effectiveStatus = 200;
    }
  }

  if (!parsed) {
    if (response.status === 404 || response.status === 403 || response.status === 410 || response.status === 400) {
      throw new TerminalError(`Source returned HTTP ${response.status} for ${currentUrl.href}`, response.status);
    }
    if (!response.ok) {
      throw new Error(`Transient HTTP ${response.status} fetching ${currentUrl.href}`);
    }

    const contentType = response.headers.get("content-type") ?? "text/plain";
    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > MAX_BODY_BYTES) {
            reader.cancel().catch(() => {});
            throw new TerminalError(`Source exceeds 5 MiB safety limit (${currentUrl.href})`, 413);
          }
          chunks.push(value);
        }
      }
    }

    const rawText = Buffer.concat(chunks).toString("utf8");
    const isHtml = contentType.includes("html") || /^\s*<!doctype html|<html/i.test(rawText);

    parsed = isHtml
      ? htmlToMarkdown(rawText, currentUrl.href)
      : {
          title: currentUrl.pathname.split("/").filter(Boolean).pop() || currentUrl.hostname,
          markdown: `# ${currentUrl.hostname}\n\n> Source: ${currentUrl.href}\n\n${rawText.slice(0, 48_000)}`,
        };

    // Upgrade thin JS-rendered SPA pages via Z.ai Web Reader when available
    if (isHtml && parsed.markdown.split(/\s+/).filter(Boolean).length < 120) {
      const zaiParsed = await fetchWithZaiReader(currentUrl.href);
      if (zaiParsed && zaiParsed.markdown.length > parsed.markdown.length) {
        parsed = zaiParsed;
      }
    }
  }

  const plainExcerpt = parsed.markdown
    .replace(/^#+\s*/gm, "")
    .replace(/^>\s*Source:.*$/gm, "")
    .replace(/[`*_]/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 3200);

  const wordCount = parsed.markdown.split(/\s+/).filter(Boolean).length;
  const contentHash = crypto.createHash("sha256").update(parsed.markdown).digest("hex");
  const fetchedAtIso = new Date().toISOString();

  const evidenceSvg = buildEvidenceSvg({
    hostname: currentUrl.hostname,
    url: currentUrl.href,
    title: parsed.title,
    excerpt: plainExcerpt.slice(0, 420),
    statusCode: effectiveStatus,
    wordCount,
    contentHash,
    fetchedAtIso,
  });

  return {
    url: currentUrl.href,
    hostname: currentUrl.hostname,
    statusCode: effectiveStatus,
    title: parsed.title,
    excerpt: plainExcerpt,
    markdown: parsed.markdown,
    wordCount,
    contentHash,
    fetchedAtIso,
    evidenceSvg,
  };
}
