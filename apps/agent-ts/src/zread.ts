import { getActiveLlmConfig } from "./llm-config.ts";

const ZREAD_MCP_URL = "https://api.z.ai/api/mcp/zread/mcp";
const MAX_CONTENT_CHARS = 12_000;

export type ZreadAction = "search_doc" | "get_repo_structure" | "read_file";

export interface ZreadRequest {
  readonly repoName: string;
  readonly action: ZreadAction;
  readonly query?: string;
  readonly filePath?: string;
  readonly dirPath?: string;
  readonly language?: "en" | "zh";
}

export interface ZreadResult {
  readonly ok: boolean;
  readonly provider: "zai-zread-mcp";
  readonly repoName: string;
  readonly action: ZreadAction;
  readonly content: string;
  readonly error?: string;
}

let cachedSessionId: string | null = null;
let rpcCounter = 1;

export function normalizeGithubRepoName(raw: string): string | null {
  const trimmed = raw.trim().replace(/\.git$/i, "");
  const urlMatch = trimmed.match(/github\.com\/([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+)/i);
  const candidate = urlMatch ? urlMatch[1] : trimmed.replace(/^\/+|\/+$/g, "");
  const parts = candidate.split("/").filter(Boolean);
  if (parts.length < 2) return null;
  const repo = `${parts[0]}/${parts[1]}`;
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repo) ? repo : null;
}

function parseMcpBody(raw: string): Record<string, unknown> {
  const lines = raw.split("\n");
  for (const line of lines) {
    if (line.startsWith("data:")) {
      const payload = line.slice(5).trim();
      if (payload) {
        return JSON.parse(payload) as Record<string, unknown>;
      }
    }
  }
  return JSON.parse(raw) as Record<string, unknown>;
}

async function postMcp(
  method: string,
  params: Record<string, unknown>,
  sessionId: string | null,
  signal?: AbortSignal,
): Promise<{ status: number; sessionId: string | null; data: Record<string, unknown> }> {
  const active = getActiveLlmConfig();
  const headers: Record<string, string> = {
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    authorization: `Bearer ${active.apiKey}`,
  };
  if (sessionId) {
    headers["Mcp-Session-Id"] = sessionId;
  }

  const res = await fetch(ZREAD_MCP_URL, {
    method: "POST",
    headers,
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: rpcCounter++,
      method,
      params,
    }),
    signal: signal ?? AbortSignal.timeout(18_000),
  });

  const nextSid = res.headers.get("mcp-session-id") ?? res.headers.get("Mcp-Session-Id") ?? sessionId;
  const raw = await res.text();
  if (!res.ok) {
    throw new Error(`Zread MCP HTTP ${res.status}: ${raw.slice(0, 200)}`);
  }
  return { status: res.status, sessionId: nextSid, data: parseMcpBody(raw) };
}

async function ensureSession(signal?: AbortSignal, forceRefresh = false): Promise<string> {
  if (cachedSessionId && !forceRefresh) return cachedSessionId;
  const init = await postMcp(
    "initialize",
    {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "waymark", version: "0.1.0" },
    },
    null,
    signal,
  );
  if (!init.sessionId) {
    throw new Error("Zread MCP did not return Mcp-Session-Id");
  }
  cachedSessionId = init.sessionId;
  return cachedSessionId;
}

export async function inspectGithubRepo(
  req: ZreadRequest,
  signal?: AbortSignal,
): Promise<ZreadResult> {
  const repoName = normalizeGithubRepoName(req.repoName);
  if (!repoName) {
    return {
      ok: false,
      provider: "zai-zread-mcp",
      repoName: req.repoName,
      action: req.action,
      content: "",
      error: `Invalid GitHub repo name "${req.repoName}". Expected "owner/repo" (e.g. "slatedb/slatedb").`,
    };
  }

  const active = getActiveLlmConfig();
  if (!active.apiKey || !/api\.z\.ai/i.test(active.baseUrl)) {
    return {
      ok: false,
      provider: "zai-zread-mcp",
      repoName,
      action: req.action,
      content: "",
      error: "Z.ai API key is not configured for Zread MCP.",
    };
  }

  const args: Record<string, unknown> = { repo_name: repoName };
  if (req.action === "search_doc") {
    args.query = (req.query ?? "").trim() || "architecture overview";
    args.language = req.language ?? "en";
  } else if (req.action === "read_file") {
    const cleanPath = (req.filePath ?? "").trim().replace(/^\/+/, "");
    if (!cleanPath) {
      return {
        ok: false,
        provider: "zai-zread-mcp",
        repoName,
        action: req.action,
        content: "",
        error: "filePath is required when action is read_file (e.g. \"README.md\").",
      };
    }
    args.file_path = cleanPath;
  } else if (req.action === "get_repo_structure") {
    const cleanDir = (req.dirPath ?? "").trim();
    if (cleanDir && cleanDir !== "/") {
      args.dir_path = cleanDir;
    }
  }

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const sid = await ensureSession(signal, attempt > 0);
      const res = await postMcp(
        "tools/call",
        { name: req.action, arguments: args },
        sid,
        signal,
      );
      const result = (res.data.result ?? {}) as {
        isError?: boolean;
        content?: Array<{ type?: string; text?: string }>;
      };
      const rawText = (result.content ?? [])
        .map((c) => (typeof c.text === "string" ? c.text : ""))
        .filter(Boolean)
        .join("\n")
        .trim();

      if (result.isError) {
        if (attempt === 0 && /session|expired|500/i.test(rawText)) {
          cachedSessionId = null;
          continue;
        }
        return {
          ok: false,
          provider: "zai-zread-mcp",
          repoName,
          action: req.action,
          content: "",
          error: rawText.slice(0, 400) || "Zread MCP returned an error",
        };
      }

      // Unwrap JSON-quoted string payloads if returned wrapped in quotes
      let text = rawText;
      if (text.startsWith('"') && text.endsWith('"')) {
        try {
          const parsed = JSON.parse(text);
          if (typeof parsed === "string") text = parsed;
        } catch {
          // keep raw text
        }
      }

      return {
        ok: true,
        provider: "zai-zread-mcp",
        repoName,
        action: req.action,
        content: text.slice(0, MAX_CONTENT_CHARS),
      };
    } catch (err) {
      if (attempt === 0) {
        cachedSessionId = null;
        continue;
      }
      return {
        ok: false,
        provider: "zai-zread-mcp",
        repoName,
        action: req.action,
        content: "",
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }

  return {
    ok: false,
    provider: "zai-zread-mcp",
    repoName,
    action: req.action,
    content: "",
    error: "Zread MCP request failed after retry",
  };
}
