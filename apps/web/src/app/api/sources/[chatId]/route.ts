import { extractText } from "unpdf";
import { fetchCairnResilient } from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MiB
const ALLOWED_EXT = /\.(md|markdown|txt|csv|json|pdf|log|yaml|yml)$/i;

function isValidChatId(chatId: string): boolean {
  return /^[a-zA-Z0-9_-]{3,80}$/.test(chatId);
}

/**
 * GET /api/sources/[chatId]
 * Lists user-uploaded Bring-Your-Own-Sources stored in Cairnflow `SessionSources` Virtual Object
 * (backed by immutable SHA-256 S3 Artifacts, 0 DBs).
 */
export async function GET(
  _req: Request,
  context: { params: Promise<{ chatId: string }> },
) {
  const { chatId } = await context.params;
  if (!isValidChatId(chatId)) {
    return Response.json({ error: "Invalid chatId" }, { status: 400 });
  }

  try {
    const { response } = await fetchCairnResilient(
      `/scope/sandbox/invoke/SessionSources/listSources?key=${encodeURIComponent(chatId)}`,
      {
        method: "POST",
        role: "invoke",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({}),
        timeoutMs: 8000,
      },
    );
    if (!response.ok) {
      return Response.json({ sources: [] }, { status: 200 });
    }
    const raw = (await response.json()) as { output?: string };
    const parsed = raw.output ? (JSON.parse(raw.output) as { sources?: unknown[] }) : { sources: [] };
    return Response.json({ sources: parsed.sources ?? [] });
  } catch {
    return Response.json({ sources: [] }, { status: 200 });
  }
}

/**
 * POST /api/sources/[chatId]
 * Accepts multipart/form-data (`file`) or JSON (`{ filename, text, mimeType }`), extracts clean
 * UTF-8 text (including pure-TS PDF extraction via `unpdf`), and persists to `SessionSources`
 * Virtual Object + S3 Artifact.
 */
export async function POST(
  req: Request,
  context: { params: Promise<{ chatId: string }> },
) {
  const { chatId } = await context.params;
  if (!isValidChatId(chatId)) {
    return Response.json({ error: "Invalid chatId" }, { status: 400 });
  }

  let filename = "note.md";
  let mimeType = "text/markdown";
  let rawText = "";
  let byteSize = 0;

  const contentType = req.headers.get("content-type") ?? "";

  try {
    if (contentType.includes("multipart/form-data")) {
      const form = await req.formData();
      const file = form.get("file");
      if (!(file instanceof File)) {
        return Response.json({ error: "Missing `file` field in form data" }, { status: 400 });
      }
      if (file.size > MAX_FILE_BYTES) {
        return Response.json({ error: "File exceeds 5 MB limit" }, { status: 413 });
      }
      filename = file.name || "uploaded.txt";
      if (!ALLOWED_EXT.test(filename)) {
        return Response.json(
          { error: "Unsupported file type. Allowed: .md, .txt, .pdf, .csv, .json, .yaml" },
          { status: 400 },
        );
      }
      mimeType = file.type || (filename.toLowerCase().endsWith(".pdf") ? "application/pdf" : "text/plain");
      byteSize = file.size;

      if (filename.toLowerCase().endsWith(".pdf") || mimeType === "application/pdf") {
        const buf = new Uint8Array(await file.arrayBuffer());
        const extracted = await extractText(buf, { mergePages: true });
        rawText = Array.isArray(extracted.text) ? extracted.text.join("\n\n") : String(extracted.text ?? "");
      } else {
        rawText = await file.text();
      }
    } else {
      const body = (await req.json()) as { filename?: string; text?: string; mimeType?: string };
      filename = (body.filename || "pasted-notes.md").trim().slice(0, 120);
      mimeType = body.mimeType || "text/markdown";
      rawText = typeof body.text === "string" ? body.text : "";
      byteSize = Buffer.byteLength(rawText, "utf8");
    }
  } catch (err) {
    return Response.json(
      { error: `Failed to parse uploaded file: ${err instanceof Error ? err.message : String(err)}` },
      { status: 400 },
    );
  }

  const trimmed = rawText.trim();
  if (!trimmed) {
    return Response.json({ error: "No readable text found in the uploaded file" }, { status: 400 });
  }

  // Cap stored text at 250k chars (~250 KB) to stay crisp inside S3 Artifact
  const cappedText = trimmed.slice(0, 250_000);

  const { response } = await fetchCairnResilient(
    `/scope/sandbox/invoke/SessionSources/addSource?key=${encodeURIComponent(chatId)}`,
    {
      method: "POST",
      role: "invoke",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        filename,
        mimeType,
        rawText: cappedText,
        byteSize,
      }),
      timeoutMs: 15_000,
    },
  );

  const text = await response.text();
  if (!response.ok) {
    return new Response(text, {
      status: response.status,
      headers: { "content-type": "application/json" },
    });
  }
  const raw = JSON.parse(text) as { id?: string; output?: string };
  const parsed = raw.output ? JSON.parse(raw.output) : null;
  return Response.json({ ok: true, invocationId: raw.id, ...parsed });
}

/**
 * DELETE /api/sources/[chatId]?sourceId=...
 */
export async function DELETE(
  req: Request,
  context: { params: Promise<{ chatId: string }> },
) {
  const { chatId } = await context.params;
  if (!isValidChatId(chatId)) {
    return Response.json({ error: "Invalid chatId" }, { status: 400 });
  }

  const url = new URL(req.url);
  const sourceId = url.searchParams.get("sourceId") ?? "";
  if (!sourceId) {
    return Response.json({ error: "Missing sourceId" }, { status: 400 });
  }

  const { response } = await fetchCairnResilient(
    `/scope/sandbox/invoke/SessionSources/removeSource?key=${encodeURIComponent(chatId)}`,
    {
      method: "POST",
      role: "invoke",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sourceId }),
      timeoutMs: 8000,
    },
  );

  const text = await response.text();
  if (!response.ok) {
    return new Response(text, {
      status: response.status,
      headers: { "content-type": "application/json" },
    });
  }
  const raw = JSON.parse(text) as { id?: string; output?: string };
  const parsed = raw.output ? JSON.parse(raw.output) : null;
  return Response.json({ ok: true, invocationId: raw.id, ...parsed });
}
