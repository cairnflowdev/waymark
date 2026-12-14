import { fetchCairnResilient } from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { response } = await fetchCairnResilient(
      `/scope/sandbox/invoke/PlaybookLibrary/list?key=global`,
      {
        method: "POST",
        role: "invoke",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
        timeoutMs: 8000,
      },
    );
    if (!response.ok) {
      return Response.json({ playbooks: [] }, { status: 200 });
    }
    const raw = (await response.json()) as { output?: string };
    const parsed = raw.output ? (JSON.parse(raw.output) as { playbooks?: unknown[] }) : { playbooks: [] };
    return Response.json({ playbooks: parsed.playbooks ?? [] });
  } catch {
    return Response.json({ playbooks: [] }, { status: 200 });
  }
}

export async function POST(req: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { response } = await fetchCairnResilient(
    `/scope/sandbox/invoke/PlaybookLibrary/upsert?key=global`,
    {
      method: "POST",
      role: "invoke",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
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

export async function DELETE(req: Request) {
  const url = new URL(req.url);
  const id = url.searchParams.get("id") ?? "";
  if (!id) {
    return Response.json({ error: "Missing playbook id" }, { status: 400 });
  }

  const { response } = await fetchCairnResilient(
    `/scope/sandbox/invoke/PlaybookLibrary/remove?key=global`,
    {
      method: "POST",
      role: "invoke",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ id }),
      timeoutMs: 8000,
    },
  );
  const text = await response.text();
  if (!response.ok) {
    return new Response(text, { status: response.status, headers: { "content-type": "application/json" } });
  }
  const raw = JSON.parse(text) as { output?: string };
  return Response.json(raw.output ? JSON.parse(raw.output) : { removed: true });
}
