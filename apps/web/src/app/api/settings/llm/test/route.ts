import { NextRequest, NextResponse } from "next/server";
import { getCairnConfig } from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const cfg = getCairnConfig();
  try {
    const bodyText = await req.text();
    const res = await fetch(`${cfg.agentSettingsUrl}/internal/llm-settings/test`, {
      method: "POST",
      headers: {
        ...(cfg.invokeKey ? { Authorization: `Bearer ${cfg.invokeKey}` } : {}),
        "Content-Type": "application/json",
      },
      body: bodyText || "{}",
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
    const text = await res.text();
    let payload: unknown;
    try {
      payload = JSON.parse(text);
    } catch {
      payload = { ok: false, error: text || `Upstream HTTP ${res.status}` };
    }
    return NextResponse.json(payload, {
      status: res.status,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        latencyMs: 0,
        status: 502,
        error:
          err instanceof Error
            ? `Agent settings server unreachable (${err.message}).`
            : "Agent settings server unreachable.",
      },
      { status: 502 },
    );
  }
}
