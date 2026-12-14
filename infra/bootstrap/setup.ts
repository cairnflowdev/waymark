import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "../..");

function loadEnvFile(filePath: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!fs.existsSync(filePath)) return out;
  for (const raw of fs.readFileSync(filePath, "utf8").split("\n")) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const idx = line.indexOf("=");
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim();
    const val = line.slice(idx + 1).trim();
    out[key] = val;
  }
  return out;
}

const fileEnv = {
  ...loadEnvFile(path.join(ROOT, ".env")),
  ...loadEnvFile(path.join(ROOT, ".env.cairn")),
};

const env = (k: string, fallback = ""): string => process.env[k] ?? fileEnv[k] ?? fallback;

const NODE_A = env("CAIRNFLOW_NODE_A_URL", "http://127.0.0.1:8080");
const NODE_B = env("CAIRNFLOW_NODE_B_URL", "http://127.0.0.1:8090");
const ADMIN_KEY = env(
  "CAIRNFLOW_ADMIN_KEY",
  "cf_local_waymark_cluster_admin_key_change_in_prod_0123456789",
);
const AGENT_URI = env("AGENT_REGISTER_URI", "http://host.docker.internal:9080");
const WEB_CAIRN_URI = env("WEB_CAIRN_REGISTER_URI", "http://host.docker.internal:3000/api/cairn");

async function waitHealth(name: string, baseUrl: string, timeoutMs = 45_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/health`, { signal: AbortSignal.timeout(2000) });
      if (res.ok) {
        console.log(`✓ ${name} healthy (${baseUrl})`);
        return;
      }
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 750));
  }
  throw new Error(`Timed out waiting for ${name} at ${baseUrl}/health`);
}

async function cairnFetch(
  baseUrl: string,
  route: string,
  opts: { method?: string; body?: unknown; key?: string } = {},
) {
  const headers: Record<string, string> = {
    authorization: `Bearer ${opts.key ?? ADMIN_KEY}`,
    "x-cairn-forward": "leader",
  };
  let body: string | undefined;
  if (opts.body !== undefined) {
    headers["content-type"] = "application/json";
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`${baseUrl}${route}`, {
    method: opts.method ?? "GET",
    headers,
    body,
    signal: AbortSignal.timeout(15_000),
  });
  const text = await res.text();
  let json: unknown = text;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // keep raw text
  }
  return { ok: res.ok, status: res.status, json, text };
}

async function ensureRule(rule: {
  pattern: string;
  concurrency?: number;
  rate?: number;
  burst?: number;
  description: string;
}) {
  const res = await cairnFetch(NODE_A, "/rules", { method: "POST", body: rule });
  if (!res.ok) {
    throw new Error(`Failed to set rule ${rule.pattern}: HTTP ${res.status} ${res.text}`);
  }
  console.log(`✓ Rule '${rule.pattern}' configured (concurrency=${rule.concurrency}, rate=${rule.rate})`);
}

async function main() {
  console.log("Waymark Bootstrap — configuring Cairnflow 2-node cluster...");
  await waitHealth("cairnflow-node-a", NODE_A);
  await waitHealth("cairnflow-node-b", NODE_B);

  // 1. Verify cluster topology
  const cluster = await cairnFetch(NODE_A, "/cluster");
  if (!cluster.ok) {
    throw new Error(`GET /cluster failed: ${cluster.status} ${cluster.text}`);
  }
  const ranges = (cluster.json as { ranges?: Array<{ range: number; leader: string; term: number }> })
    ?.ranges ?? [];
  console.log(
    `✓ Cluster online: ${ranges.length} ranges (${ranges.map((r) => `r${r.range}:${r.leader}@t${r.term}`).join(", ")})`,
  );

  // 2. Provision scoped keys (invoke & view/admin) if not already saved in .env.cairn
  let invokeKey = fileEnv.CAIRN_INVOKE_KEY || "";
  let viewKey = fileEnv.CAIRN_VIEW_KEY || "";
  let identityKid = fileEnv.CAIRN_IDENTITY_KID || "";

  if (!invokeKey) {
    const res = await cairnFetch(NODE_A, "/admin/keys", {
      method: "POST",
      body: { tenant: "default", role: "invoke" },
    });
    if (res.ok && typeof (res.json as { secret?: string })?.secret === "string") {
      invokeKey = (res.json as { secret: string }).secret;
      console.log("✓ Provisioned least-privilege 'invoke' key");
    } else {
      console.warn(`! Could not mint invoke key (${res.status}), falling back to admin key`);
      invokeKey = ADMIN_KEY;
    }
  } else {
    console.log("✓ Reusing existing 'invoke' key from .env.cairn");
  }

  if (!viewKey) {
    const res = await cairnFetch(NODE_A, "/admin/keys", {
      method: "POST",
      body: { tenant: "default", role: "view" },
    });
    if (res.ok && typeof (res.json as { secret?: string })?.secret === "string") {
      viewKey = (res.json as { secret: string }).secret;
      console.log("✓ Provisioned least-privilege 'view' key");
    } else {
      console.log(
        `! 'view' key role returned HTTP ${res.status} (${res.text.slice(0, 120)}); provisioning 'admin' key for SQL /query`,
      );
      const adminRes = await cairnFetch(NODE_A, "/admin/keys", {
        method: "POST",
        body: { tenant: "default", role: "admin" },
      });
      viewKey =
        adminRes.ok && typeof (adminRes.json as { secret?: string })?.secret === "string"
          ? (adminRes.json as { secret: string }).secret
          : ADMIN_KEY;
    }
  } else {
    console.log("✓ Reusing existing 'view' key from .env.cairn");
  }

  // Fetch public identity key for request verification
  const idRes = await cairnFetch(NODE_A, "/identity");
  if (idRes.ok) {
    const keys = (idRes.json as { keys?: Array<{ kid: string; active: boolean }> })?.keys ?? [];
    const active = keys.find((k) => k.active) ?? keys[0];
    if (active?.kid) {
      identityKid = active.kid;
      console.log(`✓ Cluster identity signing active: ${identityKid}`);
    }
  }

  const envCairnPath = path.join(ROOT, ".env.cairn");
  fs.writeFileSync(
    envCairnPath,
    [
      "# Auto-generated by `pnpm bootstrap` (gitignored)",
      `CAIRN_INVOKE_KEY=${invokeKey}`,
      `CAIRN_VIEW_KEY=${viewKey}`,
      `CAIRN_IDENTITY_KID=${identityKid}`,
      "",
    ].join("\n"),
    "utf8",
  );
  console.log(`✓ Saved scoped keys to ${path.relative(ROOT, envCairnPath)}`);

  // 3. Configure Cairnflow Flow Control rules (sandbox & crawl fan-out)
  await ensureRule({
    pattern: "sandbox",
    concurrency: 4,
    rate: 40,
    burst: 80,
    description: "Waymark public sandbox global concurrency & CU cap",
  });
  await ensureRule({
    pattern: "sandbox/*",
    concurrency: 1,
    rate: 15,
    burst: 30,
    description: "Waymark per-visitor sandbox concurrency cap",
  });
  await ensureRule({
    pattern: "crawl",
    concurrency: 6,
    rate: 30,
    burst: 60,
    description: "Waymark bounded parallel source-extraction fan-out",
  });

  // 4. Register apps/agent-ts (BIDI_STREAM) and apps/web fetchHandler (REQUEST_RESPONSE)
  const skipDeploy = process.argv.includes("--no-deploy");
  if (!skipDeploy) {
    for (const target of [
      { label: "agent-ts", uri: AGENT_URI, transport: "declared" as const },
      { label: "web-serverless (fetchHandler)", uri: WEB_CAIRN_URI, transport: "declared" as const },
    ]) {
      const dep = await cairnFetch(NODE_A, "/deployments", {
        method: "POST",
        body: { uri: target.uri, transport: target.transport },
      });
      if (dep.ok) {
        const info = dep.json as { id?: string; protocolMode?: string };
        console.log(
          `✓ Registered ${target.label}: ${info.id ?? "ok"} (${info.protocolMode ?? "declared"}) -> ${target.uri}`,
        );
      } else {
        console.warn(
          `! Could not register ${target.label} at ${target.uri} (HTTP ${dep.status}): ${dep.text.slice(0, 200)}`,
        );
      }
    }
    const svcs = await cairnFetch(NODE_A, "/services");
    if (svcs.ok) {
      const list = (svcs.json as Array<{ name: string; ty: string; deployment: string }>) ?? [];
      console.log(
        `✓ Active services (${list.length}): ${list.map((s) => `${s.name}(${s.ty})`).join(", ")}`,
      );
    }

    // 5. Provision Scoped Durable Queues (v0.1.0-beta.1) after target services are registered
    const dlqRes = await cairnFetch(NODE_A, "/scope/crawl/queues/source-fetch-dlq", {
      method: "PUT",
      body: {
        target: { service: "CrawlMonitor", handler: "inspectDeadLetter", key: "global" },
        paused: true,
      },
    });
    if (!dlqRes.ok) {
      console.warn(`! Failed to provision source-fetch-dlq (HTTP ${dlqRes.status}): ${dlqRes.text}`);
    } else {
      console.log("✓ Durable Queue 'crawl/source-fetch-dlq' provisioned (paused for inspection)");
    }

    const qRes = await cairnFetch(NODE_A, "/scope/crawl/queues/source-fetch", {
      method: "PUT",
      body: {
        target: { service: "SourceExtractor", handler: "extractQueued" },
        maxInFlight: 6,
        ratePerSec: 4,
        burst: 8,
        deadLetterQueue: "source-fetch-dlq",
        onFailure: { service: "CrawlMonitor", handler: "onSourceFailed", key: "global" },
      },
    });
    if (!qRes.ok) {
      console.warn(`! Failed to provision source-fetch (HTTP ${qRes.status}): ${qRes.text}`);
    } else {
      console.log("✓ Durable Queue 'crawl/source-fetch' provisioned (maxInFlight=6, ratePerSec=4, DLQ+onFailure)");
    }
  }

  console.log("\nWaymark bootstrap complete.");
}

main().catch((err) => {
  console.error("Bootstrap failed:", err);
  process.exit(1);
});
