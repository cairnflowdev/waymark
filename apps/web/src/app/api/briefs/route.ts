import { fetchCairnResilient } from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const { response } = await fetchCairnResilient("/invoke/BriefDirectory/list?key=global", {
      method: "POST",
      role: "invoke",
      headers: { "content-type": "application/json" },
      body: "{}",
      timeoutMs: 6000,
    });
    if (!response.ok) {
      return Response.json({ briefs: [] });
    }
    const payload = (await response.json()) as { output?: string };
    const parsed = payload.output ? (JSON.parse(payload.output) as { briefs?: unknown[] }) : { briefs: [] };
    return Response.json({ briefs: parsed.briefs ?? [] });
  } catch {
    return Response.json({ briefs: [] });
  }
}
