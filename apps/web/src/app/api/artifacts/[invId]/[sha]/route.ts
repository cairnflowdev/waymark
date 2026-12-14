import { fetchCairnResilient } from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ invId: string; sha: string }> },
) {
  const { invId, sha } = await context.params;
  if (!/^[0-9a-f]{48}$/i.test(invId) || !/^[0-9a-f]{64}$/i.test(sha)) {
    return Response.json({ error: "Invalid invocation ID or SHA-256" }, { status: 400 });
  }

  try {
    const { response } = await fetchCairnResilient(`/invocations/${invId}/artifacts/${sha}`, {
      method: "GET",
      role: "invoke",
    });

    if (!response.ok) {
      return Response.json(
        { error: `Artifact unavailable (HTTP ${response.status})` },
        { status: response.status },
      );
    }

    const contentType = response.headers.get("content-type") || "application/octet-stream";
    const bytes = await response.arrayBuffer();

    return new Response(bytes, {
      status: 200,
      headers: {
        "content-type": contentType,
        "cache-control": "public, max-age=31536000, immutable",
        "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; img-src data:",
      },
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Failed to load artifact" },
      { status: 502 },
    );
  }
}
