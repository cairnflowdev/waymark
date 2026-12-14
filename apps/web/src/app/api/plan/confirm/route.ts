import { fetchCairnResilient } from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface PlanConfirmRequest {
  chatId?: string;
  toolCallId?: string;
  approved?: boolean;
  question?: string;
  subQueries?: string[];
  targetUrls?: string[];
  deliverables?: Array<"brief" | "matrix" | "slides">;
  steeringNote?: string;
}

/**
 * POST /api/plan/confirm
 * Resolves the `plan:{toolCallId}` Cairnflow Durable Promise inside `scope: "sandbox"` so a
 * suspended `ResearchChat.confirmResearchPlan` call (holding 0 B RAM) resumes immediately with
 * the user's edited sub-queries, target URLs, steering note, and requested deliverables.
 */
export async function POST(req: Request) {
  let body: PlanConfirmRequest;
  try {
    body = (await req.json()) as PlanConfirmRequest;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const chatId = typeof body.chatId === "string" ? body.chatId.trim() : "";
  const toolCallId = typeof body.toolCallId === "string" ? body.toolCallId.trim() : "";

  if (!/^[a-zA-Z0-9_-]{3,80}$/.test(chatId) || !/^[a-zA-Z0-9_.:-]{2,120}$/.test(toolCallId)) {
    return Response.json({ error: "Invalid chatId or toolCallId" }, { status: 400 });
  }

  const subQueries = Array.isArray(body.subQueries)
    ? body.subQueries
        .filter((s): s is string => typeof s === "string")
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 6)
    : [];

  const targetUrls = Array.isArray(body.targetUrls)
    ? body.targetUrls
        .filter((u): u is string => typeof u === "string")
        .map((u) => u.trim())
        .filter((u) => /^https:\/\//i.test(u))
        .slice(0, 6)
    : [];

  const deliverables = Array.isArray(body.deliverables)
    ? body.deliverables.filter(
        (d): d is "brief" | "matrix" | "slides" =>
          d === "brief" || d === "matrix" || d === "slides",
      )
    : ["brief", "matrix", "slides"];

  const payload = {
    approved: body.approved !== false,
    question: typeof body.question === "string" ? body.question.trim() : undefined,
    subQueries,
    targetUrls,
    deliverables: deliverables.length > 0 ? deliverables : ["brief"],
    steeringNote: typeof body.steeringNote === "string" ? body.steeringNote.trim().slice(0, 400) : "",
  };

  const promiseName = `plan:${toolCallId}`;

  const { response } = await fetchCairnResilient(
    `/scope/sandbox/promises/ResearchChat/${encodeURIComponent(chatId)}/${encodeURIComponent(promiseName)}/resolve`,
    {
      method: "POST",
      role: "invoke",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    },
  );

  const text = await response.text();
  return new Response(text || JSON.stringify({ resolved: response.ok, promiseName }), {
    status: response.status,
    headers: { "content-type": "application/json" },
  });
}
