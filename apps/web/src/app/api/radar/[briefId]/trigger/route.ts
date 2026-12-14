import { fetchCairnResilient } from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(
  req: Request,
  context: { params: Promise<{ briefId: string }> },
) {
  const { briefId } = await context.params;
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(briefId)) {
    return Response.json({ error: "Invalid briefId" }, { status: 400 });
  }

  let body: { simulateChange?: boolean } = {};
  try {
    body = (await req.json()) as { simulateChange?: boolean };
  } catch {
    // optional
  }

  const scheduleName = `radar-${briefId.replace(/[^A-Za-z0-9._-]/g, "-")}`.slice(0, 120);

  if (body.simulateChange) {
    // Direct durable fire-and-forget tick with simulateChange: true to test diff + 24h sleep approval race immediately
    const { response } = await fetchCairnResilient(
      `/invoke/BriefRadar/tick/send?key=${encodeURIComponent(briefId)}`,
      {
        method: "POST",
        role: "invoke",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: "manual-drill", simulateChange: true }),
      },
    );
    const text = await response.text();
    return new Response(text, { status: response.status, headers: { "content-type": "application/json" } });
  }

  // Real Cairnflow server-side schedule trigger (`POST /schedules/{name}/trigger`)
  const { response } = await fetchCairnResilient(
    `/schedules/${encodeURIComponent(scheduleName)}/trigger`,
    {
      method: "POST",
      role: "invoke",
      headers: { "content-type": "application/json" },
      body: "{}",
    },
  );
  const text = await response.text();
  return new Response(text, { status: response.status, headers: { "content-type": "application/json" } });
}
