export type AiProviderId =
  | 'gemini'
  | 'anthropic'
  | 'openai'
  | 'openrouter'
  | 'groq'
  | 'custom';

export interface AiModelPreset {
  id: string;
  label: string;
  note: string;
}

export interface AiProviderDefinition {
  id: AiProviderId;
  label: string;
  shortLabel: string;
  description: string;
  envVarHint: string;
  defaultModel: string;
  presets: AiModelPreset[];
  allowCustomModel: boolean;
  customModelPlaceholder: string;
}

export interface AiModelTarget {
  provider: AiProviderId;
  model: string;
}

export interface AiFallbackTarget extends AiModelTarget {
  enabled: boolean;
}

export interface AiRoutingConfig {
  primary: AiModelTarget;
  fallback: AiFallbackTarget;
}

export type AiProviderHealthMap = Record<AiProviderId, boolean>;

export interface AiHealthStatus {
  ok: boolean;
  runtime: string;
  primaryProvider: AiProviderId;
  primaryModel: string;
  fallbackEnabled: boolean;
  fallbackProvider: AiProviderId;
  fallbackModel: string;
  retryDelayMs: number;
  geminiConfigured: boolean;
  providersConfigured: AiProviderHealthMap;
}

export const DEFAULT_GEMINI_PRIMARY_MODEL = 'gemini-4-hydrogen';
export const DEFAULT_GEMINI_FALLBACK_MODEL = 'gemini-3.1-flash-lite';

export const AI_PROVIDER_ORDER: AiProviderId[] = [
  'gemini',
  'anthropic',
  'openai',
  'openrouter',
  'groq',
  'custom',
];

export const AI_PROVIDER_CATALOG: Record<AiProviderId, AiProviderDefinition> = {
  gemini: {
    id: 'gemini',
    label: 'Google Gemini',
    shortLabel: 'Gemini',
    description: 'Native structured schema & reasoning depth via @google/genai.',
    envVarHint: 'GEMINI_API_KEY',
    defaultModel: DEFAULT_GEMINI_PRIMARY_MODEL,
    presets: [
      {
        id: 'gemini-4-hydrogen',
        label: 'Gemini 4 Hydrogen',
        note: 'Cepat & cerdas untuk sintesis dan editor harian',
      },
      {
        id: 'gemini-3.1-flash-lite',
        label: 'Gemini 3.1 Flash Lite',
        note: 'Sangat ringan & hemat — cocok untuk fallback atau tagging',
      },
      {
        id: 'gemini-4-neon',
        label: 'Gemini 4 Neon',
        note: 'Penalaran lebih dalam (memerlukan API key berbayar)',
      },
      {
        id: 'gemini-4-carbon',
        label: 'Gemini 4 Carbon',
        note: 'Analisis kompleks tingkat tinggi (memerlukan API key berbayar)',
      },
    ],
    allowCustomModel: true,
    customModelPlaceholder: 'mis. gemini-4-hydrogen atau gemini-3.1-pro-preview',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic Claude',
    shortLabel: 'Claude',
    description: 'Nuansa editorial kuat untuk esai, kritik argumen, dan sintesis.',
    envVarHint: 'ANTHROPIC_API_KEY',
    defaultModel: 'claude-sonnet-4-5',
    presets: [
      {
        id: 'claude-sonnet-4-5',
        label: 'Claude Sonnet 4.5',
        note: 'Seimbang antara kejernihan bahasa dan penalaran',
      },
      {
        id: 'claude-haiku-4-5',
        label: 'Claude Haiku 4.5',
        note: 'Respons sangat cepat & efisien biaya',
      },
      {
        id: 'claude-opus-4-1',
        label: 'Claude Opus 4.1',
        note: 'Penalaran mendalam untuk riset & sintesis berat',
      },
    ],
    allowCustomModel: true,
    customModelPlaceholder: 'mis. claude-sonnet-4-5-20250929',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI GPT',
    shortLabel: 'OpenAI',
    description: 'Generalis terstruktur dengan dukungan JSON mode stabil.',
    envVarHint: 'OPENAI_API_KEY',
    defaultModel: 'gpt-4.1',
    presets: [
      {
        id: 'gpt-4.1',
        label: 'GPT-4.1',
        note: 'Utama untuk penulisan, struktur, dan analisis',
      },
      {
        id: 'gpt-4.1-mini',
        label: 'GPT-4.1 Mini',
        note: 'Cepat & ekonomis — ideal untuk tugas ringan atau fallback',
      },
      {
        id: 'gpt-4o',
        label: 'GPT-4o',
        note: 'Multiguna dengan latensi respons cepat',
      },
      {
        id: 'o4-mini',
        label: 'o4-mini',
        note: 'Penalaran logis ringkas',
      },
    ],
    allowCustomModel: true,
    customModelPlaceholder: 'mis. gpt-4.1-nano atau gpt-5',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    shortLabel: 'OpenRouter',
    description: 'Satu pintu ke berbagai model lintas vendor (Claude, DeepSeek, Llama, Qwen).',
    envVarHint: 'OPENROUTER_API_KEY',
    defaultModel: 'anthropic/claude-sonnet-4',
    presets: [
      {
        id: 'anthropic/claude-sonnet-4',
        label: 'anthropic/claude-sonnet-4',
        note: 'Editorial & analisis argumen via OpenRouter',
      },
      {
        id: 'openai/gpt-4.1-mini',
        label: 'openai/gpt-4.1-mini',
        note: 'Ringan & cepat untuk tagging atau fallback',
      },
      {
        id: 'deepseek/deepseek-chat-v3-0324',
        label: 'deepseek/deepseek-chat-v3-0324',
        note: 'Alternatif efisien dengan penalaran kuat',
      },
      {
        id: 'meta-llama/llama-3.3-70b-instruct',
        label: 'meta-llama/llama-3.3-70b-instruct',
        note: 'Model open-weights serbaguna',
      },
    ],
    allowCustomModel: true,
    customModelPlaceholder: 'mis. google/gemini-2.5-flash atau qwen/qwen3-235b-a22b',
  },
  groq: {
    id: 'groq',
    label: 'Groq Cloud',
    shortLabel: 'Groq',
    description: 'Inferensi ultra-cepat untuk model open-weights.',
    envVarHint: 'GROQ_API_KEY',
    defaultModel: 'openai/gpt-oss-120b',
    presets: [
      {
        id: 'openai/gpt-oss-120b',
        label: 'GPT-OSS 120B (OpenAI)',
        note: 'Model utama berkapasitas besar untuk penalaran & sintesis cepat',
      },
      {
        id: 'openai/gpt-oss-20b',
        label: 'GPT-OSS 20B (OpenAI)',
        note: 'Sangat cepat & ringan — cocok untuk tagging, judul, atau fallback',
      },
      {
        id: 'qwen/qwen3-32b',
        label: 'Qwen 3 32B',
        note: 'Kuat untuk instruksi terstruktur',
      },
    ],
    allowCustomModel: true,
    customModelPlaceholder: 'mis. openai/gpt-oss-120b atau qwen/qwen3-32b',
  },
  custom: {
    id: 'custom',
    label: 'Custom OpenAI-Compatible',
    shortLabel: 'Custom',
    description: 'Endpoint mandiri seperti Ollama, LM Studio, vLLM, DeepSeek, atau proxy pribadi.',
    envVarHint: 'CUSTOM_AI_BASE_URL (+ CUSTOM_AI_API_KEY opsional)',
    defaultModel: 'llama3.2',
    presets: [
      {
        id: 'llama3.2',
        label: 'llama3.2 (Ollama)',
        note: 'Model lokal umum untuk penulisan & ringkasan',
      },
      {
        id: 'qwen2.5:14b',
        label: 'qwen2.5:14b (Ollama)',
        note: 'Kuat berbahasa & mengikuti format JSON',
      },
      {
        id: 'deepseek-chat',
        label: 'deepseek-chat',
        note: 'Untuk endpoint API DeepSeek langsung',
      },
    ],
    allowCustomModel: true,
    customModelPlaceholder: 'Masukkan model slug sesuai server (mis. mistral-nemo)',
  },
};

export const isAiProviderId = (value: unknown): value is AiProviderId => {
  return typeof value === 'string' && value in AI_PROVIDER_CATALOG;
};

export const getProviderLabel = (provider?: AiProviderId | string): string => {
  if (isAiProviderId(provider)) {
    return AI_PROVIDER_CATALOG[provider].shortLabel;
  }
  return provider ? String(provider) : 'AI';
};

export const sanitizeModelId = (value: unknown, fallbackModel: string): string => {
  if (typeof value !== 'string') return fallbackModel;
  const trimmed = value.trim().slice(0, 140);
  if (!trimmed || /[\r\n\t]/.test(trimmed)) return fallbackModel;
  return trimmed;
};

export const getDefaultAiRoutingConfig = (): AiRoutingConfig => ({
  primary: {
    provider: 'gemini',
    model: DEFAULT_GEMINI_PRIMARY_MODEL,
  },
  fallback: {
    enabled: true,
    provider: 'gemini',
    model: DEFAULT_GEMINI_FALLBACK_MODEL,
  },
});

export const normalizeAiRoutingConfig = (
  raw: unknown,
  defaults: AiRoutingConfig = getDefaultAiRoutingConfig()
): AiRoutingConfig => {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, any>) : {};
  const rawPrimary = obj.primary && typeof obj.primary === 'object' ? obj.primary : {};
  const rawFallback = obj.fallback && typeof obj.fallback === 'object' ? obj.fallback : {};

  const primaryProvider: AiProviderId = isAiProviderId(rawPrimary.provider)
    ? rawPrimary.provider
    : defaults.primary.provider;

  const primaryDefaultModel =
    primaryProvider === defaults.primary.provider
      ? defaults.primary.model
      : AI_PROVIDER_CATALOG[primaryProvider].defaultModel;

  const primaryModel = sanitizeModelId(rawPrimary.model, primaryDefaultModel);

  const fallbackProvider: AiProviderId = isAiProviderId(rawFallback.provider)
    ? rawFallback.provider
    : defaults.fallback.provider;

  const fallbackDefaultModel =
    fallbackProvider === defaults.fallback.provider
      ? defaults.fallback.model
      : AI_PROVIDER_CATALOG[fallbackProvider].defaultModel;

  const fallbackModel = sanitizeModelId(rawFallback.model, fallbackDefaultModel);
  const fallbackEnabled =
    typeof rawFallback.enabled === 'boolean' ? rawFallback.enabled : defaults.fallback.enabled;

  return {
    primary: {
      provider: primaryProvider,
      model: primaryModel,
    },
    fallback: {
      enabled: fallbackEnabled,
      provider: fallbackProvider,
      model: fallbackModel,
    },
  };
};
