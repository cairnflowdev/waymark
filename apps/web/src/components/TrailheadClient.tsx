"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  BookMarked,
  BookOpen,
  Brain,
  Cpu,
  FileText,
  Paperclip,
  Plus,
  Radio,
  Sliders,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import type { PublicLlmSettings } from "@/lib/llm-settings";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { LlmSettingsModal } from "./LlmSettingsModal";
import { MemoryDrawer } from "./MemoryDrawer";
import { PlaybookModal, type ResearchPlaybookView } from "./PlaybookModal";

interface ClusterStatus {
  healthyNodeCount: number;
  rangeCount: number;
  nodes: Array<{ id: string; healthy: boolean; latencyMs: number | null }>;
  recentSessions: Array<{
    key: string;
    id: string;
    status: string;
    class: string;
    duration_ms: number | null;
    range: number;
    created_at: string;
  }>;
}

interface PublicBriefEntry {
  slug: string;
  title: string;
  summary: string;
  version: number;
  sourceCount: number;
  killCount: number;
  radarSchedule?: string;
  publishedAtIso: string;
}

function generateChatId(): string {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `wm_${hex}`;
}

export function TrailheadClient() {
  const router = useRouter();
  const [prompt, setPrompt] = useState("");
  const [model, setModel] = useState<string>("");
  const [llmSettings, setLlmSettings] = useState<PublicLlmSettings | null>(null);
  const [llmSettingsOpen, setLlmSettingsOpen] = useState(false);
  const [status, setStatus] = useState<ClusterStatus | null>(null);
  const [publicBriefs, setPublicBriefs] = useState<PublicBriefEntry[]>([]);
  const [playbooks, setPlaybooks] = useState<ResearchPlaybookView[]>([]);
  const [selectedPlaybookId, setSelectedPlaybookId] = useState<string | null>(null);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [playbookModalOpen, setPlaybookModalOpen] = useState(false);
  const [attachedFiles, setAttachedFiles] = useState<File[]>([]);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [launching, setLaunching] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    let active = true;
    const poll = async () => {
      try {
        const [stRes, brRes, pbRes, llmRes] = await Promise.all([
          fetch("/api/cluster/status", { cache: "no-store" }),
          fetch("/api/briefs", { cache: "no-store" }),
          fetch("/api/playbooks", { cache: "no-store" }),
          fetch("/api/settings/llm", { cache: "no-store" }),
        ]);
        if (stRes.ok && active) setStatus((await stRes.json()) as ClusterStatus);
        if (brRes.ok && active) {
          const b = (await brRes.json()) as { briefs?: PublicBriefEntry[] };
          setPublicBriefs(b.briefs ?? []);
        }
        if (pbRes.ok && active) {
          const p = (await pbRes.json()) as { playbooks?: ResearchPlaybookView[] };
          if (Array.isArray(p.playbooks) && p.playbooks.length > 0) {
            setPlaybooks(p.playbooks);
          }
        }
        if (llmRes.ok && active) {
          const llm = (await llmRes.json()) as PublicLlmSettings;
          setLlmSettings(llm);
          setModel((prev) =>
            prev && llm.availableModels.includes(prev) ? prev : llm.model,
          );
        }
      } catch {
        // ignore transient errors
      }
    };
    void poll();
    const timer = setInterval(() => void poll(), 4000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const launchSession = async (text: string, playbookOverride?: string | null) => {
    const clean = text.trim();
    if (!clean || launching) return;
    setLaunching(true);
    setUploadError(null);
    const chatId = generateChatId();
    const activePb = playbookOverride !== undefined ? playbookOverride : selectedPlaybookId;

    try {
      for (const file of attachedFiles) {
        const fd = new FormData();
        fd.append("file", file);
        const res = await fetch(`/api/sources/${encodeURIComponent(chatId)}`, {
          method: "POST",
          body: fd,
        });
        if (!res.ok) {
          const errJson = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errJson.error || `Failed to upload ${file.name}`);
        }
      }
      const qs = new URLSearchParams({ prompt: clean, model });
      if (activePb) qs.set("playbook", activePb);
      router.push(`/w/${chatId}?${qs.toString()}`);
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : "Failed to upload attached source");
      setLaunching(false);
    }
  };

  const deleteCustomPlaybook = async (id: string) => {
    await fetch(`/api/playbooks?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    setPlaybooks((prev) => prev.filter((p) => p.id !== id));
    if (selectedPlaybookId === id) setSelectedPlaybookId(null);
  };

  const uniqueRecentKeys = Array.from(
    new Map((status?.recentSessions ?? []).map((s) => [s.key, s])).values(),
  ).slice(0, 6);

  const healthyCount = status?.healthyNodeCount ?? 0;
  const activePlaybook = playbooks.find((p) => p.id === selectedPlaybookId) ?? null;

  return (
    <div className="wm-grid-bg flex min-h-screen flex-col">
      {/* Slim 48px Top Bar */}
      <header className="sticky top-0 z-20 flex h-12 items-center justify-between border-b border-white/[0.07] bg-[#08090b]/85 px-6 backdrop-blur-md">
        <div className="flex items-center gap-2">
          <span className="text-sm font-bold text-primary">△</span>
          <span className="text-[14.5px] font-semibold tracking-tight text-foreground">
            Waymark
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setLlmSettingsOpen(true)}
            title="Configure LLM Provider, Model & API Key"
            className="mono text-[11.5px]"
          >
            <Sliders className="h-3.5 w-3.5 text-primary" />
            <span>
              {llmSettings ? `${llmSettings.providerName} · ${llmSettings.model}` : "LLM Settings"}
            </span>
            {llmSettings && llmSettings.requiresApiKey && !llmSettings.hasApiKey && (
              <span className="h-1.5 w-1.5 rounded-full bg-amber-400" title="API key not configured" />
            )}
          </Button>

          <Button variant="ghost" size="sm" onClick={() => setMemoryOpen(true)}>
            <Brain className="h-3.5 w-3.5" />
            Memory
          </Button>

          <Button asChild variant="ghost" size="sm">
            <Link href="/ops">
              <Terminal className="h-3.5 w-3.5" />
              Observatory
            </Link>
          </Button>

          <Separator orientation="vertical" className="mx-1" />

          <Popover>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="sm" className="mono text-[11.5px] text-foreground/85">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    healthyCount >= 2 ? "bg-emerald-400" : "bg-amber-400"
                  }`}
                />
                {status ? `${healthyCount}/2 nodes · ${status.rangeCount} ranges` : "connecting…"}
              </Button>
            </PopoverTrigger>
            <PopoverContent>
              <div className="mb-2 text-xs font-semibold text-foreground">Live Cluster</div>
              <div className="mono flex flex-col gap-1.5 text-[11.5px]">
                {(status?.nodes ?? []).map((n) => (
                  <div key={n.id} className="flex items-center justify-between">
                    <span className="flex items-center gap-1.5 text-foreground/85">
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${
                          n.healthy ? "bg-emerald-400" : "bg-red-500"
                        }`}
                      />
                      {n.id}
                    </span>
                    <span className="text-muted-foreground">
                      {n.healthy ? `${n.latencyMs ?? 2}ms` : "down"}
                    </span>
                  </div>
                ))}
                <Separator className="my-1" />
                <div className="text-[10.5px] text-muted-foreground">
                  1× S3 Bucket · 0 DBs · 0 Redis
                </div>
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[940px] flex-1 px-6 pb-14 pt-9">
        {/* Focused Editorial Hero */}
        <div className="mb-6 text-center">
          <h1 className="mb-2.5 text-3xl font-semibold tracking-tight text-foreground sm:text-[2.65rem] sm:leading-[1.12]">
            Deep research agents that outlive your servers.
          </h1>
          <p className="mx-auto max-w-[560px] text-[14.5px] leading-relaxed text-muted-foreground">
            Plan-first multi-agent research with structured matrices, slide decks, S3-verified
            citations, and live <span className="mono text-[13px] text-foreground/85">kill -9</span>{" "}
            failover on Cairnflow.
          </p>
        </div>

        {/* Mission Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void launchSession(prompt);
          }}
          className="mb-8 rounded-xl border border-white/12 bg-secondary p-4 pb-3"
        >
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                e.preventDefault();
                void launchSession(prompt);
              }
            }}
            rows={3}
            placeholder="Describe a technical research question, compare architectures, or paste docs / GitHub URLs…"
            className="w-full resize-none border-0 bg-transparent text-[15px] leading-relaxed text-foreground placeholder:text-muted-foreground/70 focus:outline-none"
          />

          {(activePlaybook || attachedFiles.length > 0 || uploadError) && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {activePlaybook && (
                <Badge variant="accent">
                  <BookMarked className="h-3 w-3" />
                  Playbook: {activePlaybook.name}
                  <button
                    type="button"
                    onClick={() => setSelectedPlaybookId(null)}
                    aria-label="Clear playbook"
                    className="ml-0.5 cursor-pointer hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              )}
              {attachedFiles.map((f) => (
                <Badge key={`${f.name}-${f.size}`} variant="success" className="mono">
                  <FileText className="h-3 w-3" />
                  {f.name} ({Math.max(1, Math.round(f.size / 1024))} KB)
                  <button
                    type="button"
                    onClick={() => setAttachedFiles((prev) => prev.filter((item) => item !== f))}
                    className="ml-0.5 cursor-pointer hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                </Badge>
              ))}
              {uploadError && <span className="text-xs text-red-400">{uploadError}</span>}
            </div>
          )}

          <input
            ref={fileInputRef}
            type="file"
            multiple
            accept=".md,.markdown,.txt,.pdf,.csv,.json,.yaml,.yml"
            className="hidden"
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              if (files.length > 0) {
                setAttachedFiles((prev) => [...prev, ...files].slice(0, 5));
                setUploadError(null);
              }
              e.target.value = "";
            }}
          />

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2.5 border-t border-white/[0.07] pt-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              <Select
                value={model || llmSettings?.model || "gpt-4.1"}
                onValueChange={setModel}
              >
                <SelectTrigger className="mono h-7 min-w-[140px] gap-1.5 px-2 text-[11.5px]">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <Cpu className="h-3 w-3 shrink-0 text-muted-foreground" />
                    <span className="truncate">
                      <SelectValue placeholder="Select model" />
                    </span>
                  </div>
                </SelectTrigger>
                <SelectContent align="start">
                  <SelectGroup>
                    <SelectLabel>{llmSettings?.providerName ?? "Models"}</SelectLabel>
                    {(llmSettings?.availableModels.length
                      ? llmSettings.availableModels
                      : [model || "gpt-4.1"]
                    )
                      .filter(Boolean)
                      .map((m) => (
                        <SelectItem key={m} value={m} className="mono text-[11.5px]">
                          {m}
                        </SelectItem>
                      ))}
                  </SelectGroup>
                </SelectContent>
              </Select>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => setLlmSettingsOpen(true)}
                title="Change LLM provider, base URL, or API key"
              >
                <Sliders className="h-3 w-3" />
                Provider
              </Button>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-active={attachedFiles.length > 0}
                onClick={() => fileInputRef.current?.click()}
              >
                <Paperclip className="h-3 w-3" />
                {attachedFiles.length > 0 ? `${attachedFiles.length} attached` : "Attach PDF / MD"}
              </Button>
            </div>

            <Button type="submit" disabled={!prompt.trim() || launching}>
              {launching ? "Launching…" : "Launch Mission"}
              <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
        </form>

        {/* Research Playbooks */}
        <section className="mb-9">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[13.5px] font-semibold text-foreground">Research Playbooks</h2>
            <Button variant="ghost" size="sm" onClick={() => setPlaybookModalOpen(true)}>
              <Plus className="h-3.5 w-3.5" />
              New Playbook
            </Button>
          </div>

          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
            {playbooks.map((pb) => {
              const selected = selectedPlaybookId === pb.id;
              return (
                <Card
                  key={pb.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => {
                    setSelectedPlaybookId(pb.id);
                    setPrompt(pb.promptTemplate);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      setSelectedPlaybookId(pb.id);
                      setPrompt(pb.promptTemplate);
                    }
                  }}
                  className={`flex cursor-pointer flex-col gap-2 p-4 transition-colors hover:border-white/20 hover:bg-secondary/80 ${
                    selected ? "border-amber-400/55 bg-secondary/70" : ""
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-medium text-muted-foreground">
                      {pb.category}
                    </span>
                    {!pb.builtIn && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-6 w-6"
                        onClick={(e) => {
                          e.stopPropagation();
                          void deleteCustomPlaybook(pb.id);
                        }}
                        aria-label="Delete custom playbook"
                      >
                        <Trash2 className="h-3 w-3" />
                      </Button>
                    )}
                  </div>

                  <div className="text-[14.5px] font-semibold text-foreground">{pb.name}</div>
                  <p className="line-clamp-2 text-[12.5px] leading-relaxed text-muted-foreground">
                    {pb.description}
                  </p>

                  <div className="mt-auto flex items-center justify-between pt-2">
                    <span className="mono text-[10.5px] text-muted-foreground/75">
                      {pb.deliverables.join(" · ")}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      disabled={launching}
                      className="text-primary hover:text-primary"
                      onClick={(e) => {
                        e.stopPropagation();
                        void launchSession(pb.promptTemplate, pb.id);
                      }}
                    >
                      Run <ArrowRight className="h-3 w-3" />
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        </section>

        {/* Bottom 2-Column Dock */}
        {(publicBriefs.length > 0 || uniqueRecentKeys.length > 0) && (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {publicBriefs.length > 0 && (
              <section>
                <div className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-foreground">
                  <BookOpen className="h-3.5 w-3.5 text-muted-foreground" />
                  Published Briefs
                </div>
                <Card className="divide-y divide-white/[0.06] overflow-hidden">
                  {publicBriefs.slice(0, 5).map((b) => (
                    <Link
                      key={b.slug}
                      href={`/brief/${b.slug}`}
                      className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 text-[13px] transition-colors hover:bg-white/[0.03]"
                    >
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="mono text-[11px] text-muted-foreground">v{b.version}</span>
                        <span className="truncate text-foreground">{b.title}</span>
                      </div>
                      <span className="shrink-0 text-xs text-muted-foreground">Open →</span>
                    </Link>
                  ))}
                </Card>
              </section>
            )}

            {uniqueRecentKeys.length > 0 && (
              <section>
                <div className="mb-2 flex items-center gap-1.5 text-[13px] font-semibold text-foreground">
                  <Radio className="h-3.5 w-3.5 text-muted-foreground" />
                  Recent Sessions
                </div>
                <Card className="divide-y divide-white/[0.06] overflow-hidden">
                  {uniqueRecentKeys.map((sess) => (
                    <Link
                      key={sess.key}
                      href={`/w/${sess.key}`}
                      className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 text-[13px] transition-colors hover:bg-white/[0.03]"
                    >
                      <div className="flex items-center gap-2">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            sess.status === "suspended"
                              ? "bg-blue-400"
                              : sess.status === "failed"
                                ? "bg-red-500"
                                : sess.class === "active"
                                  ? "bg-amber-400"
                                  : "bg-zinc-500"
                          }`}
                        />
                        <span className="mono text-xs text-foreground">{sess.key}</span>
                        <span className="text-[11.5px] text-muted-foreground">{sess.status}</span>
                      </div>
                      <span className="mono text-[11px] text-muted-foreground">r{sess.range} →</span>
                    </Link>
                  ))}
                </Card>
              </section>
            )}
          </div>
        )}
      </main>

      <footer className="mono border-t border-white/[0.07] px-6 py-3.5 text-center text-[11px] text-muted-foreground/75">
        Waymark · Powered by Cairnflow v0.1.0-beta.2 · 2 stateless nodes · 1× S3 bucket · 0 databases
      </footer>

      <MemoryDrawer open={memoryOpen} onClose={() => setMemoryOpen(false)} />
      <LlmSettingsModal
        open={llmSettingsOpen}
        onClose={() => setLlmSettingsOpen(false)}
        onSaved={(next) => {
          setLlmSettings(next);
          setModel(next.model);
        }}
      />
      {playbookModalOpen && (
        <PlaybookModal
          onClose={() => setPlaybookModalOpen(false)}
          onSaved={(pb) => {
            setPlaybooks((prev) => [...prev.filter((p) => p.id !== pb.id), pb]);
            setSelectedPlaybookId(pb.id);
            setPrompt(pb.promptTemplate);
          }}
        />
      )}
    </div>
  );
}
