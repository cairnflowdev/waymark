"use client";

import { useCallback, useState } from "react";
import { Play } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SQL_PRESETS } from "@/lib/presets";

interface SqlResult {
  columns: Array<{ name: string; type: string }>;
  rows: unknown[][];
  ms: number;
  read: number;
  cached?: boolean;
  error?: string;
}

/**
 * Shared Cairnflow Live SQL Explorer (`POST /query`) built with shadcn Table & Button.
 */
export function SqlExplorer({ compact = false }: { compact?: boolean }) {
  const [sql, setSql] = useState(SQL_PRESETS[0].sql);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<SqlResult | null>(null);

  const execute = useCallback(
    async (queryText?: string) => {
      const q = (queryText ?? sql).trim();
      if (!q || running) return;
      setRunning(true);
      try {
        const res = await fetch("/api/xray/sql", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sql: q }),
        });
        setResult((await res.json()) as SqlResult);
      } catch (err) {
        setResult({
          columns: [],
          rows: [],
          ms: 0,
          read: 0,
          error: err instanceof Error ? err.message : "Query failed",
        });
      } finally {
        setRunning(false);
      }
    },
    [sql, running],
  );

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap gap-1.5">
        {SQL_PRESETS.map((preset) => (
          <Button
            key={preset.label}
            type="button"
            variant="outline"
            size="xs"
            onClick={() => {
              setSql(preset.sql);
              void execute(preset.sql);
            }}
          >
            {preset.label}
          </Button>
        ))}
      </div>

      <div className="overflow-hidden rounded-lg border border-white/12 bg-background">
        <textarea
          value={sql}
          onChange={(e) => setSql(e.target.value)}
          onKeyDown={(e) => {
            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
              e.preventDefault();
              void execute();
            }
          }}
          rows={compact ? 3 : 4}
          className="mono block w-full resize-y border-0 bg-transparent px-3 py-2.5 text-xs leading-relaxed text-[#dce1eb] focus:outline-none"
        />
        <div className="flex items-center justify-between border-t border-white/[0.08] bg-card px-3 py-1.5">
          <span className="mono text-[11px] text-muted-foreground">
            Read-only Cairnflow SQL · ⌘↵ to run
          </span>
          <Button size="xs" onClick={() => void execute()} disabled={running}>
            <Play className="h-3 w-3 fill-current" />
            {running ? "Running…" : "Run"}
          </Button>
        </div>
      </div>

      {result && (
        <div className="overflow-hidden rounded-lg border border-white/12 bg-card">
          {result.error ? (
            <div className="mono p-3 text-xs text-red-300">{result.error}</div>
          ) : (
            <>
              <div className="mono flex items-center justify-between border-b border-white/[0.08] px-3 py-1.5 text-[11px] text-muted-foreground">
                <span>{result.rows.length} rows</span>
                <span>
                  {result.ms}ms · {result.read} reads{result.cached ? " · cached" : ""}
                </span>
              </div>
              <div className={compact ? "max-h-96 overflow-auto" : "max-h-[420px] overflow-auto"}>
                <Table className="mono text-[11.5px]">
                  <TableHeader>
                    <TableRow>
                      {result.columns.map((c) => (
                        <TableHead key={c.name}>{c.name}</TableHead>
                      ))}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {result.rows.slice(0, 60).map((row, rIdx) => (
                      <TableRow key={rIdx}>
                        {row.map((cell, cIdx) => (
                          <TableCell
                            key={cIdx}
                            className="max-w-[260px] truncate py-1.5 whitespace-nowrap"
                          >
                            {cell === null || cell === undefined
                              ? "null"
                              : typeof cell === "object"
                                ? JSON.stringify(cell)
                                : String(cell)}
                          </TableCell>
                        ))}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
