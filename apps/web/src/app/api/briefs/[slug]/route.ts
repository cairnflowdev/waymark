import { fetchCairnResilient, rowsToObjects, runCairnSql } from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(
  _req: Request,
  context: { params: Promise<{ slug: string }> },
) {
  const { slug } = await context.params;
  if (!/^[a-z0-9-]{2,80}$/.test(slug)) {
    return Response.json({ error: "Invalid brief slug" }, { status: 400 });
  }

  try {
    const { response } = await fetchCairnResilient(
      `/invoke/PublicBriefs/get?key=${encodeURIComponent(slug)}`,
      {
        method: "POST",
        role: "invoke",
        headers: { "content-type": "application/json" },
        body: "{}",
        timeoutMs: 8000,
      },
    );

    if (!response.ok) {
      return Response.json({ error: "Brief lookup failed" }, { status: response.status });
    }

    const raw = (await response.json()) as { output?: string };
    const data = raw.output
      ? (JSON.parse(raw.output) as { latest: Record<string, unknown> | null; revisions: unknown[] })
      : { latest: null, revisions: [] };

    if (!data.latest) {
      return Response.json({ error: "Published brief not found (or rolled back)" }, { status: 404 });
    }

    const invId = typeof data.latest.invocationId === "string" ? data.latest.invocationId : "";
    let journal: Array<Record<string, unknown>> = [];
    let spans: Array<Record<string, unknown>> = [];

    if (/^[0-9a-f]{48}$/i.test(invId)) {
      const [jRes, sRes] = await Promise.all([
        runCairnSql(
          `SELECT index, name, payload_len, entry_lite FROM sys_journal WHERE id = $1 ORDER BY index LIMIT 150`,
          [invId],
        ).catch(() => null),
        runCairnSql(
          `SELECT span_id, name, status, input_tokens, output_tokens, step, attempt FROM sys_span WHERE id = $1 ORDER BY step, attempt`,
          [invId],
        ).catch(() => null),
      ]);
      if (jRes) journal = rowsToObjects(jRes);
      if (sRes) spans = rowsToObjects(sRes);
    }

    return Response.json({
      brief: data.latest,
      revisions: data.revisions ?? [],
      trace: { invocationId: invId, journal, spans },
    });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Failed to load brief" },
      { status: 502 },
    );
  }
}
