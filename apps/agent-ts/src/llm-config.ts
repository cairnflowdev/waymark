import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { config } from "./env.ts";

export type LlmProviderId =
  | "openai"
  | "anthropic"
  | "google"
  | "zai"
  | "openrouter"
  | "ollama"
  | "custom";

export interface LlmProviderPreset {
  readonly id: LlmProviderId;
  readonly name: string;
  readonly shortName: string;
  readonly baseUrl: string;
  readonly defaultModel: string;
  readonly defaultSpecialistModel: string;
  readonly models: readonly string[];
  readonly requiresApiKey: boolean;
  readonly docsUrl: string;
  readonly note: string;
}

export const LLM_PROVIDER_PRESETS: readonly LlmProviderPreset[] = [
  {
    id: "openai",
    name: "OpenAI",
    shortName: "OpenAI",
    baseUrl: "https://api.openai.com/v1",
    defaultModel: "gpt-4.1",
    defaultSpecialistModel: "gpt-4.1-mini",
    models: ["gpt-4.1", "gpt-4.1-mini", "o4-mini", "gpt-4o", "gpt-4o-mini"],
    requiresApiKey: true,
    docsUrl: "https://platform.openai.com/api-keys",
    note: "Official OpenAI Chat Completions API.",
  },
  {
    id: "anthropic",
    name: "Anthropic (OpenAI-Compat)",
    shortName: "Anthropic",
    baseUrl: "https://api.anthropic.com/v1",
    defaultModel: "claude-sonnet-4-20250514",
    defaultSpecialistModel: "claude-3-5-haiku-latest",
    models: ["claude-sonnet-4-20250514", "claude-3-7-sonnet-latest", "claude-3-5-haiku-latest"],
    requiresApiKey: true,
    docsUrl: "https://console.anthropic.com/settings/keys",
    note: "Uses Anthropic's native OpenAI-compatible endpoint.",
  },
  {
    id: "google",
    name: "Google Gemini",
    shortName: "Gemini",
    baseUrl: "https://generativelanguage.googleapis.com/v1beta/openai",
    defaultModel: "gemini-2.5-pro",
    defaultSpecialistModel: "gemini-2.5-flash",
    models: ["gemini-2.5-pro", "gemini-2.5-flash", "gemini-2.0-flash"],
    requiresApiKey: true,
    docsUrl: "https://aistudio.google.com/apikey",
    note: "Uses Gemini's official OpenAI-compatible endpoint.",
  },
  {
    id: "zai",
    name: "Z.ai (GLM Coding API)",
    shortName: "Z.ai",
    baseUrl: "https://api.z.ai/api/coding/paas/v4",
    defaultModel: "glm-5.4",
    defaultSpecialistModel: "glm-5.3-flash",
    models: ["glm-5.4", "glm-5.3-flash", "glm-4.7", "glm-4.5-air"],
    requiresApiKey: true,
    docsUrl: "https://z.ai/manage-apikey/apikey-list",
    note: "Unlocks built-in Z.ai Web Search, Web Reader & Zread GitHub MCP.",
  },
  {
    id: "openrouter",
    name: "OpenRouter",
    shortName: "OpenRouter",
    baseUrl: "https://openrouter.ai/api/v1",
    defaultModel: "anthropic/claude-sonnet-4",
    defaultSpecialistModel: "google/gemini-2.5-flash",
    models: [
      "anthropic/claude-sonnet-4",
      "openai/gpt-4.1",
      "google/gemini-2.5-pro",
      "google/gemini-2.5-flash",
      "deepseek/deepseek-r1",
    ],
    requiresApiKey: true,
    docsUrl: "https://openrouter.ai/keys",
    note: "Access 300+ models through one unified API key.",
  },
  {
    id: "ollama",
    name: "Ollama (Local)",
    shortName: "Ollama",
    baseUrl: "http://127.0.0.1:11434/v1",
    defaultModel: "qwen3:32b",
    defaultSpecialistModel: "qwen3:8b",
    models: ["qwen3:32b", "qwen3:8b", "llama3.3", "deepseek-r1:14b"],
    requiresApiKey: false,
    docsUrl: "https://ollama.com/",
    note: "Local inference — no API key required.",
  },
  {
    id: "custom",
    name: "Custom OpenAI-Compatible",
    shortName: "Custom",
    baseUrl: "",
    defaultModel: "",
    defaultSpecialistModel: "",
    models: [],
    requiresApiKey: false,
    docsUrl: "",
    note: "Any vLLM, LiteLLM, Groq, Together, DeepSeek, or self-hosted gateway.",
  },
];

export interface LlmRuntimeConfig {
  readonly providerId: LlmProviderId;
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
  readonly specialistModel: string;
  readonly tavilyApiKey: string;
  readonly source: "env" | "runtime";
}

export interface PublicLlmSettings {
  readonly providerId: LlmProviderId;
  readonly providerName: string;
  readonly baseUrl: string;
  readonly model: string;
  readonly specialistModel: string;
  readonly availableModels: readonly string[];
  readonly hasApiKey: boolean;
  readonly apiKeyPreview: string;
  readonly requiresApiKey: boolean;
  readonly hasTavilyKey: boolean;
  readonly zaiToolsEnabled: boolean;
  readonly source: "env" | "runtime";
  readonly presets: readonly LlmProviderPreset[];
}

export interface UpdateLlmSettingsInput {
  readonly providerId?: LlmProviderId;
  readonly baseUrl?: string;
  readonly apiKey?: string;
  readonly clearApiKey?: boolean;
  readonly model?: string;
  readonly specialistModel?: string;
  readonly tavilyApiKey?: string;
  readonly clearTavilyKey?: boolean;
}

export function inferProviderId(baseUrl: string): LlmProviderId {
  const lower = baseUrl.toLowerCase();
  if (lower.includes("api.openai.com")) return "openai";
  if (lower.includes("api.anthropic.com")) return "anthropic";
  if (lower.includes("generativelanguage.googleapis.com")) return "google";
  if (lower.includes("api.z.ai") || lower.includes("bigmodel.cn")) return "zai";
  if (lower.includes("openrouter.ai")) return "openrouter";
  if (lower.includes(":11434") || lower.includes("ollama")) return "ollama";
  return "custom";
}

export function getPreset(id: LlmProviderId): LlmProviderPreset {
  return LLM_PROVIDER_PRESETS.find((p) => p.id === id) ?? LLM_PROVIDER_PRESETS[LLM_PROVIDER_PRESETS.length - 1];
}

function maskKey(key: string): string {
  const trimmed = key.trim();
  if (!trimmed) return "";
  if (trimmed.length <= 8) return "••••••••";
  return `${trimmed.slice(0, 4)}••••${trimmed.slice(-4)}`;
}

function getEnvDefaultConfig(): LlmRuntimeConfig {
  const baseUrl = config.llmBaseUrl.replace(/\/+$/, "");
  const providerId = inferProviderId(baseUrl);
  const preset = getPreset(providerId);
  const model = config.llmModel.trim() || preset.defaultModel || "gpt-4.1";
  const specialistModel =
    config.llmSpecialistModel.trim() ||
    (preset.models.includes(model) && preset.defaultSpecialistModel ? preset.defaultSpecialistModel : model);

  return {
    providerId,
    baseUrl,
    apiKey: config.llmApiKey,
    model,
    specialistModel,
    tavilyApiKey: config.tavilyApiKey,
    source: "env",
  };
}

/**
 * Ephemeral in-memory vault for runtime LLM settings overrides.
 * NEVER persisted to Cairnflow Virtual Objects, journals, or S3 artifacts.
 */
let runtimeOverride: LlmRuntimeConfig | null = null;

export function getActiveLlmConfig(): LlmRuntimeConfig {
  return runtimeOverride ?? getEnvDefaultConfig();
}

export function getPublicLlmSettings(): PublicLlmSettings {
  const active = getActiveLlmConfig();
  const preset = getPreset(active.providerId);
  const modelsSet = new Set<string>();
  if (active.model) modelsSet.add(active.model);
  if (active.specialistModel) modelsSet.add(active.specialistModel);
  for (const m of preset.models) {
    if (m) modelsSet.add(m);
  }
  return {
    providerId: active.providerId,
    providerName: preset.shortName,
    baseUrl: active.baseUrl,
    model: active.model,
    specialistModel: active.specialistModel,
    availableModels: [...modelsSet],
    hasApiKey: Boolean(active.apiKey.trim()),
    apiKeyPreview: maskKey(active.apiKey),
    requiresApiKey: preset.requiresApiKey,
    hasTavilyKey: Boolean(active.tavilyApiKey.trim()),
    zaiToolsEnabled: Boolean(active.apiKey.trim()) && /api\.z\.ai/i.test(active.baseUrl),
    source: active.source,
    presets: LLM_PROVIDER_PRESETS,
  };
}

export function updateRuntimeLlmSettings(input: UpdateLlmSettingsInput): PublicLlmSettings {
  const current = getActiveLlmConfig();
  const nextProviderId: LlmProviderId =
    input.providerId && LLM_PROVIDER_PRESETS.some((p) => p.id === input.providerId)
      ? input.providerId
      : input.baseUrl
        ? inferProviderId(input.baseUrl)
        : current.providerId;
  const preset = getPreset(nextProviderId);

  const rawBaseUrl = (input.baseUrl ?? "").trim().replace(/\/+$/, "");
  const nextBaseUrl = rawBaseUrl || preset.baseUrl || current.baseUrl;
  if (!/^https?:\/\//i.test(nextBaseUrl)) {
    throw new Error("Base URL must start with http:// or https://");
  }

  const nextModel = (input.model ?? "").trim() || preset.defaultModel || current.model;
  if (!nextModel) {
    throw new Error("Primary model ID is required.");
  }

  const nextSpecialistModel =
    (input.specialistModel ?? "").trim() ||
    (nextProviderId !== current.providerId ? preset.defaultSpecialistModel || nextModel : current.specialistModel || nextModel);

  const nextApiKey = input.clearApiKey
    ? ""
    : typeof input.apiKey === "string" && input.apiKey.trim().length > 0
      ? input.apiKey.trim()
      : nextProviderId === current.providerId
        ? current.apiKey
        : preset.requiresApiKey
          ? current.apiKey
          : "";

  const nextTavilyKey = input.clearTavilyKey
    ? ""
    : typeof input.tavilyApiKey === "string" && input.tavilyApiKey.trim().length > 0
      ? input.tavilyApiKey.trim()
      : current.tavilyApiKey;

  runtimeOverride = {
    providerId: nextProviderId,
    baseUrl: nextBaseUrl,
    apiKey: nextApiKey,
    model: nextModel,
    specialistModel: nextSpecialistModel,
    tavilyApiKey: nextTavilyKey,
    source: "runtime",
  };

  return getPublicLlmSettings();
}

export function resetRuntimeLlmSettings(): PublicLlmSettings {
  runtimeOverride = null;
  return getPublicLlmSettings();
}

function resolveModelId(requestedModel: string | undefined, fallback: string): string {
  const trimmed = (requestedModel ?? "").trim();
  if (!trimmed) return fallback;
  // Guard against stale model IDs from another provider session when provider changed
  const active = getActiveLlmConfig();
  if (active.providerId !== "zai" && /^glm-5\./i.test(trimmed)) {
    return fallback;
  }
  return trimmed;
}

export function createResearchChatModel(requestedModel?: string) {
  const active = getActiveLlmConfig();
  const modelId = resolveModelId(requestedModel, active.model);
  const headers: Record<string, string> = {};
  if (active.providerId === "openrouter") {
    headers["HTTP-Referer"] = "https://github.com/cairnflowdev/waymark";
    headers["X-Title"] = "Waymark Research Studio";
  }

  const isZai = active.providerId === "zai" || /api\.z\.ai/i.test(active.baseUrl);
  const provider = createOpenAICompatible({
    name: `waymark-${active.providerId}`,
    baseURL: active.baseUrl,
    apiKey: active.apiKey || "ollama",
    headers,
    includeUsage: true,
    ...(isZai
      ? {
          // @ai-sdk/openai-compatible@3.0.65 round-trips `reasoning_content` on every assistant turn;
          // setting `clear_thinking: false` enables Z.ai Preserved Thinking so multi-step tool loops
          // stay coherent without sampling collapse.
          transformRequestBody: (body) => ({
            ...body,
            thinking: { type: "enabled", clear_thinking: false },
          }),
        }
      : {}),
  });

  return {
    modelId,
    providerId: active.providerId,
    chatModel: provider.chatModel(modelId),
  };
}

export function createSpecialistChatModel(requestedModel?: string) {
  const active = getActiveLlmConfig();
  const fallback = active.specialistModel || active.model;
  const modelId = resolveModelId(requestedModel, fallback);
  const headers: Record<string, string> = {};
  if (active.providerId === "openrouter") {
    headers["HTTP-Referer"] = "https://github.com/cairnflowdev/waymark";
    headers["X-Title"] = "Waymark Research Studio";
  }

  const isZai = active.providerId === "zai" || /api\.z\.ai/i.test(active.baseUrl);
  const provider = createOpenAICompatible({
    name: `waymark-specialist-${active.providerId}`,
    baseURL: active.baseUrl,
    apiKey: active.apiKey || "ollama",
    headers,
    includeUsage: true,
    ...(isZai
      ? {
          transformRequestBody: (body) => ({
            ...body,
            thinking: { type: "disabled" },
          }),
        }
      : {}),
  });

  return {
    modelId,
    providerId: active.providerId,
    chatModel: provider.chatModel(modelId),
  };
}

export async function testLlmConnection(override?: UpdateLlmSettingsInput): Promise<{
  ok: boolean;
  latencyMs: number;
  status: number;
  providerId: LlmProviderId;
  model: string;
  reply?: string;
  error?: string;
}> {
  const active = getActiveLlmConfig();
  const providerId: LlmProviderId =
    override?.providerId && LLM_PROVIDER_PRESETS.some((p) => p.id === override.providerId)
      ? override.providerId
      : override?.baseUrl
        ? inferProviderId(override.baseUrl)
        : active.providerId;
  const preset = getPreset(providerId);
  const baseUrl = ((override?.baseUrl ?? "").trim().replace(/\/+$/, "") || preset.baseUrl || active.baseUrl);
  const model = ((override?.model ?? "").trim() || preset.defaultModel || active.model);
  const apiKey =
    typeof override?.apiKey === "string" && override.apiKey.trim().length > 0
      ? override.apiKey.trim()
      : active.apiKey;

  if (!/^https?:\/\//i.test(baseUrl)) {
    return { ok: false, latencyMs: 0, status: 400, providerId, model, error: "Invalid Base URL" };
  }
  if (!model) {
    return { ok: false, latencyMs: 0, status: 400, providerId, model, error: "Model ID is required" };
  }
  if (preset.requiresApiKey && !apiKey) {
    return { ok: false, latencyMs: 0, status: 401, providerId, model, error: `API key is required for ${preset.name}` };
  }

  const startedAt = Date.now();
  try {
    const headers: Record<string, string> = {
      "content-type": "application/json",
    };
    if (apiKey) {
      headers.authorization = `Bearer ${apiKey}`;
    }
    if (providerId === "openrouter") {
      headers["HTTP-Referer"] = "https://github.com/cairnflowdev/waymark";
      headers["X-Title"] = "Waymark Research Studio";
    }

    const isZai = providerId === "zai" || /api\.z\.ai/i.test(baseUrl);
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        model,
        messages: [{ role: "user", content: "Reply with OK" }],
        max_tokens: 16,
        temperature: 0,
        ...(isZai ? { thinking: { type: "disabled" } } : {}),
      }),
      signal: AbortSignal.timeout(15_000),
    });

    const latencyMs = Date.now() - startedAt;
    const raw = await res.text();
    if (!res.ok) {
      let detail = raw.slice(0, 260);
      try {
        const parsed = JSON.parse(raw) as { error?: { message?: string } | string; message?: string };
        if (typeof parsed.error === "string") detail = parsed.error;
        else if (parsed.error && typeof parsed.error.message === "string") detail = parsed.error.message;
        else if (typeof parsed.message === "string") detail = parsed.message;
      } catch {
        // keep raw snippet
      }
      return { ok: false, latencyMs, status: res.status, providerId, model, error: `HTTP ${res.status}: ${detail}` };
    }

    let reply = "Connected";
    try {
      const parsed = JSON.parse(raw) as {
        choices?: Array<{ message?: { content?: string; reasoning_content?: string } }>;
      };
      const content =
        parsed.choices?.[0]?.message?.content?.trim() ||
        parsed.choices?.[0]?.message?.reasoning_content?.trim();
      if (content) reply = content.slice(0, 80);
    } catch {
      // ignore
    }

    return { ok: true, latencyMs, status: res.status, providerId, model, reply };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      status: 0,
      providerId,
      model,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
