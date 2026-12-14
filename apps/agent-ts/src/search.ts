import { getActiveLlmConfig } from "./llm-config.ts";

export interface SearchHit {
  readonly title: string;
  readonly url: string;
  readonly snippet: string;
}

const CURATED_FALLBACKS: Array<{ match: RegExp; hits: SearchHit[] }> = [
  {
    match: /slatedb|rocksdb|lsm/i,
    hits: [
      {
        title: "SlateDB — Cloud-Native Embedded Storage Engine Built on Object Storage",
        url: "https://slatedb.io/",
        snippet: "SlateDB is an embedded LSM-tree storage engine built directly on object storage (S3, GCS, Azure Blob) with zero local disk requirement.",
      },
      {
        title: "SlateDB GitHub Repository",
        url: "https://github.com/slatedb/slatedb",
        snippet: "Open-source Rust LSM storage engine storing SSTs and WAL on S3-compatible object storage.",
      },
      {
        title: "RocksDB — A Persistent Key-Value Store for Fast Storage",
        url: "https://rocksdb.org/",
        snippet: "High-performance embedded key-value store optimized for fast local SSD/NVMe storage with configurable compaction.",
      },
      {
        title: "RocksDB GitHub Repository",
        url: "https://github.com/facebook/rocksdb",
        snippet: "C++ library providing an embeddable, persistent key-value store for fast local storage.",
      },
    ],
  },
  {
    match: /tigris|cloudflare r2|s3 express|object storage|wal/i,
    hits: [
      {
        title: "Cloudflare R2 Storage Documentation",
        url: "https://developers.cloudflare.com/r2/",
        snippet: "Zero-egress S3-compatible object storage with conditional operations and global distribution.",
      },
      {
        title: "Tigris Data — Globally Distributed S3-Compatible Object Storage",
        url: "https://www.tigrisdata.com/docs/overview/",
        snippet: "Low-latency multi-region S3-compatible object storage designed for Fly.io and latency-sensitive workloads.",
      },
      {
        title: "Amazon S3 Express One Zone Documentation",
        url: "https://docs.aws.amazon.com/AmazonS3/latest/userguide/s3-express-one-zone.html",
        snippet: "Single-digit millisecond S3 directory buckets designed for high-frequency PUT/GET workloads.",
      },
    ],
  },
  {
    match: /cairnflow|durable execution|self-host|github/i,
    hits: [
      {
        title: "Cairnflow Documentation",
        url: "https://cairnflow.dev/docs",
        snippet: "Diskless durable execution engine built on object storage with virtual objects, workflows, AI SDK support, and built-in SQL.",
      },
      {
        title: "Cairnflow GitHub Repository",
        url: "https://github.com/cairnflowdev/cairnflow",
        snippet: "Open-source durable execution engine storing journals, state, schedules, and artifacts in one S3 bucket.",
      },
    ],
  },
];

function stripTags(s: string): string {
  return s
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

async function searchZai(query: string, maxResults: number, signal?: AbortSignal): Promise<SearchHit[]> {
  const active = getActiveLlmConfig();
  const base = active.baseUrl.replace(/\/+$/, "");
  const endpoint = `${base}/web_search`;
  const res = await fetch(endpoint, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "accept-language": "en-US,en",
      authorization: `Bearer ${active.apiKey}`,
    },
    body: JSON.stringify({
      search_engine: "search-prime",
      search_query: query,
      count: Math.max(1, Math.min(maxResults, 10)),
    }),
    signal: signal ?? AbortSignal.timeout(12_000),
  });
  if (!res.ok) throw new Error(`Z.ai web_search HTTP ${res.status}`);
  const data = (await res.json()) as {
    search_result?: Array<{
      title?: string;
      link?: string;
      content?: string;
      publish_date?: string;
      media?: string;
    }>;
  };
  return (data.search_result ?? [])
    .filter((r) => typeof r.link === "string" && r.link.startsWith("https://"))
    .slice(0, maxResults)
    .map((r) => {
      const meta = [r.media, r.publish_date].filter(Boolean).join(" · ");
      const rawSnippet = (r.content ?? "").replace(/\s+/g, " ").trim();
      const snippet = (meta ? `[${meta}] ${rawSnippet}` : rawSnippet).slice(0, 320);
      return {
        title: (r.title ?? r.link!).trim(),
        url: r.link!,
        snippet,
      };
    });
}

async function searchTavily(query: string, maxResults: number, signal?: AbortSignal): Promise<SearchHit[]> {
  const active = getActiveLlmConfig();
  const res = await fetch("https://api.tavily.com/search", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      api_key: active.tavilyApiKey,
      query,
      max_results: maxResults,
      search_depth: "basic",
    }),
    signal: signal ?? AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new Error(`Tavily HTTP ${res.status}`);
  const data = (await res.json()) as {
    results?: Array<{ title?: string; url?: string; content?: string }>;
  };
  return (data.results ?? [])
    .filter((r) => typeof r.url === "string" && r.url.startsWith("https://"))
    .slice(0, maxResults)
    .map((r) => ({
      title: r.title ?? r.url!,
      url: r.url!,
      snippet: (r.content ?? "").slice(0, 260),
    }));
}

async function searchDuckDuckGoHtml(
  query: string,
  maxResults: number,
  signal?: AbortSignal,
): Promise<SearchHit[]> {
  const url = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: {
      "user-agent":
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36",
      accept: "text/html",
    },
    signal: signal ?? AbortSignal.timeout(8_000),
  });
  if (!res.ok) return [];
  const html = await res.text();
  const hits: SearchHit[] = [];

  const linkRegex = /<a[^>]+class="result__a"[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/gi;
  const snippetRegex = /<a[^>]+class="result__snippet"[^>]*>([\s\S]*?)<\/a>/gi;
  const snippets = [...html.matchAll(snippetRegex)].map((m) => stripTags(m[1]));

  let idx = 0;
  for (const m of html.matchAll(linkRegex)) {
    let href = m[1];
    const uddg = href.match(/uddg=([^&]+)/);
    if (uddg) {
      try {
        href = decodeURIComponent(uddg[1]);
      } catch {
        // ignore
      }
    }
    if (href.startsWith("https://")) {
      hits.push({
        title: stripTags(m[2]),
        url: href,
        snippet: snippets[idx] ?? "",
      });
    }
    idx++;
    if (hits.length >= maxResults) break;
  }
  return hits;
}

export async function runWebSearch(
  query: string,
  maxResults = 4,
  signal?: AbortSignal,
): Promise<{ provider: string; hits: SearchHit[] }> {
  const clamped = Math.max(1, Math.min(maxResults, 6));

  const active = getActiveLlmConfig();
  if (active.tavilyApiKey) {
    try {
      const hits = await searchTavily(query, clamped, signal);
      if (hits.length > 0) return { provider: "tavily", hits };
    } catch {
      // fall through
    }
  }

  if (active.apiKey && /api\.z\.ai/i.test(active.baseUrl)) {
    try {
      const hits = await searchZai(query, clamped, signal);
      if (hits.length > 0) return { provider: "zai-search-prime", hits };
    } catch {
      // fall through
    }
  }

  try {
    const hits = await searchDuckDuckGoHtml(query, clamped, signal);
    if (hits.length > 0) return { provider: "duckduckgo", hits };
  } catch {
    // fall through
  }

  for (const entry of CURATED_FALLBACKS) {
    if (entry.match.test(query)) {
      return { provider: "curated-docs", hits: entry.hits.slice(0, clamped) };
    }
  }

  return {
    provider: "curated-docs",
    hits: CURATED_FALLBACKS[0].hits.slice(0, clamped),
  };
}
