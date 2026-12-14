import {
  fetchCairnResilient,
  getCairnConfig,
  signApprovalToken,
  verifyApprovalToken,
} from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const chatId = url.searchParams.get("chatId") ?? "";
  const approvalId = url.searchParams.get("approvalId") ?? "";

  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(chatId) || !/^[a-zA-Z0-9_.:-]{3,120}$/.test(approvalId)) {
    return Response.json({ error: "Invalid chatId or approvalId" }, { status: 400 });
  }

  const token = signApprovalToken(chatId, approvalId);
  const origin = req.headers.get("origin") || getCairnConfig().appUrl;
  const curlCommand = `curl -sS -X POST "${origin}/api/approve" \\\n  -H "Content-Type: application/json" \\\n  -d '{"token":"${token}","approved":true,"reason":"Approved via terminal cURL"}'`;

  return Response.json({ token, curlCommand, expiresInSec: 1800 });
}

export async function POST(req: Request) {
  let body: { token?: string; approved?: boolean; reason?: string };
  try {
    body = (await req.json()) as { token?: string; approved?: boolean; reason?: string };
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  if (typeof body.token !== "string") {
    return Response.json({ error: "Missing approval token" }, { status: 400 });
  }

  const claims = verifyApprovalToken(body.token);
  if (!claims) {
    return Response.json({ error: "Invalid or expired approval token" }, { status: 401 });
  }

  const answer = {
    approved: body.approved !== false,
    ...(typeof body.reason === "string" && body.reason.trim() ? { reason: body.reason.trim() } : {}),
  };

  const { response } = await fetchCairnResilient(
    `/scope/sandbox/promises/ResearchChat/${encodeURIComponent(claims.chatId)}/${encodeURIComponent(claims.approvalId)}/resolve`,
    {
      method: "POST",
      role: "invoke",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(answer),
    },
  );

  const text = await response.text();
  return new Response(text, {
    status: response.status,
    headers: { "content-type": "application/json" },
  });
}
