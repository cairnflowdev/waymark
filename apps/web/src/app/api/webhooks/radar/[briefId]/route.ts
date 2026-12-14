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

  let body: { event?: string; ref?: string; simulateChange?: boolean } = {};
  try {
    body = (await req.json()) as typeof body;
  } catch {
    // allow empty webhook body
  }

  const idempotencyKey =
    req.headers.get("idempotency-key") ||
    req.headers.get("x-github-delivery") ||
    undefined;

  const headers: Record<string, string> = { "content-type": "application/json" };
  if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;

  const { response } = await fetchCairnResilient("/invoke/WebhookIngress/receive/send", {
    method: "POST",
    role: "invoke",
    headers,
    body: JSON.stringify({
      briefId,
      event: req.headers.get("x-github-event") || body.event || "release",
      ref: body.ref,
      simulateChange: body.simulateChange ?? true,
    }),
  });

  const text = await response.text();
  return new Response(text, { status: response.status, headers: { "content-type": "application/json" } });
}
