import {
  AiHealthStatus,
  AiRoutingConfig,
  getDefaultAiRoutingConfig,
  normalizeAiRoutingConfig,
} from '../../shared/aiProviders';

export const AI_ROUTING_STORAGE_KEY = 'noesis_ai_routing_v1';

export const routingFromHealthStatus = (
  health?: AiHealthStatus | null
): AiRoutingConfig => {
  if (!health) return getDefaultAiRoutingConfig();
  return normalizeAiRoutingConfig({
    primary: {
      provider: health.primaryProvider,
      model: health.primaryModel,
    },
    fallback: {
      enabled: health.fallbackEnabled,
      provider: health.fallbackProvider,
      model: health.fallbackModel,
    },
  });
};

export const hasStoredAiRouting = (): boolean => {
  try {
    return Boolean(localStorage.getItem(AI_ROUTING_STORAGE_KEY));
  } catch {
    return false;
  }
};

export const loadStoredAiRouting = (
  defaults: AiRoutingConfig = getDefaultAiRoutingConfig()
): AiRoutingConfig => {
  try {
    const raw = localStorage.getItem(AI_ROUTING_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw);
    return normalizeAiRoutingConfig(parsed, defaults);
  } catch {
    return defaults;
  }
};

export const saveStoredAiRouting = (config: AiRoutingConfig): AiRoutingConfig => {
  const normalized = normalizeAiRoutingConfig(config);
  try {
    localStorage.setItem(AI_ROUTING_STORAGE_KEY, JSON.stringify(normalized));
  } catch {
    // ignore storage quota errors
  }
  return normalized;
};

export const clearStoredAiRouting = (): void => {
  try {
    localStorage.removeItem(AI_ROUTING_STORAGE_KEY);
  } catch {
    // ignore
  }
};
