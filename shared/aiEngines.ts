import { GoogleGenAI, ThinkingLevel } from '@google/genai';
import {
  AiProviderId,
  AiProviderHealthMap,
  AiRoutingConfig,
  AiHealthStatus,
  AI_PROVIDER_CATALOG,
  DEFAULT_GEMINI_PRIMARY_MODEL,
  DEFAULT_GEMINI_FALLBACK_MODEL,
  getProviderLabel,
  isAiProviderId,
  normalizeAiRoutingConfig,
  sanitizeModelId,
} from './aiProviders.ts';

export const RETRY_DELAY_MS = 2500;

export interface AiServerEnv {
  GEMINI_API_KEY?: string;
  ANTHROPIC_API_KEY?: string;
  OPENAI_API_KEY?: string;
  OPENROUTER_API_KEY?: string;
  GROQ_API_KEY?: string;
  CUSTOM_AI_BASE_URL?: string;
  CUSTOM_AI_API_KEY?: string;
  AI_PRIMARY_PROVIDER?: string;
  AI_PRIMARY_MODEL?: string;
  AI_FALLBACK_PROVIDER?: string;
  AI_FALLBACK_MODEL?: string;
  AI_FALLBACK_ENABLED?: string;
  APP_URL?: string;
}

export class DiscoverApiError extends Error {
  status: number;

  constructor(message: string, status = 500) {
    super(message);
    this.name = 'DiscoverApiError';
    this.status = status;
  }
}

export interface GeminiProcessStep {
  step: number;
  label: string;
  provider?: AiProviderId;
  model?: string;
  role?: 'primary' | 'fallback' | 'wait';
  status: 'success' | 'failed' | 'waiting';
  detail?: string;
  durationMs?: number;
}

export interface GeminiExecutionTrace {
  primaryProvider?: AiProviderId;
  primaryModel: string;
  fallbackProvider?: AiProviderId;
  fallbackModel: string;
  providerUsed?: AiProviderId;
  modelUsed: string;
  fallbackUsed: boolean;
  retriedPrimary: boolean;
  totalDurationMs: number;
  steps: GeminiProcessStep[];
}

export interface AiTaskMessage {
  role: 'user' | 'assistant';
  text: string;
}

export interface AiTaskSpec {
  systemInstruction: string;
  prompt?: string;
  messages?: AiTaskMessage[];
  responseFormat: 'json' | 'text';
  geminiSchema?: any;
  jsonShapeHint?: string;
  thinkingLevel?: 'MINIMAL' | 'LOW' | 'MEDIUM';
  maxOutputTokens?: number;
  /** Optional sampling temperature applied only to Anthropic & non-reasoning OpenAI-compatible engines (never passed to Gemini). */
  temperature?: number;
}

interface ResolvedCredential {
  provider: AiProviderId;
  apiKey?: string;
  baseUrl?: string;
  appUrl?: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const isPlaceholderSecret = (val?: string): boolean => {
  const trimmed = val?.trim();
  if (!trimmed) return true;
  if (trimmed === 'MY_GEMINI_API_KEY') return true;
  if (/^your[-_]/i.test(trimmed)) return true;
  if (/^sk-your[-_]/i.test(trimmed)) return true;
  return false;
};

export const normalizeEnvInput = (envOrKey: AiServerEnv | string | undefined): AiServerEnv => {
  if (typeof envOrKey === 'string') {
    return { GEMINI_API_KEY: envOrKey };
  }
  return envOrKey || {};
};

const validateCustomBaseUrl = (rawUrl?: string): string | null => {
  const trimmed = rawUrl?.trim();
  if (!trimmed || /^https:\/\/your-/i.test(trimmed)) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === '169.254.169.254' ||
    host === 'metadata.google.internal' ||
    host.endsWith('.internal')
  ) {
    return null;
  }
  return trimmed.replace(/\/+$/, '');
};

export const isGeminiConfigured = (envOrKey?: AiServerEnv | string): boolean => {
  const env = normalizeEnvInput(envOrKey);
  return !isPlaceholderSecret(env.GEMINI_API_KEY);
};

export const getProvidersConfiguredMap = (envOrKey?: AiServerEnv | string): AiProviderHealthMap => {
  const env = normalizeEnvInput(envOrKey);
  return {
    gemini: !isPlaceholderSecret(env.GEMINI_API_KEY),
    anthropic: !isPlaceholderSecret(env.ANTHROPIC_API_KEY),
    openai: !isPlaceholderSecret(env.OPENAI_API_KEY),
    openrouter: !isPlaceholderSecret(env.OPENROUTER_API_KEY),
    groq: !isPlaceholderSecret(env.GROQ_API_KEY),
    custom: Boolean(validateCustomBaseUrl(env.CUSTOM_AI_BASE_URL)),
  };
};

export const resolveServerRoutingDefaults = (envOrKey?: AiServerEnv | string): AiRoutingConfig => {
  const env = normalizeEnvInput(envOrKey);

  const primaryProvider: AiProviderId = isAiProviderId(env.AI_PRIMARY_PROVIDER?.trim())
    ? (env.AI_PRIMARY_PROVIDER!.trim() as AiProviderId)
    : 'gemini';

  const primaryDefaultModel =
    primaryProvider === 'gemini'
      ? DEFAULT_GEMINI_PRIMARY_MODEL
      : AI_PROVIDER_CATALOG[primaryProvider].defaultModel;

  const primaryModel = sanitizeModelId(env.AI_PRIMARY_MODEL, primaryDefaultModel);

  const fallbackProvider: AiProviderId = isAiProviderId(env.AI_FALLBACK_PROVIDER?.trim())
    ? (env.AI_FALLBACK_PROVIDER!.trim() as AiProviderId)
    : 'gemini';

  const fallbackDefaultModel =
    fallbackProvider === 'gemini'
      ? DEFAULT_GEMINI_FALLBACK_MODEL
      : AI_PROVIDER_CATALOG[fallbackProvider].defaultModel;

  const fallbackModel = sanitizeModelId(env.AI_FALLBACK_MODEL, fallbackDefaultModel);

  const rawEnabled = env.AI_FALLBACK_ENABLED?.trim().toLowerCase();
  const fallbackEnabled = rawEnabled === 'false' || rawEnabled === '0' ? false : true;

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

export const getAiHealthSnapshot = (
  envOrKey: AiServerEnv | string | undefined,
  runtime = 'node-express'
): AiHealthStatus => {
  const env = normalizeEnvInput(envOrKey);
  const defaults = resolveServerRoutingDefaults(env);
  const providersConfigured = getProvidersConfiguredMap(env);

  return {
    ok: true,
    runtime,
    primaryProvider: defaults.primary.provider,
    primaryModel: defaults.primary.model,
    fallbackEnabled: defaults.fallback.enabled,
    fallbackProvider: defaults.fallback.provider,
    fallbackModel: defaults.fallback.model,
    retryDelayMs: RETRY_DELAY_MS,
    geminiConfigured: providersConfigured.gemini,
    providersConfigured,
  };
};

/**
 * Credential Resolver (Server-Side Only).
 * Currently reads exclusively from server environment variables (process.env / context.env).
 * Extension seam: When self-hosting publicly with multi-user accounts, an async per-user
 * encrypted key lookup can be injected here without touching AI feature handlers or UI.
 */
export const resolveProviderCredential = (
  provider: AiProviderId,
  env: AiServerEnv
): ResolvedCredential => {
  const label = AI_PROVIDER_CATALOG[provider].label;
  const envVarHint = AI_PROVIDER_CATALOG[provider].envVarHint;

  switch (provider) {
    case 'gemini': {
      const apiKey = env.GEMINI_API_KEY?.trim();
      if (isPlaceholderSecret(apiKey)) {
        throw new DiscoverApiError(
          `${label} belum dikonfigurasi: setel ${envVarHint} di environment server (Secrets / Environment Variables).`,
          500
        );
      }
      return { provider, apiKey };
    }
    case 'anthropic': {
      const apiKey = env.ANTHROPIC_API_KEY?.trim();
      if (isPlaceholderSecret(apiKey)) {
        throw new DiscoverApiError(
          `${label} belum dikonfigurasi: setel ${envVarHint} di environment server.`,
          500
        );
      }
      return { provider, apiKey };
    }
    case 'openai': {
      const apiKey = env.OPENAI_API_KEY?.trim();
      if (isPlaceholderSecret(apiKey)) {
        throw new DiscoverApiError(
          `${label} belum dikonfigurasi: setel ${envVarHint} di environment server.`,
          500
        );
      }
      return { provider, apiKey };
    }
    case 'openrouter': {
      const apiKey = env.OPENROUTER_API_KEY?.trim();
      if (isPlaceholderSecret(apiKey)) {
        throw new DiscoverApiError(
          `${label} belum dikonfigurasi: setel ${envVarHint} di environment server.`,
          500
        );
      }
      return { provider, apiKey, appUrl: env.APP_URL?.trim() };
    }
    case 'groq': {
      const apiKey = env.GROQ_API_KEY?.trim();
      if (isPlaceholderSecret(apiKey)) {
        throw new DiscoverApiError(
          `${label} belum dikonfigurasi: setel ${envVarHint} di environment server.`,
          500
        );
      }
      return { provider, apiKey };
    }
    case 'custom': {
      const baseUrl = validateCustomBaseUrl(env.CUSTOM_AI_BASE_URL);
      if (!baseUrl) {
        throw new DiscoverApiError(
          `${label} belum dikonfigurasi atau URL tidak valid: setel CUSTOM_AI_BASE_URL di environment server.`,
          500
        );
      }
      const apiKey = isPlaceholderSecret(env.CUSTOM_AI_API_KEY)
        ? undefined
        : env.CUSTOM_AI_API_KEY?.trim();
      return { provider, baseUrl, apiKey };
    }
  }
};

const isFatalAuthOrConfigError = (err: any): boolean => {
  const msg = String(err?.message || '').toUpperCase();
  const status = err?.status || err?.statusCode;
  if (err instanceof DiscoverApiError && (status === 400 || status === 401 || status === 403 || status === 500)) {
    return true;
  }
  return (
    status === 401 ||
    status === 403 ||
    (status === 400 && (msg.includes('API_KEY_INVALID') || msg.includes('INVALID_API_KEY') || msg.includes('AUTHENTICATION'))) ||
    msg.includes('PERMISSION_DENIED') ||
    msg.includes('API_KEY_INVALID') ||
    msg.includes('INVALID X-API-KEY') ||
    msg.includes('INCORRECT API KEY')
  );
};

const formatSafeErrorDetail = (err: any): string => {
  const status = err?.status || err?.statusCode;
  const rawMsg = String(err?.message || '').replace(/\s+/g, ' ').trim();
  const cleanMsg = rawMsg.length > 150 ? `${rawMsg.slice(0, 147)}...` : rawMsg;
  if (status && cleanMsg && !cleanMsg.startsWith(`HTTP ${status}`)) {
    return `HTTP ${status}: ${cleanMsg}`;
  }
  if (cleanMsg) return cleanMsg;
  if (status) return `HTTP ${status}`;
  return 'Permintaan gagal tanpa detail error.';
};

/**
 * Removes <think>...</think> and <reasoning>...</reasoning> traces emitted by reasoning/open-weights
 * models (e.g. Qwen 3, DeepSeek R1) before parsing JSON or displaying text replies.
 */
export const stripThinkingBlocks = (rawText: string): string => {
  if (!rawText) return '';
  let cleaned = String(rawText)
    .replace(/<think(?:\s[^>]*)?>[\s\S]*?<\/think>/gi, '')
    .replace(/<reasoning(?:\s[^>]*)?>[\s\S]*?<\/reasoning>/gi, '')
    .trim();

  // Guard against truncated responses where an opening thinking tag was never closed
  if (/^<(?:think|reasoning)(?:\s[^>]*)?>/i.test(cleaned)) {
    cleaned = cleaned.replace(/^<(?:think|reasoning)(?:\s[^>]*)?>[\s\S]*$/i, '').trim();
  }

  return cleaned;
};

/**
 * Normalizes and sanitizes HTML strings generated by various LLM providers so they render
 * safely and consistently inside Tiptap (Synthesis & Writing Assist).
 */
export const normalizeEditorHtml = (rawHtml: string): string => {
  let html = stripThinkingBlocks(String(rawHtml || ''));
  if (!html) return '';

  // Unwrap markdown code fences if an open-weights model wrapped HTML in ```html ... ```
  const fenceMatch = html.match(/^```(?:html|xhtml|xml)?\s*([\s\S]*?)\s*```$/i);
  if (fenceMatch && fenceMatch[1]) {
    html = fenceMatch[1].trim();
  }

  // Strip full-document wrappers (<!DOCTYPE>, <html>, <head>...</head>, <body>)
  html = html
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<head(?:\s[^>]*)?>[\s\S]*?<\/head>/gi, '')
    .replace(/<\/?(?:html|body)(?:\s[^>]*)?>/gi, '')
    // Strip dangerous/executable elements & their contents
    .replace(/<(script|style|iframe|object|embed|noscript)(?:\s[^>]*)?>[\s\S]*?<\/\1>/gi, '')
    .replace(/<(script|style|iframe|object|embed|link|meta|base)(?:\s[^>]*)?\/?>/gi, '')
    // Strip inline event handlers (onclick=, onerror=, onload=, etc.)
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    // Neutralize javascript:/vbscript:/data:text/html URLs in href/src
    .replace(
      /(\s(?:href|src)\s*=\s*)(["'])\s*(?:javascript|vbscript|data:text\/html):[^"']*\2/gi,
      '$1$2#$2'
    )
    // Downgrade <h1> to <h2> because document titles live outside the editor body
    .replace(/<h1(\s[^>]*)?>/gi, '<h2$1>')
    .replace(/<\/h1>/gi, '</h2>')
    .trim();

  if (!html) return '';

  // If the model emitted plain text without block HTML tags, wrap paragraphs in <p> for Tiptap
  const hasBlockTags = /<(?:p|h[1-6]|ul|ol|li|blockquote|pre|hr|div|table)\b/i.test(html);
  if (!hasBlockTags) {
    html = html
      .split(/\n{2,}/)
      .map((para) => para.trim())
      .filter(Boolean)
      .map((para) => `<p>${para.replace(/\n/g, '<br />')}</p>`)
      .join('');
  }

  return html.trim();
};

const extractAndParseJson = (rawText: string): any => {
  const trimmed = stripThinkingBlocks(String(rawText || ''));
  if (!trimmed) {
    throw new Error('Model mengembalikan respons kosong.');
  }

  // 1. Direct parse
  try {
    return JSON.parse(trimmed);
  } catch {
    // continue
  }

  // 2. Strip markdown code fences (```json ... ```)
  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch && fenceMatch[1]) {
    try {
      return JSON.parse(fenceMatch[1].trim());
    } catch {
      // continue
    }
  }

  // 3. Extract outermost JSON object boundaries
  const firstBrace = trimmed.indexOf('{');
  const lastBrace = trimmed.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const slice = trimmed.slice(firstBrace, lastBrace + 1);
    try {
      return JSON.parse(slice);
    } catch {
      // continue
    }
  }

  throw new Error('Model tidak mengembalikan JSON yang valid.');
};

const buildJsonSystemSuffix = (task: AiTaskSpec): string => {
  if (task.responseFormat !== 'json') return '';
  const hint = task.jsonShapeHint ? `\nSkema JSON wajib:\n${task.jsonShapeHint}` : '';
  return `\n\nATURAN OUTPUT JSON KETAT:
- Kembalikan HANYA satu objek JSON yang valid (UTF-8), tanpa komentar, tanpa teks pembuka/penutup di luar JSON, dan tanpa pembungkus markdown \`\`\`json.${hint}`;
};

const resolveGeminiThinkingLevel = (
  model: string,
  requested: AiTaskSpec['thinkingLevel'],
  isFallback: boolean
): ThinkingLevel | undefined => {
  const lower = model.toLowerCase();
  const isGemini3Or4 = lower.startsWith('gemini-3') || lower.startsWith('gemini-4');
  if (!isGemini3Or4) return undefined;

  const isGemini4Core =
    lower.startsWith('gemini-4-hydrogen') ||
    lower.startsWith('gemini-4-neon') ||
    lower.startsWith('gemini-4-carbon') ||
    lower.startsWith('gemini-4-argon');

  if (isFallback || requested === 'MINIMAL') {
    // Gemini 4 core models do not support ThinkingLevel.MINIMAL (returns 400); use LOW there.
    return isGemini4Core ? ThinkingLevel.LOW : ThinkingLevel.MINIMAL;
  }
  if (requested === 'MEDIUM') return ThinkingLevel.MEDIUM;
  if (requested === 'LOW') return ThinkingLevel.LOW;
  return undefined;
};

async function runGeminiEngine(
  credential: ResolvedCredential,
  model: string,
  task: AiTaskSpec,
  isFallback: boolean
): Promise<any> {
  const ai = new GoogleGenAI({
    apiKey: credential.apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });

  const config: Record<string, any> = {
    systemInstruction: task.systemInstruction,
  };

  if (task.responseFormat === 'json') {
    config.responseMimeType = 'application/json';
    if (task.geminiSchema) {
      config.responseSchema = task.geminiSchema;
    }
  }

  const thinkingLevel = resolveGeminiThinkingLevel(model, task.thinkingLevel, isFallback);
  if (thinkingLevel) {
    config.thinkingConfig = { thinkingLevel };
  }

  let contents: any;
  if (Array.isArray(task.messages) && task.messages.length > 0) {
    const firstUserIdx = task.messages.findIndex((m) => m.role === 'user');
    const sliced = firstUserIdx >= 0 ? task.messages.slice(firstUserIdx) : task.messages;
    contents = sliced.map((m) => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.text }],
    }));
  } else {
    contents = task.prompt || '';
  }

  const response = await ai.models.generateContent({
    model,
    contents,
    config,
  });

  const text = stripThinkingBlocks(response.text || '');
  if (!text) {
    throw new Error('Model mengembalikan respons kosong.');
  }

  return task.responseFormat === 'json' ? extractAndParseJson(text) : text;
}

async function parseRemoteHttpError(res: Response, providerLabel: string): Promise<Error> {
  const raw = await res.text().catch(() => '');
  let detail = '';
  if (raw) {
    try {
      const parsed = JSON.parse(raw);
      detail =
        parsed?.error?.message ||
        parsed?.message ||
        (typeof parsed?.error === 'string' ? parsed.error : '') ||
        raw;
    } catch {
      detail = raw;
    }
  }
  const cleanDetail = String(detail || res.statusText || 'Upstream request failed')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);

  const err: any = new Error(`[${providerLabel}] ${cleanDetail}`);
  err.status = res.status;
  return err;
}

async function runAnthropicEngine(
  credential: ResolvedCredential,
  model: string,
  task: AiTaskSpec
): Promise<any> {
  const systemPrompt = `${task.systemInstruction}${buildJsonSystemSuffix(task)}`;

  const rawMessages: AiTaskMessage[] =
    Array.isArray(task.messages) && task.messages.length > 0
      ? task.messages
      : [{ role: 'user', text: task.prompt || '' }];

  const firstUserIdx = rawMessages.findIndex((m) => m.role === 'user');
  const messages = (firstUserIdx >= 0 ? rawMessages.slice(firstUserIdx) : rawMessages).map((m) => ({
    role: m.role,
    content: m.text,
  }));

  const requestBody: Record<string, any> = {
    model,
    max_tokens: task.maxOutputTokens || 4096,
    system: systemPrompt,
    messages,
  };

  if (typeof task.temperature === 'number' && Number.isFinite(task.temperature)) {
    requestBody.temperature = Math.min(1, Math.max(0, task.temperature));
  }

  const res = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-api-key': credential.apiKey || '',
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify(requestBody),
  });

  if (!res.ok) {
    throw await parseRemoteHttpError(res, 'Anthropic');
  }

  const json = (await res.json()) as any;
  const rawText = Array.isArray(json?.content)
    ? json.content
        .filter((block: any) => block?.type === 'text' && typeof block?.text === 'string')
        .map((block: any) => block.text)
        .join('\n')
        .trim()
    : '';
  const text = stripThinkingBlocks(rawText);

  if (!text) {
    throw new Error('[Anthropic] Model mengembalikan respons kosong.');
  }

  return task.responseFormat === 'json' ? extractAndParseJson(text) : text;
}

function getOpenAiCompatEndpoint(credential: ResolvedCredential): string {
  switch (credential.provider) {
    case 'openai':
      return 'https://api.openai.com/v1/chat/completions';
    case 'openrouter':
      return 'https://openrouter.ai/api/v1/chat/completions';
    case 'groq':
      return 'https://api.groq.com/openai/v1/chat/completions';
    case 'custom': {
      const base = credential.baseUrl || '';
      if (base.endsWith('/chat/completions')) return base;
      return `${base}/chat/completions`;
    }
    default:
      throw new DiscoverApiError(`Provider ${credential.provider} tidak memakai OpenAI engine.`, 400);
  }
}

async function runOpenAiCompatibleEngine(
  credential: ResolvedCredential,
  model: string,
  task: AiTaskSpec
): Promise<any> {
  const endpoint = getOpenAiCompatEndpoint(credential);
  const providerLabel = getProviderLabel(credential.provider);
  const systemPrompt = `${task.systemInstruction}${buildJsonSystemSuffix(task)}`;

  const chatMessages = [
    { role: 'system', content: systemPrompt },
    ...(Array.isArray(task.messages) && task.messages.length > 0
      ? task.messages.map((m) => ({ role: m.role, content: m.text }))
      : [{ role: 'user', content: task.prompt || '' }]),
  ];

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };

  if (credential.apiKey) {
    headers.Authorization = `Bearer ${credential.apiKey}`;
  }

  if (credential.provider === 'openrouter') {
    if (credential.appUrl && /^https?:\/\//i.test(credential.appUrl)) {
      headers['HTTP-Referer'] = credential.appUrl;
    }
    headers['X-Title'] = 'Noesis';
  }

  // OpenAI reasoning models (o1, o3, o4, gpt-5) reject custom temperature values with HTTP 400.
  const isOpenAiReasoningModel = /^(?:openai\/)?(?:o1|o3|o4|gpt-5)(?:$|[-_:\s])/i.test(model);

  const sendCompletion = async (withJsonResponseFormat: boolean) => {
    const payload: Record<string, any> = {
      model,
      messages: chatMessages,
    };

    if (task.maxOutputTokens) {
      payload.max_tokens = task.maxOutputTokens;
    }

    if (
      !isOpenAiReasoningModel &&
      typeof task.temperature === 'number' &&
      Number.isFinite(task.temperature)
    ) {
      payload.temperature = Math.min(2, Math.max(0, task.temperature));
    }

    if (withJsonResponseFormat) {
      payload.response_format = { type: 'json_object' };
    }

    return fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
  };

  const supportsJsonObjectMode =
    task.responseFormat === 'json' &&
    (credential.provider === 'openai' ||
      credential.provider === 'groq' ||
      credential.provider === 'openrouter');

  let res = await sendCompletion(supportsJsonObjectMode);

  // Some custom or OpenRouter models reject `response_format: { type: 'json_object' }` with HTTP 400.
  if (!res.ok && res.status === 400 && supportsJsonObjectMode) {
    const fallbackRes = await sendCompletion(false);
    if (fallbackRes.ok) {
      res = fallbackRes;
    } else {
      throw await parseRemoteHttpError(fallbackRes, providerLabel);
    }
  } else if (!res.ok) {
    throw await parseRemoteHttpError(res, providerLabel);
  }

  const json = (await res.json()) as any;
  const rawContent = json?.choices?.[0]?.message?.content;
  const rawText =
    typeof rawContent === 'string'
      ? rawContent.trim()
      : Array.isArray(rawContent)
      ? rawContent
          .map((part: any) => (typeof part?.text === 'string' ? part.text : ''))
          .join('\n')
          .trim()
      : '';
  const text = stripThinkingBlocks(rawText);

  if (!text) {
    throw new Error(`[${providerLabel}] Model mengembalikan respons kosong.`);
  }

  return task.responseFormat === 'json' ? extractAndParseJson(text) : text;
}

async function executeAgainstProvider(
  env: AiServerEnv,
  provider: AiProviderId,
  model: string,
  task: AiTaskSpec,
  isFallback: boolean
): Promise<any> {
  const credential = resolveProviderCredential(provider, env);

  if (provider === 'gemini') {
    return runGeminiEngine(credential, model, task, isFallback);
  }
  if (provider === 'anthropic') {
    return runAnthropicEngine(credential, model, task);
  }
  return runOpenAiCompatibleEngine(credential, model, task);
}

/**
 * Resilient Multi-Provider AI caller:
 * 1. Try Primary (Provider + Model)
 * 2. If attempt 1 fails (transient / non-auth error), wait RETRY_DELAY_MS (2.5s) then retry Primary
 * 3. If retry fails and a distinct Fallback (Provider + Model) is enabled & configured, run Fallback
 */
export async function callAiWithDelayedRetry<T = any>(
  envOrKey: AiServerEnv | string | undefined,
  routingOverride: unknown,
  task: AiTaskSpec
): Promise<{
  data: T;
  providerUsed: AiProviderId;
  modelUsed: string;
  fallbackUsed: boolean;
  aiTrace: GeminiExecutionTrace;
}> {
  const env = normalizeEnvInput(envOrKey);
  const serverDefaults = resolveServerRoutingDefaults(env);
  const routing = normalizeAiRoutingConfig(routingOverride, serverDefaults);

  const primary = routing.primary;
  const fallback = routing.fallback;
  const hasDistinctFallback =
    fallback.enabled &&
    (fallback.provider !== primary.provider || fallback.model !== primary.model);

  // Verify primary credential upfront so configuration issues surface cleanly and immediately
  resolveProviderCredential(primary.provider, env);

  const overallStart = Date.now();
  const steps: GeminiProcessStep[] = [];
  const primaryLabel = `${getProviderLabel(primary.provider)} · ${primary.model}`;
  const fallbackLabel = `${getProviderLabel(fallback.provider)} · ${fallback.model}`;

  const attempt1Start = Date.now();
  try {
    const data = (await executeAgainstProvider(
      env,
      primary.provider,
      primary.model,
      task,
      false
    )) as T;
    steps.push({
      step: 1,
      label: 'Percobaan 1 — Model Utama',
      provider: primary.provider,
      model: primary.model,
      role: 'primary',
      status: 'success',
      detail: `Berhasil menghasilkan respons melalui ${primaryLabel} pada percobaan pertama.`,
      durationMs: Date.now() - attempt1Start,
    });
    return {
      data,
      providerUsed: primary.provider,
      modelUsed: primary.model,
      fallbackUsed: false,
      aiTrace: {
        primaryProvider: primary.provider,
        primaryModel: primary.model,
        fallbackProvider: fallback.provider,
        fallbackModel: fallback.model,
        providerUsed: primary.provider,
        modelUsed: primary.model,
        fallbackUsed: false,
        retriedPrimary: false,
        totalDurationMs: Date.now() - overallStart,
        steps,
      },
    };
  } catch (firstErr: any) {
    if (isFatalAuthOrConfigError(firstErr)) {
      throw firstErr;
    }

    steps.push({
      step: 1,
      label: 'Percobaan 1 — Model Utama',
      provider: primary.provider,
      model: primary.model,
      role: 'primary',
      status: 'failed',
      detail: formatSafeErrorDetail(firstErr),
      durationMs: Date.now() - attempt1Start,
    });

    console.warn(
      `[AI] ${primaryLabel} gagal pada percobaan pertama (${firstErr?.message || 'unknown error'}). Menunggu ${RETRY_DELAY_MS}ms sebelum mencoba lagi...`
    );

    steps.push({
      step: 2,
      label: 'Jeda Sebelum Mencoba Ulang',
      role: 'wait',
      status: 'waiting',
      detail: `Menunggu ${(RETRY_DELAY_MS / 1000).toFixed(1).replace('.0', '')} detik sebelum retry model utama.`,
      durationMs: RETRY_DELAY_MS,
    });

    await sleep(RETRY_DELAY_MS);

    const attempt2Start = Date.now();
    try {
      const data = (await executeAgainstProvider(
        env,
        primary.provider,
        primary.model,
        task,
        false
      )) as T;
      steps.push({
        step: 3,
        label: 'Percobaan 2 — Model Utama (Retry)',
        provider: primary.provider,
        model: primary.model,
        role: 'primary',
        status: 'success',
        detail: `Berhasil melalui ${primaryLabel} setelah percobaan ulang.`,
        durationMs: Date.now() - attempt2Start,
      });
      return {
        data,
        providerUsed: primary.provider,
        modelUsed: primary.model,
        fallbackUsed: false,
        aiTrace: {
          primaryProvider: primary.provider,
          primaryModel: primary.model,
          fallbackProvider: fallback.provider,
          fallbackModel: fallback.model,
          providerUsed: primary.provider,
          modelUsed: primary.model,
          fallbackUsed: false,
          retriedPrimary: true,
          totalDurationMs: Date.now() - overallStart,
          steps,
        },
      };
    } catch (retryErr: any) {
      if (isFatalAuthOrConfigError(retryErr)) {
        throw retryErr;
      }

      steps.push({
        step: 3,
        label: 'Percobaan 2 — Model Utama (Retry)',
        provider: primary.provider,
        model: primary.model,
        role: 'primary',
        status: 'failed',
        detail: formatSafeErrorDetail(retryErr),
        durationMs: Date.now() - attempt2Start,
      });

      if (!hasDistinctFallback) {
        throw retryErr;
      }

      console.warn(
        `[AI] ${primaryLabel} tetap gagal setelah retry (${retryErr?.message || 'unknown error'}). Beralih ke fallback ${fallbackLabel}...`
      );

      const fallbackStart = Date.now();
      const data = (await executeAgainstProvider(
        env,
        fallback.provider,
        fallback.model,
        task,
        true
      )) as T;
      steps.push({
        step: 4,
        label: 'Fallback — Model Cadangan',
        provider: fallback.provider,
        model: fallback.model,
        role: 'fallback',
        status: 'success',
        detail: `Model utama gagal, berhasil diselesaikan oleh cadangan (${fallbackLabel}).`,
        durationMs: Date.now() - fallbackStart,
      });

      return {
        data,
        providerUsed: fallback.provider,
        modelUsed: fallback.model,
        fallbackUsed: true,
        aiTrace: {
          primaryProvider: primary.provider,
          primaryModel: primary.model,
          fallbackProvider: fallback.provider,
          fallbackModel: fallback.model,
          providerUsed: fallback.provider,
          modelUsed: fallback.model,
          fallbackUsed: true,
          retriedPrimary: true,
          totalDurationMs: Date.now() - overallStart,
          steps,
        },
      };
    }
  }
}
