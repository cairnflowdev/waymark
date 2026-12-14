import { NextRequest, NextResponse } from "next/server";
import { getCairnConfig } from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function proxyToAgent(
  method: "GET" | "POST" | "DELETE",
  bodyText?: string,
): Promise<NextResponse> {
  const cfg = getCairnConfig();
  try {
    const res = await fetch(`${cfg.agentSettingsUrl}/internal/llm-settings`, {
      method,
      headers: {
        ...(cfg.invokeKey ? { Authorization: `Bearer ${cfg.invokeKey}` } : {}),
        ...(bodyText !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(bodyText !== undefined ? { body: bodyText } : {}),
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    const text = await res.text();
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { error: text || `Upstream HTTP ${res.status}` };
    }
    return NextResponse.json(payload, {
      status: res.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error:
          err instanceof Error
            ? `Agent settings server unreachable (${err.message}). Make sure pnpm dev:agent is running.`
            : "Agent settings server unreachable.",
      },
      { status: 502 },
    );
  }
}

export async function GET() {
  return proxyToAgent("GET");
}

export async function POST(req: NextRequest) {
  const bodyText = await req.text();
  return proxyToAgent("POST", bodyText);
}

export async function DELETE() {
  return proxyToAgent("DELETE");
}
