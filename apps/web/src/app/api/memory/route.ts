import { fetchCairnResilient } from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { response } = await fetchCairnResilient(
      `/scope/sandbox/invoke/WorkspaceMemory/get?key=default`,
      {
        method: "POST",
        role: "invoke",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
        timeoutMs: 8000,
      },
    );
    if (!response.ok) {
      return Response.json({ memory: null }, { status: 200 });
    }
    const raw = (await response.json()) as { output?: string };
    const parsed = raw.output ? JSON.parse(raw.output) : { memory: null };
    return Response.json(parsed);
  } catch {
    return Response.json({ memory: null }, { status: 200 });
  }
}

export async function POST(req: Request) {
  let body: {
    action?: "update" | "pin" | "unpin";
    profile?: string;
    stylePreferences?: string;
    trustedDomains?: string[];
    avoidDomains?: string[];
    text?: string;
    sourceTitle?: string;
    id?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const action = body.action ?? "update";
  const handler =
    action === "pin" ? "pinFact" : action === "unpin" ? "unpinFact" : "update";
  const payload =
    action === "pin"
      ? { text: body.text ?? "", sourceTitle: body.sourceTitle }
      : action === "unpin"
        ? { id: body.id ?? "" }
        : {
            profile: body.profile,
            stylePreferences: body.stylePreferences,
            trustedDomains: body.trustedDomains,
            avoidDomains: body.avoidDomains,
          };

  const { response } = await fetchCairnResilient(
    `/scope/sandbox/invoke/WorkspaceMemory/${handler}?key=default`,
    {
      method: "POST",
      role: "invoke",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      timeoutMs: 10_000,
    },
  );
  const text = await response.text();
  if (!response.ok) {
    return new Response(text, { status: response.status, headers: { "content-type": "application/json" } });
  }
  const raw = JSON.parse(text) as { output?: string };
  return Response.json(raw.output ? JSON.parse(raw.output) : { ok: true });
}
