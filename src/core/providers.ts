export type ProviderKind = 'ollama' | 'openai-compat' | 'anthropic' | 'gemini';

export type ProviderPreset =
  | 'ollama'
  | 'lm-studio'
  | 'llama-cpp'
  | 'openai'
  | 'anthropic'
  | 'gemini'
  | 'openrouter'
  | 'custom';

export interface ProviderPresetMeta {
  readonly preset: ProviderPreset;
  readonly label: string;
  readonly kind: ProviderKind;
  readonly defaultBaseUrl: string;
  readonly isLocal: boolean;
  readonly requiresKey: boolean;
}

export const PROVIDER_PRESETS: readonly ProviderPresetMeta[] = [
  {
    preset: 'ollama',
    label: 'Ollama',
    kind: 'ollama',
    defaultBaseUrl: 'http://localhost:11434',
    isLocal: true,
    requiresKey: false,
  },
  {
    preset: 'lm-studio',
    label: 'LM Studio',
    kind: 'openai-compat',
    defaultBaseUrl: 'http://localhost:1234/v1',
    isLocal: true,
    requiresKey: false,
  },
  {
    preset: 'llama-cpp',
    label: 'llama.cpp',
    kind: 'openai-compat',
    defaultBaseUrl: 'http://localhost:8080/v1',
    isLocal: true,
    requiresKey: false,
  },
  {
    preset: 'openai',
    label: 'OpenAI',
    kind: 'openai-compat',
    defaultBaseUrl: 'https://api.openai.com/v1',
    isLocal: false,
    requiresKey: true,
  },
  {
    preset: 'anthropic',
    label: 'Anthropic',
    kind: 'anthropic',
    defaultBaseUrl: 'https://api.anthropic.com/v1',
    isLocal: false,
    requiresKey: true,
  },
  {
    preset: 'gemini',
    label: 'Google Gemini',
    kind: 'gemini',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    isLocal: false,
    requiresKey: true,
  },
  {
    preset: 'openrouter',
    label: 'OpenRouter',
    kind: 'openai-compat',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    isLocal: false,
    requiresKey: true,
  },
  {
    preset: 'custom',
    label: 'Custom OpenAI-Compatible',
    kind: 'openai-compat',
    defaultBaseUrl: 'https://',
    isLocal: false,
    requiresKey: false,
  },
] as const;

export interface ProviderConfig {
  readonly id: string;
  readonly name: string;
  readonly preset: ProviderPreset;
  readonly kind: ProviderKind;
  readonly baseUrl: string;
  readonly isLocal: boolean;
  readonly enabled: boolean;
  readonly hasKey: boolean;
}

export interface ModelCapabilities {
  readonly tools: boolean;
  readonly reasoning: boolean;
  readonly vision: boolean;
}

export interface ProviderModel {
  readonly id: string;
  readonly name: string;
  readonly providerId: string;
  readonly providerName: string;
  readonly kind: ProviderKind;
  readonly baseUrl: string;
  readonly isLocal: boolean;
  readonly capabilities: ModelCapabilities;
}

export type ConnectionStatus =
  'success' | 'bad_key' | 'wrong_url' | 'offline' | 'rate_limited' | 'error';

export interface ConnectionTestResult {
  readonly ok: boolean;
  readonly status: ConnectionStatus;
  readonly message: string;
  readonly model_count: number;
}

export interface DetectedLocalProvider {
  readonly preset: ProviderPreset;
  readonly name: string;
  readonly kind: ProviderKind;
  readonly base_url: string;
  readonly available: boolean;
  readonly model_count: number;
}

const FALLBACK_PRESET: ProviderPresetMeta = {
  preset: 'ollama',
  label: 'Ollama',
  kind: 'ollama',
  defaultBaseUrl: 'http://localhost:11434',
  isLocal: true,
  requiresKey: false,
};

export function getPresetMeta(preset: ProviderPreset): ProviderPresetMeta {
  return PROVIDER_PRESETS.find((p) => p.preset === preset) ?? FALLBACK_PRESET;
}

export function isLocalhostUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}
