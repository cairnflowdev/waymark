"use client";

import { useEffect, useState } from "react";
import { ExternalLink, FileText, Image as ImageIcon, Search, ShieldCheck } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { CitationEntry } from "@/lib/deliverables";

interface CitationProofDrawerProps {
  citation: CitationEntry | null;
  onClose: () => void;
}

/**
 * Radix Sheet-backed Evidence Proof Drawer: clicking any `[1]` citation opens the
 * verified S3 Markdown artifact + SVG snapshot + SHA-256 digest.
 */
export function CitationProofDrawer({ citation, onClose }: CitationProofDrawerProps) {
  const [markdown, setMarkdown] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [searchTerm, setSearchTerm] = useState("");
  const [tab, setTab] = useState<"excerpt" | "snapshot">("excerpt");

  const src = citation?.source;
  const mdRef = src?.artifacts?.markdown;
  const visualRef = src?.artifacts?.visual;
  const mdUrl = src && mdRef ? `/api/artifacts/${src.invocationId}/${mdRef.sha256}` : null;
  const visualUrl = src && visualRef ? `/api/artifacts/${src.invocationId}/${visualRef.sha256}` : null;

  useEffect(() => {
    setSearchTerm("");
    setTab("excerpt");
    if (!mdUrl) {
      setMarkdown(src?.excerpt ?? "");
      return;
    }
    let cancelled = false;
    setLoading(true);
    fetch(mdUrl)
      .then((res) => (res.ok ? res.text() : `Failed to load S3 artifact (HTTP ${res.status})`))
      .then((txt) => {
        if (!cancelled) setMarkdown(txt);
      })
      .catch(() => {
        if (!cancelled) setMarkdown(src?.excerpt ?? "Failed to fetch S3 artifact.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [mdUrl, src?.excerpt]);

  const filteredLines = searchTerm.trim()
    ? markdown
        .split("\n")
        .filter((l) => l.toLowerCase().includes(searchTerm.trim().toLowerCase()))
        .join("\n")
    : markdown;

  return (
    <Sheet open={Boolean(citation)} onOpenChange={(next) => !next && onClose()}>
      <SheetContent className="w-[min(580px,94vw)]">
        {citation && (
          <>
            <SheetHeader>
              <div className="mb-1 flex items-center gap-2">
                <Badge variant="accent" className="mono">
                  [{citation.index}]
                </Badge>
                <Badge variant="success" className="mono">
                  <ShieldCheck className="h-3 w-3" />
                  {mdRef ? "S3 SHA-256 Verified" : "Web Citation"}
                </Badge>
              </div>
              <SheetTitle className="leading-snug">{citation.title}</SheetTitle>
              <SheetDescription asChild>
                <a
                  href={citation.url}
                  target="_blank"
                  rel="noreferrer"
                  className="mono inline-flex items-center gap-1 break-all text-[11.5px] text-blue-400 hover:underline"
                >
                  {citation.url}
                  <ExternalLink className="h-3 w-3 shrink-0" />
                </a>
              </SheetDescription>
            </SheetHeader>

            {src && (
              <div className="mono flex flex-wrap gap-3 border-b border-white/[0.08] bg-secondary/40 px-5 py-2 text-[11px] text-muted-foreground">
                {src.wordCount !== undefined && <span>{src.wordCount.toLocaleString()} words</span>}
                {mdRef && <span>sha256: {mdRef.sha256.slice(0, 14)}…</span>}
                {mdRef && <span>{(mdRef.size / 1024).toFixed(1)} KB in S3</span>}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 border-b border-white/[0.08] px-5 py-2.5">
              <Tabs value={tab} onValueChange={(v) => setTab(v as "excerpt" | "snapshot")}>
                <TabsList>
                  <TabsTrigger value="excerpt">
                    <FileText className="h-3 w-3" /> Markdown
                  </TabsTrigger>
                  {visualUrl && (
                    <TabsTrigger value="snapshot">
                      <ImageIcon className="h-3 w-3" /> Visual Card
                    </TabsTrigger>
                  )}
                </TabsList>
              </Tabs>

              {tab === "excerpt" && (
                <div className="relative w-48">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3 w-3 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Filter lines…"
                    className="mono h-7 pl-7 text-[11.5px]"
                  />
                </div>
              )}
            </div>

            <div className="flex-1 overflow-y-auto p-5">
              {tab === "snapshot" && visualUrl ? (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={visualUrl}
                  alt={citation.title}
                  className="block w-full rounded-lg border border-white/12"
                />
              ) : loading ? (
                <div className="mono text-xs text-muted-foreground">
                  Loading content-addressed Markdown from S3…
                </div>
              ) : filteredLines ? (
                <pre className="mono m-0 whitespace-pre-wrap text-[11.5px] leading-relaxed text-[#dce1eb]">
                  {filteredLines}
                </pre>
              ) : (
                <div className="text-xs text-muted-foreground">
                  {searchTerm
                    ? `No matching lines for "${searchTerm}".`
                    : "External URL cited without an extracted S3 snapshot."}
                </div>
              )}
            </div>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}
