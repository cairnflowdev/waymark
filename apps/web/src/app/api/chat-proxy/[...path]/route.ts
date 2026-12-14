import crypto from "node:crypto";
import { createChatProxy } from "@cairnflow/sdk/proxy";
import { getCairnConfig } from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function visitorLimitKey(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const ua = req.headers.get("user-agent") || "ua";
  return crypto.createHash("sha256").update(`${fwd}|${ua}`).digest("hex").slice(0, 12);
}

let cachedProxy: ((req: Request) => Promise<Response>) | null = null;
let cachedKey = "";

function getProxy() {
  const cfg = getCairnConfig();
  if (!cachedProxy || cachedKey !== cfg.invokeKey) {
    cachedKey = cfg.invokeKey;
    cachedProxy = createChatProxy({
      urls: cfg.nodeUrls.map((n) => n.url),
      apiKey: cfg.invokeKey,
      service: "ResearchChat",
      scope: "sandbox",
      basePath: "/api/chat-proxy",
      limitKey: (req, ctx) => (ctx.route === "send" ? visitorLimitKey(req) : undefined),
    });
  }
  return cachedProxy;
}

export async function GET(req: Request) {
  return getProxy()(req);
}

export async function POST(req: Request) {
  return getProxy()(req);
}
