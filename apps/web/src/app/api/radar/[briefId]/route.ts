import { fetchCairnResilient } from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ briefId: string }> },
) {
  const { briefId } = await context.params;
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(briefId)) {
    return Response.json({ error: "Invalid briefId" }, { status: 400 });
  }

  const scheduleName = `radar-${briefId.replace(/[^A-Za-z0-9._-]/g, "-")}`.slice(0, 120);

  const [summaryRes, schedRes] = await Promise.all([
    fetchCairnResilient(`/invoke/BriefRadar/getSummary?key=${encodeURIComponent(briefId)}`, {
      method: "POST",
      role: "invoke",
      headers: { "content-type": "application/json" },
      body: "{}",
      timeoutMs: 8000,
    }).catch(() => null),
    fetchCairnResilient(`/schedules/${encodeURIComponent(scheduleName)}`, {
      method: "GET",
      role: "invoke",
      timeoutMs: 5000,
    }).catch(() => null),
  ]);

  let summary: unknown = null;
  if (summaryRes?.response.ok) {
    const raw = (await summaryRes.response.json()) as { output?: string };
    summary = raw.output ? JSON.parse(raw.output) : null;
  }

  let schedule: unknown = null;
  if (schedRes?.response.ok) {
    schedule = await schedRes.response.json();
  }

  return Response.json({ briefId, scheduleName, summary, schedule });
}
