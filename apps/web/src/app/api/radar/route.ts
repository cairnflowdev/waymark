import { fetchCairnResilient } from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: {
    briefId?: string;
    slug?: string;
    title?: string;
    urls?: string[];
    cron?: string;
    timeZone?: string;
    notifyWebhookUrl?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const briefId = (body.briefId ?? "").trim();
  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(briefId)) {
    return Response.json({ error: "Invalid briefId" }, { status: 400 });
  }

  const { response } = await fetchCairnResilient(
    `/invoke/BriefRadar/configure?key=${encodeURIComponent(briefId)}`,
    {
      method: "POST",
      role: "invoke",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        title: (body.title ?? briefId).trim(),
        slug: body.slug?.trim() || undefined,
        urls: Array.isArray(body.urls) ? body.urls : [],
        cron: body.cron?.trim() || "0 9 * * 1",
        timeZone: body.timeZone?.trim() || "UTC",
        notifyWebhookUrl: body.notifyWebhookUrl?.trim() || undefined,
      }),
      timeoutMs: 15_000,
    },
  );

  const text = await response.text();
  if (!response.ok) {
    return new Response(text, { status: response.status, headers: { "content-type": "application/json" } });
  }
  const parsed = JSON.parse(text) as { id?: string; output?: string };
  return Response.json({
    ok: true,
    invocationId: parsed.id,
    data: parsed.output ? JSON.parse(parsed.output) : null,
  });
}
