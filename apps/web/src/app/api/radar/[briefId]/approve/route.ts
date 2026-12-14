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

  let body: { promiseName?: string; approved?: boolean; reason?: string };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const promiseName = (body.promiseName ?? "").trim();
  if (!/^[a-zA-Z0-9_.:-]{3,120}$/.test(promiseName)) {
    return Response.json({ error: "Invalid promiseName" }, { status: 400 });
  }

  const { response } = await fetchCairnResilient(
    `/promises/BriefRadar/${encodeURIComponent(briefId)}/${encodeURIComponent(promiseName)}/resolve`,
    {
      method: "POST",
      role: "invoke",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        approved: body.approved !== false,
        reason: body.reason?.trim() || undefined,
      }),
    },
  );

  const text = await response.text();
  return new Response(text, { status: response.status, headers: { "content-type": "application/json" } });
}
