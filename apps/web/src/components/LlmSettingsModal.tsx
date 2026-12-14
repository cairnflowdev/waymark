"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ExternalLink,
  KeyRound,
  Loader2,
  RotateCcw,
  Search,
  ShieldCheck,
  Sliders,
  Sparkles,
  Wifi,
  XCircle,
} from "lucide-react";
import type {
  LlmConnectionTestResult,
  LlmProviderId,
  LlmProviderPreset,
  PublicLlmSettings,
} from "@/lib/llm-settings";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Separator } from "@/components/ui/separator";

interface LlmSettingsModalProps {
  open: boolean;
  onClose: () => void;
  onSaved?: (settings: PublicLlmSettings) => void;
}

export function LlmSettingsModal({ open, onClose, onSaved }: LlmSettingsModalProps) {
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [resetting, setResetting] = useState(false);

  const [serverSettings, setServerSettings] = useState<PublicLlmSettings | null>(null);
  const [providerId, setProviderId] = useState<LlmProviderId>("openai");
  const [baseUrl, setBaseUrl] = useState("");
  const [model, setModel] = useState("");
  const [specialistModel, setSpecialistModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [tavilyApiKey, setTavilyApiKey] = useState("");
  const [showSearchOptions, setShowSearchOptions] = useState(false);

  const [error, setError] = useState<string | null>(null);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<LlmConnectionTestResult | null>(null);

  const hydrateFromSettings = useCallback((data: PublicLlmSettings) => {
    setServerSettings(data);
    setProviderId(data.providerId);
    setBaseUrl(data.baseUrl);
    setModel(data.model);
    setSpecialistModel(data.specialistModel);
    setApiKey("");
    setTavilyApiKey("");
  }, []);

  const loadSettings = useCallback(async () => {
    setLoading(true);
    setError(null);
    setSaveNotice(null);
    setTestResult(null);
    try {
      const res = await fetch("/api/settings/llm", { cache: "no-store" });
      const data = (await res.json()) as PublicLlmSettings & { error?: string };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      hydrateFromSettings(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load LLM settings.");
    } finally {
      setLoading(false);
    }
  }, [hydrateFromSettings]);

  useEffect(() => {
    if (open) {
      void loadSettings();
    }
  }, [open, loadSettings]);

  const presets = useMemo<readonly LlmProviderPreset[]>(
    () => serverSettings?.presets ?? [],
    [serverSettings],
  );

  const activePreset = useMemo(
    () => presets.find((p) => p.id === providerId) ?? null,
    [presets, providerId],
  );

  const handleSelectProvider = (preset: LlmProviderPreset) => {
    setProviderId(preset.id);
    setTestResult(null);
    setError(null);
    setSaveNotice(null);
    if (preset.id === serverSettings?.providerId) {
      setBaseUrl(serverSettings.baseUrl);
      setModel(serverSettings.model);
      setSpecialistModel(serverSettings.specialistModel);
      return;
    }
    if (preset.baseUrl) setBaseUrl(preset.baseUrl);
    if (preset.defaultModel) setModel(preset.defaultModel);
    setSpecialistModel(preset.defaultSpecialistModel || preset.defaultModel || "");
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setError(null);
    setTestResult(null);
    try {
      const res = await fetch("/api/settings/llm/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerId,
          baseUrl: baseUrl.trim(),
          model: model.trim(),
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        }),
      });
      const data = (await res.json()) as LlmConnectionTestResult;
      setTestResult(data);
    } catch (err) {
      setTestResult({
        ok: false,
        latencyMs: 0,
        status: 0,
        providerId,
        model: model.trim(),
        error: err instanceof Error ? err.message : "Connection test failed",
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setSaveNotice(null);
    try {
      const res = await fetch("/api/settings/llm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          providerId,
          baseUrl: baseUrl.trim(),
          model: model.trim(),
          specialistModel: specialistModel.trim() || model.trim(),
          ...(apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
          ...(tavilyApiKey.trim() ? { tavilyApiKey: tavilyApiKey.trim() } : {}),
        }),
      });
      const data = (await res.json()) as PublicLlmSettings & { error?: string };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      hydrateFromSettings(data);
      setSaveNotice("Saved to ephemeral server memory — active immediately for new runs.");
      onSaved?.(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save LLM settings.");
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    setResetting(true);
    setError(null);
    setSaveNotice(null);
    setTestResult(null);
    try {
      const res = await fetch("/api/settings/llm", { method: "DELETE" });
      const data = (await res.json()) as PublicLlmSettings & { error?: string };
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      hydrateFromSettings(data);
      setSaveNotice("Reverted to .env server defaults.");
      onSaved?.(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to reset LLM settings.");
    } finally {
      setResetting(false);
    }
  };

  const sameProviderAsServer = serverSettings?.providerId === providerId;
  const effectiveHasKey = Boolean(apiKey.trim()) || (sameProviderAsServer && Boolean(serverSettings?.hasApiKey));

  return (
    <Dialog open={open} onOpenChange={(isOpen) => { if (!isOpen) onClose(); }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <div className="flex items-center gap-2">
            <Sliders className="h-4 w-4 text-primary" />
            <DialogTitle>LLM Provider &amp; Model Settings</DialogTitle>
            {serverSettings && (
              <Badge variant={serverSettings.source === "runtime" ? "accent" : "default"} className="mono text-[10px]">
                {serverSettings.source === "runtime" ? "Runtime Override" : ".env Default"}
              </Badge>
            )}
          </div>
          <DialogDescription>
            Switch providers or models in one click. Works with any OpenAI-compatible API, cloud or local.
          </DialogDescription>
        </DialogHeader>

        {loading && !serverSettings ? (
          <div className="flex items-center justify-center gap-2 py-12 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin text-primary" />
            Loading active provider configuration…
          </div>
        ) : (
          <div className="flex flex-col gap-4 px-5 py-4">
            {/* Provider Preset Grid */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <label className="mono text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Provider Preset
                </label>
                {activePreset?.docsUrl && (
                  <a
                    href={activePreset.docsUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="mono inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                  >
                    Get API key
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>

              <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                {presets.map((preset) => {
                  const selected = preset.id === providerId;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectProvider(preset)}
                      className={`flex flex-col items-start gap-0.5 rounded-lg border px-2.5 py-2 text-left transition-colors ${
                        selected
                          ? "border-primary/60 bg-primary/10 text-foreground"
                          : "border-white/[0.08] bg-white/[0.02] text-muted-foreground hover:border-white/20 hover:bg-white/[0.04] hover:text-foreground"
                      }`}
                    >
                      <span className="text-xs font-medium leading-tight">{preset.shortName}</span>
                      <span className="mono truncate w-full text-[10px] text-muted-foreground">
                        {preset.defaultModel || "custom endpoint"}
                      </span>
                    </button>
                  );
                })}
              </div>

              {activePreset?.note && (
                <p className="text-[11.5px] text-muted-foreground">{activePreset.note}</p>
              )}
            </div>

            <Separator />

            {/* Endpoint + API Key */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label className="mono text-[11px] font-medium text-muted-foreground">
                  Base URL
                </label>
                <Input
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder="https://api.openai.com/v1"
                  className="mono text-xs"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label className="mono inline-flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
                    <KeyRound className="h-3 w-3" />
                    API Key
                    {!activePreset?.requiresApiKey && (
                      <span className="text-[10px] opacity-70">(optional)</span>
                    )}
                  </label>
                  {sameProviderAsServer && serverSettings?.hasApiKey && !apiKey && (
                    <span className="mono text-[10.5px] text-emerald-400">
                      Set ({serverSettings.apiKeyPreview})
                    </span>
                  )}
                </div>
                <Input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder={
                    sameProviderAsServer && serverSettings?.hasApiKey
                      ? "Leave blank to keep existing key"
                      : activePreset?.requiresApiKey
                        ? "sk-..."
                        : "Not required for local Ollama"
                  }
                  autoComplete="off"
                  className="mono text-xs"
                />
              </div>
            </div>

            {/* Primary & Specialist Model */}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label className="mono text-[11px] font-medium text-muted-foreground">
                  Primary Model (Coordinator &amp; Brief)
                </label>
                <Input
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder="gpt-4.1"
                  className="mono text-xs"
                />
                {activePreset && activePreset.models.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-0.5">
                    {activePreset.models.map((m) => (
                      <button
                        key={m}
                        type="button"
                        onClick={() => setModel(m)}
                        className={`mono rounded border px-1.5 py-0.5 text-[10px] transition-colors ${
                          model === m
                            ? "border-primary/60 bg-primary/15 text-primary"
                            : "border-white/10 bg-white/[0.02] text-muted-foreground hover:border-white/25 hover:text-foreground"
                        }`}
                      >
                        {m}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label className="mono text-[11px] font-medium text-muted-foreground">
                  Fast / Specialist Model (Sub-Agents &amp; Radar)
                </label>
                <Input
                  value={specialistModel}
                  onChange={(e) => setSpecialistModel(e.target.value)}
                  placeholder={model || "gpt-4.1-mini"}
                  className="mono text-xs"
                />
                <p className="text-[11px] text-muted-foreground">
                  Used for the 4 parallel Specialist Sub-Agents &amp; Living Radar summaries.
                </p>
              </div>
            </div>

            {/* Optional Web Search Override */}
            <div className="rounded-lg border border-white/[0.08] bg-white/[0.02] px-3 py-2">
              <button
                type="button"
                onClick={() => setShowSearchOptions((v) => !v)}
                className="flex w-full items-center justify-between text-left"
              >
                <span className="mono inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                  <Search className="h-3 w-3 text-primary" />
                  Web Search Engine:
                  <strong className="text-foreground">
                    {tavilyApiKey.trim() || serverSettings?.hasTavilyKey
                      ? "Tavily"
                      : /api\.z\.ai/i.test(baseUrl) && effectiveHasKey
                        ? "Z.ai search-prime + Web Reader + Zread"
                        : "DuckDuckGo (free fallback)"}
                  </strong>
                </span>
                <span className="mono text-[10.5px] text-primary">
                  {showSearchOptions ? "Hide" : "Configure Tavily"}
                </span>
              </button>

              {showSearchOptions && (
                <div className="mt-2.5 flex flex-col gap-1.5 border-t border-white/[0.06] pt-2.5">
                  <div className="flex items-center justify-between">
                    <label className="mono text-[11px] text-muted-foreground">
                      Tavily API Key (optional — recommended for non-Z.ai providers)
                    </label>
                    {serverSettings?.hasTavilyKey && !tavilyApiKey && (
                      <span className="mono text-[10.5px] text-emerald-400">Configured</span>
                    )}
                  </div>
                  <Input
                    type="password"
                    value={tavilyApiKey}
                    onChange={(e) => setTavilyApiKey(e.target.value)}
                    placeholder={
                      serverSettings?.hasTavilyKey
                        ? "Leave blank to keep existing Tavily key"
                        : "tvly-..."
                    }
                    autoComplete="off"
                    className="mono text-xs"
                  />
                </div>
              )}
            </div>

            {/* Security Guarantee Banner */}
            <div className="flex items-start gap-2 rounded-lg border border-emerald-500/20 bg-emerald-500/[0.06] px-3 py-2 text-[11.5px] text-emerald-200/90">
              <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
              <span>
                <strong>Zero-Secret Journal Guarantee:</strong> API keys stay exclusively in ephemeral
                local server memory and are <strong>never</strong> written to Cairnflow journals,
                Virtual Objects, S3 artifacts, or browser storage.
              </span>
            </div>

            {/* Live Connection Test Result */}
            {testResult && (
              <div
                className={`flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
                  testResult.ok
                    ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
                    : "border-destructive/40 bg-destructive/10 text-red-200"
                }`}
              >
                {testResult.ok ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                ) : (
                  <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-destructive" />
                )}
                <div className="flex flex-col gap-0.5">
                  <span className="mono font-medium">
                    {testResult.ok
                      ? `Connected to ${testResult.model} in ${testResult.latencyMs}ms`
                      : `Connection failed (${testResult.status || "network"})`}
                  </span>
                  <span className="text-[11px] opacity-90">
                    {testResult.ok ? `Reply: "${testResult.reply}"` : testResult.error}
                  </span>
                </div>
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-red-200">
                {error}
              </div>
            )}

            {saveNotice && (
              <div className="flex items-center gap-2 rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-xs text-amber-100">
                <Sparkles className="h-3.5 w-3.5 shrink-0 text-primary" />
                {saveNotice}
              </div>
            )}
          </div>
        )}

        <DialogFooter className="flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void handleTestConnection()}
              disabled={testing || loading || !baseUrl.trim() || !model.trim()}
            >
              {testing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Wifi className="h-3.5 w-3.5" />}
              Test Connection
            </Button>

            {serverSettings?.source === "runtime" && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void handleReset()}
                disabled={resetting}
              >
                {resetting ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="h-3.5 w-3.5" />
                )}
                Reset to .env
              </Button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button type="button" variant="ghost" size="sm" onClick={onClose}>
              Close
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => void handleSave()}
              disabled={saving || loading || !baseUrl.trim() || !model.trim()}
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Settings
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
