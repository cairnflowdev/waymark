import { runCairnSql } from "@/lib/cairn";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FORBIDDEN_SQL = /\b(insert|update|delete|drop|alter|create|attach|detach|pragma|replace|truncate|grant|revoke)\b/i;

const swrCache = new Map<string, { expiresAt: number; data: unknown }>();
const CACHE_TTL_MS = 3_000;

export async function POST(req: Request) {
  let body: { sql?: string; params?: unknown[] };
  try {
    body = (await req.json()) as { sql?: string; params?: unknown[] };
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const rawSql = typeof body.sql === "string" ? body.sql.trim() : "";
  if (!rawSql) {
    return Response.json({ error: "SQL query is required" }, { status: 400 });
  }
  if (rawSql.length > 2000) {
    return Response.json({ error: "SQL query exceeds 2000 character limit" }, { status: 400 });
  }
  const cleanSql = rawSql.replace(/;+$/, "").trim();
  if (cleanSql.includes(";")) {
    return Response.json({ error: "Multiple SQL statements are not allowed" }, { status: 400 });
  }
  if (!/^(select|with)\b/i.test(cleanSql) || FORBIDDEN_SQL.test(cleanSql)) {
    return Response.json({ error: "Only read-only SELECT queries are allowed" }, { status: 400 });
  }

  const params = Array.isArray(body.params) ? body.params : [];
  const cacheKey = `${cleanSql}::${JSON.stringify(params)}`;
  const cached = swrCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return Response.json({ ...(cached.data as object), cached: true });
  }

  try {
    const result = await runCairnSql(cleanSql, params, 5000);
    swrCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, data: result });
    if (swrCache.size > 100) {
      const oldest = swrCache.keys().next().value;
      if (oldest) swrCache.delete(oldest);
    }
    return Response.json({ ...result, cached: false });
  } catch (err) {
    return Response.json(
      { error: err instanceof Error ? err.message : "Query execution failed" },
      { status: 400 },
    );
  }
}
