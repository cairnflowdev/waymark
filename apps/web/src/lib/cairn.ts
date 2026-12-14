import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

// Load monorepo root .env and .env.cairn dynamically on the server (never exposed to browser)
function findRepoRoot(): string {
  const candidates = [
    path.resolve(process.cwd(), "../.."),
    process.cwd(),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
      return dir;
    }
  }
  return process.cwd();
}

function readEnvFile(filePath: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!fs.existsSync(filePath)) return out;
  for (const raw of fs.readFileSync(filePath, "utf8").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    out[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return out;
}

export interface ServerCairnConfig {
  readonly nodeUrls: ReadonlyArray<{ id: string; url: string; container: string }>;
  readonly adminKey: string;
  readonly invokeKey: string;
  readonly viewKey: string;
  readonly identityKid: string;
  readonly clusterSecret: string;
  readonly chaosMode: string;
  readonly chaosCooldownSec: number;
  readonly appUrl: string;
  readonly agentSettingsUrl: string;
}

export function getCairnConfig(): ServerCairnConfig {
  const root = findRepoRoot();
  const fileEnv = {
    ...readEnvFile(path.join(root, ".env")),
    ...readEnvFile(path.join(root, ".env.cairn")),
  };
  const get = (k: string, fallback = "") => process.env[k] || fileEnv[k] || fallback;

  const nodeA = get("CAIRNFLOW_NODE_A_URL", "http://127.0.0.1:8080");
  const nodeB = get("CAIRNFLOW_NODE_B_URL", "http://127.0.0.1:8090");
  const adminKey = get(
    "CAIRNFLOW_ADMIN_KEY",
    "cf_local_waymark_cluster_admin_key_change_in_prod_0123456789",
  );
  const invokeKey = get("CAIRN_INVOKE_KEY", "") || adminKey;
  const viewKey = get("CAIRN_VIEW_KEY", "") || adminKey;
  const identityKid = get("CAIRN_IDENTITY_KID", "");
  const clusterSecret = get(
    "CAIRNFLOW_CLUSTER_SECRET",
    "waymark_local_cluster_secret_must_be_at_least_32_bytes_long_01",
  );

  return {
    nodeUrls: [
      { id: "node-a", url: nodeA, container: "cairnflow-node-a" },
      { id: "node-b", url: nodeB, container: "cairnflow-node-b" },
    ],
    adminKey,
    invokeKey,
    viewKey,
    identityKid,
    clusterSecret,
    chaosMode: get("CHAOS_MODE", "docker"),
    chaosCooldownSec: Number(get("CHAOS_COOLDOWN_SECONDS", "45")),
    appUrl: get("NEXT_PUBLIC_APP_URL", "http://localhost:3000"),
    agentSettingsUrl:
      get("AGENT_SETTINGS_URL", "") ||
      `http://127.0.0.1:${get("AGENT_SETTINGS_PORT", "9081")}`,
  };
}

/** Map internal Docker leader addresses (e.g. cairnflow-node-b:8080) to reachable host URLs. */
export function resolveLeaderBaseUrl(leaderHint: string | null | undefined): string | null {
  if (!leaderHint) return null;
  const cfg = getCairnConfig();
  const lower = leaderHint.toLowerCase();
  if (lower.includes("node-a") || lower.includes("127.0.0.1:8080")) {
    return cfg.nodeUrls[0].url;
  }
  if (lower.includes("node-b") || lower.includes("127.0.0.1:8090")) {
    return cfg.nodeUrls[1].url;
  }
  if (lower.startsWith("http://") || lower.startsWith("https://")) {
    return leaderHint.replace(/\/+$/, "");
  }
  return `http://${leaderHint}`;
}

export interface NodeHealth {
  readonly id: string;
  readonly container: string;
  readonly url: string;
  readonly healthy: boolean;
  readonly latencyMs: number | null;
}

export async function checkNodesHealth(): Promise<NodeHealth[]> {
  const cfg = getCairnConfig();
  return Promise.all(
    cfg.nodeUrls.map(async (node) => {
      const start = Date.now();
      try {
        const res = await fetch(`${node.url}/health`, {
          cache: "no-store",
          signal: AbortSignal.timeout(1500),
        });
        return {
          id: node.id,
          container: node.container,
          url: node.url,
          healthy: res.ok,
          latencyMs: res.ok ? Date.now() - start : null,
        };
      } catch {
        return {
          id: node.id,
          container: node.container,
          url: node.url,
          healthy: false,
          latencyMs: null,
        };
      }
    }),
  );
}

/**
 * Fetches a Cairnflow path across available nodes, automatically failing over when a node is
 * killed (`ECONNREFUSED`) or returns `503` with a `leader` hint.
 */
export async function fetchCairnResilient(
  routePath: string,
  opts: {
    method?: string;
    headers?: Record<string, string>;
    body?: string | ArrayBuffer;
    role?: "invoke" | "view" | "admin";
    timeoutMs?: number;
    signal?: AbortSignal;
    stream?: boolean;
  } = {},
): Promise<{ response: Response; nodeUrl: string }> {
  const cfg = getCairnConfig();
  const token =
    opts.role === "admin"
      ? cfg.adminKey
      : opts.role === "view"
        ? cfg.viewKey
        : cfg.invokeKey;

  const baseHeaders: Record<string, string> = {
    authorization: `Bearer ${token}`,
    "x-cairn-forward": "leader",
    ...(opts.headers ?? {}),
  };

  const candidates = cfg.nodeUrls.map((n) => n.url);
  let lastErr: unknown = null;
  let lastRes: { response: Response; nodeUrl: string } | null = null;

  for (let attempt = 0; attempt < 4; attempt++) {
    const targetBase = candidates[attempt % candidates.length];
    try {
      const res = await fetch(`${targetBase}${routePath}`, {
        method: opts.method ?? "GET",
        headers: baseHeaders,
        body: opts.body,
        cache: "no-store",
        signal:
          opts.signal ??
          (opts.stream ? undefined : AbortSignal.timeout(opts.timeoutMs ?? 12_000)),
      });

      if (res.status === 503) {
        let leaderUrl: string | null = null;
        try {
          const cloned = res.clone();
          const data = (await cloned.json()) as { leader?: string };
          leaderUrl = resolveLeaderBaseUrl(data.leader);
        } catch {
          // ignore parse errors
        }
        lastRes = { response: res, nodeUrl: targetBase };
        if (leaderUrl && !candidates.includes(leaderUrl)) {
          candidates.unshift(leaderUrl);
        } else if (leaderUrl) {
          // Retry immediately at hinted leader
          const direct = await fetch(`${leaderUrl}${routePath}`, {
            method: opts.method ?? "GET",
            headers: baseHeaders,
            body: opts.body,
            cache: "no-store",
            signal:
              opts.signal ??
              (opts.stream ? undefined : AbortSignal.timeout(opts.timeoutMs ?? 12_000)),
          });
          if (direct.status !== 503) {
            return { response: direct, nodeUrl: leaderUrl };
          }
          lastRes = { response: direct, nodeUrl: leaderUrl };
        }
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }

      return { response: res, nodeUrl: targetBase };
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 150));
    }
  }

  if (lastRes) return lastRes;
  throw lastErr instanceof Error ? lastErr : new Error("All Cairnflow nodes are unreachable");
}

export interface SqlQueryResult {
  readonly columns: Array<{ name: string; type: string }>;
  readonly rows: unknown[][];
  readonly partial: boolean;
  readonly warnings: string[];
  readonly read: number;
  readonly ms: number;
}

export async function runCairnSql(
  sql: string,
  params: unknown[] = [],
  timeoutMs = 5000,
): Promise<SqlQueryResult> {
  const { response } = await fetchCairnResilient("/query", {
    method: "POST",
    role: "view",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      sql,
      params,
      allow_partial: true,
      timeout_ms: timeoutMs,
    }),
    timeoutMs: timeoutMs + 2000,
  });

  if (!response.ok) {
    const txt = await response.text();
    throw new Error(`POST /query failed (${response.status}): ${txt}`);
  }
  return (await response.json()) as SqlQueryResult;
}

export function rowsToObjects(result: SqlQueryResult): Array<Record<string, unknown>> {
  return result.rows.map((row) => {
    const obj: Record<string, unknown> = {};
    for (let i = 0; i < result.columns.length; i++) {
      obj[result.columns[i].name] = row[i];
    }
    return obj;
  });
}

// === Short-lived HMAC approval token (for Copy approve cURL) ===
export function signApprovalToken(chatId: string, approvalId: string, ttlSec = 1800): string {
  const cfg = getCairnConfig();
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  const payload = Buffer.from(JSON.stringify({ chatId, approvalId, exp })).toString("base64url");
  const sig = crypto
    .createHmac("sha256", cfg.clusterSecret)
    .update(payload)
    .digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyApprovalToken(
  token: string,
): { chatId: string; approvalId: string; exp: number } | null {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  const cfg = getCairnConfig();
  const expected = crypto
    .createHmac("sha256", cfg.clusterSecret)
    .update(payload)
    .digest("base64url");
  if (sig.length !== expected.length) return null;
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      chatId?: string;
      approvalId?: string;
      exp?: number;
    };
    if (
      typeof parsed.chatId !== "string" ||
      typeof parsed.approvalId !== "string" ||
      typeof parsed.exp !== "number"
    ) {
      return null;
    }
    if (parsed.exp < Math.floor(Date.now() / 1000)) return null;
    return { chatId: parsed.chatId, approvalId: parsed.approvalId, exp: parsed.exp };
  } catch {
    return null;
  }
}

// === Shared in-process Chaos State (cooldown & last real SIGKILL telemetry) ===
export interface KillEvent {
  readonly killedNode: string;
  readonly containerName: string;
  readonly range: number;
  readonly oldTerm: number;
  readonly killedAtMs: number;
  readonly autoRestartAfterSec: number;
  readonly chatId?: string;
}

const globalForChaos = globalThis as unknown as {
  __waymarkChaos?: {
    lastKillAtMs: number;
    lastKillEvent: KillEvent | null;
    totalKills: number;
  };
};

export function getChaosState() {
  if (!globalForChaos.__waymarkChaos) {
    globalForChaos.__waymarkChaos = {
      lastKillAtMs: 0,
      lastKillEvent: null,
      totalKills: 0,
    };
  }
  return globalForChaos.__waymarkChaos;
}
