"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, CheckCircle2, ExternalLink, RotateCcw, Send } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

interface SagaStep {
  step: string;
  status: "ok" | "failed" | "compensated";
  detail: string;
}

interface PublishResponse {
  ok: boolean;
  workflowKey: string;
  invocationId?: string;
  slug: string;
  result?: {
    status: "published" | "rolled_back" | "running";
    slug: string;
    version?: number;
    reason?: string;
    steps?: SagaStep[];
  };
  quota?: { used: number; limit: number; rollbackCount: number } | null;
  error?: string;
}

export function PublishModal({
  chatId,
  defaultTitle,
  markdown,
  artifacts,
  onClose,
  onPublished,
}: {
  chatId: string;
  defaultTitle: string;
  markdown: string;
  artifacts: Array<{
    invocationId: string;
    url: string;
    title: string;
    markdown?: { sha256: string; size: number; contentType: string };
    visual?: { sha256: string; size: number; contentType: string };
  }>;
  onClose: () => void;
  onPublished?: (slug: string) => void;
}) {
  const [title, setTitle] = useState(defaultTitle);
  const [slug, setSlug] = useState(
    defaultTitle
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 48) || `brief-${chatId}`,
  );
  const [webhookUrl, setWebhookUrl] = useState("");
  const [simulateFail, setSimulateFail] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [response, setResponse] = useState<PublishResponse | null>(null);

  const handlePublish = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!markdown.trim() || submitting) return;
    setSubmitting(true);
    setResponse(null);
    try {
      const res = await fetch("/api/publish", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          chatId,
          slug,
          title,
          markdown,
          artifacts,
          notifyWebhookUrl: webhookUrl.trim() || undefined,
          simulateFail,
        }),
      });
      const json = (await res.json()) as PublishResponse;
      setResponse(json);
      if (json.result?.status === "published") {
        onPublished?.(json.slug);
      }
    } catch (err) {
      setResponse({
        ok: false,
        workflowKey: "",
        slug,
        error: err instanceof Error ? err.message : "Publish failed",
      });
    } finally {
      setSubmitting(false);
    }
  };

  const steps = response?.result?.steps ?? [];

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="w-[min(560px,95vw)]">
        <DialogHeader>
          <DialogTitle>
            <Send className="h-4 w-4 text-primary" />
            Publish Living Brief
          </DialogTitle>
          <DialogDescription className="mono text-[11px]">
            3-step Cairnflow Saga Workflow with automatic compensation rollback
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={(e) => void handlePublish(e)} className="flex flex-col gap-3.5 p-5">
          <div className="space-y-1.5">
            <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Public Brief Title
            </label>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} required />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              URL Slug (/brief/…)
            </label>
            <Input
              value={slug}
              onChange={(e) => setSlug(e.target.value)}
              className="mono text-xs"
              required
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Optional Webhook Notification URL
            </label>
            <Input
              value={webhookUrl}
              onChange={(e) => setWebhookUrl(e.target.value)}
              placeholder="https://hooks.slack.com/services/..."
              className="mono text-xs"
            />
          </div>

          <label className="flex cursor-pointer items-center gap-2 rounded-md border border-white/10 bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={simulateFail}
              onChange={(e) => setSimulateFail(e.target.checked)}
              className="accent-amber-400"
            />
            <span>Simulate Step-3 failure to test automatic Saga compensation rollback</span>
          </label>

          {response && (
            <div className="space-y-2.5 rounded-lg border border-white/12 bg-background p-3.5">
              {response.error ? (
                <div className="flex items-center gap-2 text-xs text-red-400">
                  <AlertTriangle className="h-3.5 w-3.5" />
                  {response.error}
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5 text-xs font-semibold">
                      {response.result?.status === "published" ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                          <span className="text-emerald-400">
                            Published v{response.result.version ?? 1}
                          </span>
                        </>
                      ) : (
                        <>
                          <RotateCcw className="h-3.5 w-3.5 text-amber-400" />
                          <span className="text-amber-400">Saga Rolled Back Cleanly</span>
                        </>
                      )}
                    </span>
                    {response.result?.status === "published" && (
                      <Button asChild size="xs" variant="outline">
                        <Link href={`/brief/${response.slug}`}>
                          Open /brief/{response.slug}
                          <ExternalLink className="h-3 w-3" />
                        </Link>
                      </Button>
                    )}
                  </div>

                  {steps.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      {steps.map((st, idx) => (
                        <div
                          key={idx}
                          className="mono flex items-center justify-between gap-2 rounded bg-secondary/50 px-2.5 py-1.5 text-[11px]"
                        >
                          <span className="text-foreground/90">{st.step}</span>
                          <Badge
                            variant={
                              st.status === "ok"
                                ? "success"
                                : st.status === "compensated"
                                  ? "accent"
                                  : "destructive"
                            }
                          >
                            {st.status}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" variant="ghost" onClick={onClose}>
              Close
            </Button>
            <Button type="submit" disabled={submitting || !markdown.trim()}>
              <Send className="h-3.5 w-3.5" />
              {submitting ? "Running Saga…" : simulateFail ? "Run Rollback Drill" : "Publish Brief"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
