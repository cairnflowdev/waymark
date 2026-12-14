import http from "node:http";
import { configureArtifacts, serve } from "@cairnflow/sdk";
import { config } from "./env.ts";
import {
  getPublicLlmSettings,
  resetRuntimeLlmSettings,
  testLlmConnection,
  updateRuntimeLlmSettings,
  type UpdateLlmSettingsInput,
} from "./llm-config.ts";
import { briefDirectory, briefRadar, publicBriefs, workspaceQuota } from "./phase2-services.ts";
import { crawlMonitor, researchChat, sourceExtractor } from "./services.ts";
import { specialistAgent } from "./specialist-agent.ts";
import { playbookLibrary, sessionSources, workspaceMemory } from "./workspace-objects.ts";

if (!config.llmApiKey) {
  console.warn(
    "[agent-ts] WARNING: LLM_API_KEY is unset. Configure it in .env or via the Settings modal in Waymark.",
  );
}

if (config.cairnInvokeKey) {
  configureArtifacts({
    baseUrl: config.cairnNodeUrl,
    headers: {
      authorization: `Bearer ${config.cairnInvokeKey}`,
      "x-cairn-forward": "leader",
    },
  });
}

function sendJson(res: http.ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(body);
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 64 * 1024) throw new Error("Request body too large");
    chunks.push(buf);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  if (!text) return {};
  return JSON.parse(text) as Record<string, unknown>;
}

// Local-only ephemeral settings control server (127.0.0.1 only, bearer-authenticated by Next.js BFF).
// Keeps BYOK LLM keys strictly in server process memory — NEVER in Cairnflow journals or S3.
const settingsServer = http.createServer(async (req, res) => {
  const auth = req.headers.authorization ?? "";
  const expectedToken = config.cairnInvokeKey;
  if (expectedToken && auth !== `Bearer ${expectedToken}`) {
    sendJson(res, 401, { error: "Unauthorized" });
    return;
  }

  const pathname = (req.url ?? "/").split("?")[0];
  try {
    if (pathname === "/internal/llm-settings" && req.method === "GET") {
      sendJson(res, 200, getPublicLlmSettings());
      return;
    }
    if (pathname === "/internal/llm-settings" && req.method === "POST") {
      const body = (await readJsonBody(req)) as UpdateLlmSettingsInput;
      const updated = updateRuntimeLlmSettings(body);
      sendJson(res, 200, updated);
      return;
    }
    if (pathname === "/internal/llm-settings" && req.method === "DELETE") {
      sendJson(res, 200, resetRuntimeLlmSettings());
      return;
    }
    if (pathname === "/internal/llm-settings/test" && req.method === "POST") {
      const body = (await readJsonBody(req)) as UpdateLlmSettingsInput;
      const result = await testLlmConnection(body);
      sendJson(res, 200, result);
      return;
    }
    sendJson(res, 404, { error: "Not found" });
  } catch (err) {
    sendJson(res, 400, { error: err instanceof Error ? err.message : String(err) });
  }
});

settingsServer.listen(config.settingsPort, "127.0.0.1", () => {
  console.log(`[agent-ts] Ephemeral LLM settings server listening at http://127.0.0.1:${config.settingsPort}`);
});

const endpoint = await serve({
  services: [
    researchChat,
    specialistAgent,
    sessionSources,
    playbookLibrary,
    workspaceMemory,
    sourceExtractor,
    crawlMonitor,
    briefRadar,
    workspaceQuota,
    publicBriefs,
    briefDirectory,
  ],
  port: config.port,
  hostname: "0.0.0.0",
  protocolMode: "BIDI_STREAM",
  ...(config.cairnIdentityKid ? { identityKeys: [config.cairnIdentityKid] } : {}),
});

const initialLlm = getPublicLlmSettings();
console.log(
  `[agent-ts] Waymark Cairnflow endpoint listening at ${endpoint.url} (mode=BIDI_STREAM, services=11, provider=${initialLlm.providerId}, model=${initialLlm.model}, identity=${config.cairnIdentityKid ? "verified" : "open-dev"})`,
);
