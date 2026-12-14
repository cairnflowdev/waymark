"use client";

import { useCallback, useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import { Bell, CheckCircle2, Clock, Play, Radio, RefreshCw, XCircle } from "lucide-react";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";

interface RadarStateResponse {
  briefId: string;
  scheduleName: string;
  summary: {
    config: {
      title: string;
      slug?: string;
      urls: string[];
      cron: string;
      timeZone: string;
      scheduleName: string;
      webhookConfigured?: boolean;
      webhookProvider?: string;
    } | null;
    lastSnapshot: {
      checkedAtMs: number;
      latestSummary: string;
    } | null;
    history: Array<{
      changeId: string;
      detectedAtMs: number;
      approvedAtMs: number;
      diffSummary: string;
      impactLevel?: "low" | "medium" | "high";
      changedUrls: string[];
      outcome: "approved" | "rejected";
    }>;
    pendingUpdate: {
      changeId: string;
      approvalPromiseName: string;
      detectedAtMs: number;
      diffSummary: string;
      impactLevel?: "low" | "medium" | "high";
      diffs?: Array<{
        url: string;
        title: string;
        beforeExcerpt: string;
        afterExcerpt: string;
      }>;
      webhookDelivery?: {
        attempted: boolean;
        ok: boolean;
        provider: string;
        statusCode?: number;
        error?: string;
      };
      changedUrls: string[];
      reminderSent: boolean;
    } | null;
  } | null;
  schedule: {
    name: string;
    cron?: string;
    timeZone?: string;
    nextAt: number | null;
    fired: number;
    missed: number;
    skipped: number;
    paused: boolean;
  } | null;
}

const CADENCES = [
  { label: "Weekly · Mon 09:00", cron: "0 9 * * 1" },
  { label: "Daily · 09:00", cron: "0 9 * * *" },
  { label: "Every 6 hours", cron: "0 */6 * * *" },
];

const TIMEZONES = ["UTC", "Asia/Ho_Chi_Minh", "America/New_York", "America/Los_Angeles", "Europe/London", "Asia/Tokyo"];

export function RadarModal({
  briefId,
  slug,
  defaultTitle,
  defaultUrls,
  onClose,
}: {
  briefId: string;
  slug?: string;
  defaultTitle: string;
  defaultUrls: string[];
  onClose: () => void;
}) {
  const [title, setTitle] = useState(defaultTitle);
  const [cron, setCron] = useState(CADENCES[0].cron);
  const [timeZone, setTimeZone] = useState("Asia/Ho_Chi_Minh");
  const [urlsText, setUrlsText] = useState(
    (defaultUrls.length > 0 ? defaultUrls : ["https://slatedb.io/", "https://rocksdb.org/"]).join("\n"),
  );
  const [notifyWebhookUrl, setNotifyWebhookUrl] = useState("");

  const [state, setState] = useState<RadarStateResponse | null>(null);
  const [saving, setSaving] = useState(false);
  const [triggering, setTriggering] = useState(false);
  const [resolving, setResolving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const fetchRadar = useCallback(async () => {
    try {
      const res = await fetch(`/api/radar/${encodeURIComponent(briefId)}`, { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as RadarStateResponse;
        setState(data);
        if (data.summary?.config) {
          setCron(data.summary.config.cron);
          setTimeZone(data.summary.config.timeZone);
          setUrlsText(data.summary.config.urls.join("\n"));
        }
      }
    } catch {
      // ignore transient errors
    }
  }, [briefId]);

  useEffect(() => {
    void fetchRadar();
    const t = setInterval(() => void fetchRadar(), 2500);
    return () => clearInterval(t);
  }, [fetchRadar]);

  const handleConfigure = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    const urls = urlsText
      .split("\n")
      .map((u) => u.trim())
      .filter((u) => u.startsWith("https://"));
    try {
      const res = await fetch("/api/radar", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          briefId,
          slug,
          title,
          urls,
          cron,
          timeZone,
          ...(notifyWebhookUrl.trim() ? { notifyWebhookUrl: notifyWebhookUrl.trim() } : {}),
        }),
      });
      if (!res.ok) {
        setMessage(`Error: ${await res.text()}`);
      } else {
        setMessage("Server-side Cairnflow Schedule registered & Living Radar active.");
        await fetchRadar();
      }
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Failed to save radar");
    } finally {
      setSaving(false);
    }
  };

  const handleTrigger = async (simulateChange: boolean) => {
    setTriggering(true);
    setMessage(null);
    try {
      const res = await fetch(`/api/radar/${encodeURIComponent(briefId)}/trigger`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ simulateChange }),
      });
      if (res.ok) {
        setMessage(
          simulateChange
            ? "Fired live change-detection drill — watch pending approval appear in ~4–8s…"
            : "Triggered Cairnflow server-side schedule!",
        );
        setTimeout(() => void fetchRadar(), 1500);
      } else {
        setMessage(`Trigger failed (${res.status}): ${await res.text()}`);
      }
    } finally {
      setTriggering(false);
    }
  };

  const handleApproval = async (promiseName: string, approved: boolean) => {
    setResolving(true);
    try {
      await fetch(`/api/radar/${encodeURIComponent(briefId)}/approve`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          promiseName,
          approved,
          reason: approved ? "Approved Living Radar update" : "Dismissed diff",
        }),
      });
      setMessage(approved ? "Approved update — Living Brief refreshed!" : "Update dismissed.");
      setTimeout(() => void fetchRadar(), 1000);
    } finally {
      setResolving(false);
    }
  };

  const configured = Boolean(state?.summary?.config);
  const pending = state?.summary?.pendingUpdate ?? null;

  return (
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogContent className="w-[min(650px,95vw)]">
        <DialogHeader>
          <DialogTitle>
            <Radio className="h-4 w-4 text-emerald-400" />
            Living Radar
          </DialogTitle>
          <DialogDescription className="mono text-[11px]">
            Server-side Cairnflow Schedule + visual source diff + 0 B RAM 24h approval timer
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4 p-5">
          {pending && (
            <div className="rounded-lg border border-blue-400/35 bg-blue-400/[0.06] p-4">
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-semibold text-blue-400">
                    Change Detected · Approval Waiting
                  </span>
                  {pending.impactLevel && (
                    <Badge
                      variant={
                        pending.impactLevel === "high"
                          ? "destructive"
                          : pending.impactLevel === "medium"
                            ? "accent"
                            : "success"
                      }
                      className="mono uppercase"
                    >
                      Impact: {pending.impactLevel}
                    </Badge>
                  )}
                </div>
                <Badge variant="info" className="mono">
                  <Clock className="h-3 w-3" /> 0 B RAM · 24h sleep
                </Badge>
              </div>

              {pending.webhookDelivery?.attempted && (
                <div className="mono mb-2.5 flex items-center gap-1.5 rounded-md border border-white/10 bg-background/60 px-2.5 py-1.5 text-[11px] text-emerald-400">
                  <Bell className="h-3 w-3" />
                  {pending.webhookDelivery.ok
                    ? `${pending.webhookDelivery.provider} alert delivered (HTTP ${pending.webhookDelivery.statusCode ?? 200})`
                    : `${pending.webhookDelivery.provider} delivery failed: ${pending.webhookDelivery.error}`}
                </div>
              )}

              <div className="prose text-[13px] leading-relaxed">
                <ReactMarkdown>{pending.diffSummary}</ReactMarkdown>
              </div>

              {pending.diffs && pending.diffs.length > 0 && (
                <div className="mt-3 flex flex-col gap-2">
                  {pending.diffs.slice(0, 2).map((d) => (
                    <div
                      key={d.url}
                      className="overflow-hidden rounded-md border border-white/10 bg-background"
                    >
                      <div className="mono border-b border-white/[0.08] px-2.5 py-1.5 text-[10.5px] text-muted-foreground">
                        Diff · {d.title} ({d.url})
                      </div>
                      <div className="grid grid-cols-2 divide-x divide-white/[0.08]">
                        <div className="mono max-h-28 overflow-y-auto bg-red-500/[0.04] p-2.5 text-[10.5px] text-red-300/90 whitespace-pre-wrap">
                          <div className="mb-1 text-[9.5px] opacity-75">− BEFORE</div>
                          {d.beforeExcerpt.slice(0, 320)}
                        </div>
                        <div className="mono max-h-28 overflow-y-auto bg-emerald-500/[0.04] p-2.5 text-[10.5px] text-emerald-300/90 whitespace-pre-wrap">
                          <div className="mb-1 text-[9.5px] opacity-75">+ AFTER</div>
                          {d.afterExcerpt.slice(0, 320)}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-3 flex gap-2">
                <Button
                  disabled={resolving}
                  onClick={() => void handleApproval(pending.approvalPromiseName, true)}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Approve &amp; Update Brief
                </Button>
                <Button
                  variant="outline"
                  disabled={resolving}
                  onClick={() => void handleApproval(pending.approvalPromiseName, false)}
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Dismiss
                </Button>
              </div>
            </div>
          )}

          {configured && (
            <div className="flex flex-col gap-2.5 rounded-lg border border-white/10 bg-secondary/40 p-3">
              <div className="mono flex items-center justify-between text-[11px]">
                <span className="text-emerald-400">
                  ● Active · {state?.scheduleName}
                </span>
                <span className="text-muted-foreground">
                  fired: {state?.schedule?.fired ?? 0} · missed: {state?.schedule?.missed ?? 0}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={triggering}
                  onClick={() => void handleTrigger(false)}
                >
                  <Play className="h-3 w-3" />
                  Trigger check now
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={triggering}
                  onClick={() => void handleTrigger(true)}
                >
                  <RefreshCw className="h-3 w-3" />
                  Test change detection &amp; diff
                </Button>
              </div>
            </div>
          )}

          <form onSubmit={(e) => void handleConfigure(e)} className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Cadence
                </label>
                <Select value={cron} onValueChange={setCron}>
                  <SelectTrigger className="h-8 w-full border-white/12 bg-background px-2.5 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CADENCES.map((c) => (
                      <SelectItem key={c.cron} value={c.cron}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Timezone
                </label>
                <Select value={timeZone} onValueChange={setTimeZone}>
                  <SelectTrigger className="h-8 w-full border-white/12 bg-background px-2.5 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {TIMEZONES.map((tz) => (
                      <SelectItem key={tz} value={tz}>
                        {tz}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Radar Title
              </label>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} required />
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Monitored HTTPS URLs (one per line)
              </label>
              <Textarea
                value={urlsText}
                onChange={(e) => setUrlsText(e.target.value)}
                rows={3}
                className="mono text-xs"
              />
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Slack / Discord / Telegram Webhook (Optional)
                </label>
                {state?.summary?.config?.webhookConfigured && (
                  <span className="mono text-[11px] text-emerald-400">
                    ✓ {state.summary.config.webhookProvider} active
                  </span>
                )}
              </div>
              <Input
                type="password"
                value={notifyWebhookUrl}
                onChange={(e) => setNotifyWebhookUrl(e.target.value)}
                placeholder="https://discord.com/api/webhooks/... or https://hooks.slack.com/services/..."
                className="mono text-xs"
              />
            </div>

            {message && (
              <div className="mono rounded-md border border-white/10 bg-secondary px-3 py-2 text-[11.5px] text-primary">
                {message}
              </div>
            )}

            <div className="flex justify-end gap-2 pt-1">
              <Button type="button" variant="ghost" onClick={onClose}>
                Close
              </Button>
              <Button type="submit" disabled={saving}>
                {saving
                  ? "Saving…"
                  : configured
                    ? "Update Radar Schedule"
                    : "Enable Living Radar"}
              </Button>
            </div>
          </form>

          {(state?.summary?.history?.length ?? 0) > 0 && (
            <div className="space-y-2 border-t border-white/[0.08] pt-3">
              <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Diff History ({state!.summary!.history.length})
              </div>
              {state!.summary!.history.map((h) => (
                <div
                  key={h.changeId}
                  className="rounded-md border border-white/[0.08] bg-secondary/40 p-2.5 text-xs"
                >
                  <div className="mono mb-1 flex justify-between text-[11px]">
                    <span className={h.outcome === "approved" ? "text-emerald-400" : "text-muted-foreground"}>
                      {h.outcome === "approved" ? "✓ approved" : "✕ dismissed"} · {h.changeId}
                    </span>
                    <span className="text-muted-foreground">
                      {new Date(h.approvedAtMs).toLocaleString()}
                    </span>
                  </div>
                  <div className="text-foreground/85">{h.diffSummary}</div>
                </div>
              ))}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
