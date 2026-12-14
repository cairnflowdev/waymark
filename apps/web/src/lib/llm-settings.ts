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

export interface LlmConnectionTestResult {
  readonly ok: boolean;
  readonly latencyMs: number;
  readonly status: number;
  readonly providerId: LlmProviderId;
  readonly model: string;
  readonly reply?: string;
  readonly error?: string;
}
