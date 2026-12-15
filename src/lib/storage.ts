import {
  isValidTemplateId,
  type TranslationTemplateId,
} from './llm/templates';

export type { TranslationTemplateId } from './llm/templates';

export type DisplayMode = 'bilingual' | 'translated-only' | 'original';
export type TranslationStyle = 'subtle' | 'underline' | 'quote' | 'highlight';
export type ImageRenderMode = 'auto' | 'overlay' | 'card';

export type ReasoningEffort =
  | 'default'
  | 'off'
  | 'minimal'
  | 'low'
  | 'medium'
  | 'high';

export type ReasoningProtocol =
  | 'auto'
  | 'openai'
  | 'thinking-toggle'
  | 'openrouter';

export interface ModelProfile {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  supportsVision: boolean;
  contextWindow: number;
  maxOutputTokens: number;
  reasoningEffort: ReasoningEffort;
  reasoningProtocol: ReasoningProtocol;
  extraBodyJson: string;
}

export interface Settings {
  settingsVersion: number;
  profiles: ModelProfile[];
  textProfileId: string;
  imageProfileId: string;
  targetLanguage: string;
  translationTemplate: TranslationTemplateId;
  displayMode: DisplayMode;
  translationStyle: TranslationStyle;
  concurrency: number;
  batchMaxChars: number;
  batchMaxItems: number;
  customSystemPrompt: string;
  showFloatingBall: boolean;
  enableSelectionTranslate: boolean;
  showImageHoverButton: boolean;
  imageMinWidth: number;
  imageMinHeight: number;
  imageMaxDimension: number;
  imageRenderMode: ImageRenderMode;
  autoTranslateDomains: string[];
  disabledDomains: string[];
}

export interface RecommendedModelOption {
  id: string;
  label?: string;
  contextWindow?: number;
  supportsVision?: boolean;
}

export interface ProviderPreset {
  key: string;
  label: string;
  name: string;
  baseUrl: string;
  defaultModel: string;
  supportsVision: boolean;
  contextWindow: number;
  maxOutputTokens: number;
  reasoningEffort: ReasoningEffort;
  reasoningProtocol: ReasoningProtocol;
  extraBodyJson: string;
  recommendedModels: RecommendedModelOption[];
}

export const CONTEXT_WINDOW_OPTIONS = [
  { value: 32768, label: '32K (32,768)' },
  { value: 65536, label: '64K (65,536)' },
  { value: 131072, label: '128K (131,072)' },
  { value: 262144, label: '256K (262,144)' },
  { value: 400000, label: '400K (400,000)' },
  { value: 1048576, label: '1M (1,048,576)' },
  { value: 2097152, label: '2M (2,097,152)' },
] as const;

export const MAX_OUTPUT_TOKEN_OPTIONS = [
  { value: 0, label: '模型默认（不限制）' },
  { value: 4096, label: '4K (4,096)' },
  { value: 8192, label: '8K (8,192)' },
  { value: 16384, label: '16K (16,384)' },
  { value: 32768, label: '32K (32,768)' },
  { value: 65536, label: '64K (65,536)' },
] as const;

export const REASONING_EFFORT_OPTIONS: Array<{
  value: ReasoningEffort;
  label: string;
  hint: string;
}> = [
  { value: 'default', label: '默认', hint: '不额外下发思考参数，沿用服务端默认策略' },
  { value: 'off', label: '关闭', hint: '关闭推理思考（低延迟、省 Token，适合网页翻译）' },
  { value: 'minimal', label: '极低', hint: '仅做极简思考，兼顾速度与复杂长句准确度' },
  { value: 'low', label: '低', hint: '轻量推理，适合长文档或学术/技术内容' },
  { value: 'medium', label: '中', hint: '中等推理深度，响应时间较长' },
  { value: 'high', label: '高', hint: '深度推理，延迟高，一般不建议用于实时网页翻译' },
];

export const REASONING_PROTOCOL_OPTIONS: Array<{
  value: ReasoningProtocol;
  label: string;
}> = [
  { value: 'auto', label: '自动识别' },
  { value: 'openai', label: 'OpenAI (reasoning_effort)' },
  { value: 'thinking-toggle', label: 'Qwen / 硅基 (enable_thinking)' },
  { value: 'openrouter', label: 'OpenRouter (reasoning)' },
];

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    key: 'openai',
    label: 'OpenAI',
    name: 'OpenAI (GPT-5 mini)',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-5-mini',
    supportsVision: true,
    contextWindow: 400000,
    maxOutputTokens: 0,
    reasoningEffort: 'minimal',
    reasoningProtocol: 'openai',
    extraBodyJson: '',
    recommendedModels: [
      { id: 'gpt-5-mini', contextWindow: 400000, supportsVision: true },
      { id: 'gpt-5', contextWindow: 400000, supportsVision: true },
      { id: 'gpt-4.1-mini', contextWindow: 1048576, supportsVision: true },
      { id: 'gpt-4.1', contextWindow: 1048576, supportsVision: true },
      { id: 'o4-mini', contextWindow: 200000, supportsVision: true },
    ],
  },
  {
    key: 'gemini',
    label: 'Gemini',
    name: 'Google Gemini (2.5 Flash)',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai',
    defaultModel: 'gemini-2.5-flash',
    supportsVision: true,
    contextWindow: 1048576,
    maxOutputTokens: 0,
    reasoningEffort: 'off',
    reasoningProtocol: 'openai',
    extraBodyJson: '',
    recommendedModels: [
      { id: 'gemini-2.5-flash', contextWindow: 1048576, supportsVision: true },
      { id: 'gemini-2.5-pro', contextWindow: 1048576, supportsVision: true },
      { id: 'gemini-2.5-flash-lite', contextWindow: 1048576, supportsVision: true },
    ],
  },
  {
    key: 'openrouter',
    label: 'OpenRouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-flash',
    supportsVision: true,
    contextWindow: 1048576,
    maxOutputTokens: 0,
    reasoningEffort: 'off',
    reasoningProtocol: 'openrouter',
    extraBodyJson: '',
    recommendedModels: [
      { id: 'google/gemini-2.5-flash', contextWindow: 1048576, supportsVision: true },
      { id: 'anthropic/claude-sonnet-4', contextWindow: 200000, supportsVision: true },
      { id: 'openai/gpt-5-mini', contextWindow: 400000, supportsVision: true },
      { id: 'deepseek/deepseek-chat-v3-0324', contextWindow: 131072, supportsVision: false },
      { id: 'qwen/qwen3-235b-a22b', contextWindow: 131072, supportsVision: false },
    ],
  },
  {
    key: 'deepseek',
    label: 'DeepSeek',
    name: 'DeepSeek (deepseek-chat)',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    supportsVision: false,
    contextWindow: 131072,
    maxOutputTokens: 0,
    reasoningEffort: 'default',
    reasoningProtocol: 'auto',
    extraBodyJson: '',
    recommendedModels: [
      { id: 'deepseek-chat', contextWindow: 131072, supportsVision: false },
      { id: 'deepseek-reasoner', contextWindow: 131072, supportsVision: false },
    ],
  },
  {
    key: 'dashscope',
    label: '阿里云百炼',
    name: '阿里云百炼 / Qwen',
    baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    defaultModel: 'qwen-plus',
    supportsVision: false,
    contextWindow: 131072,
    maxOutputTokens: 0,
    reasoningEffort: 'off',
    reasoningProtocol: 'thinking-toggle',
    extraBodyJson: '',
    recommendedModels: [
      { id: 'qwen-plus', contextWindow: 131072, supportsVision: false },
      { id: 'qwen-turbo', contextWindow: 1048576, supportsVision: false },
      { id: 'qwen3-235b-a22b', contextWindow: 131072, supportsVision: false },
      { id: 'qwen-vl-max', contextWindow: 131072, supportsVision: true },
    ],
  },
  {
    key: 'siliconflow',
    label: 'SiliconFlow',
    name: 'SiliconFlow (硅基流动)',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'Qwen/Qwen3-32B',
    supportsVision: false,
    contextWindow: 131072,
    maxOutputTokens: 0,
    reasoningEffort: 'off',
    reasoningProtocol: 'thinking-toggle',
    extraBodyJson: '',
    recommendedModels: [
      { id: 'Qwen/Qwen3-32B', contextWindow: 131072, supportsVision: false },
      { id: 'Qwen/Qwen3-8B', contextWindow: 131072, supportsVision: false },
      { id: 'deepseek-ai/DeepSeek-V3', contextWindow: 131072, supportsVision: false },
      { id: 'Qwen/Qwen2.5-VL-72B-Instruct', contextWindow: 32768, supportsVision: true },
    ],
  },
  {
    key: 'xai',
    label: 'xAI Grok',
    name: 'xAI (Grok 3 mini)',
    baseUrl: 'https://api.x.ai/v1',
    defaultModel: 'grok-3-mini',
    supportsVision: true,
    contextWindow: 131072,
    maxOutputTokens: 0,
    reasoningEffort: 'low',
    reasoningProtocol: 'openai',
    extraBodyJson: '',
    recommendedModels: [
      { id: 'grok-3-mini', contextWindow: 131072, supportsVision: true },
      { id: 'grok-3', contextWindow: 131072, supportsVision: true },
      { id: 'grok-4', contextWindow: 262144, supportsVision: true },
    ],
  },
  {
    key: 'ollama',
    label: 'Ollama 本地',
    name: 'Ollama 本地',
    baseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen3:14b',
    supportsVision: false,
    contextWindow: 131072,
    maxOutputTokens: 0,
    reasoningEffort: 'off',
    reasoningProtocol: 'auto',
    extraBodyJson: '',
    recommendedModels: [
      { id: 'qwen3:14b', contextWindow: 131072, supportsVision: false },
      { id: 'qwen3:8b', contextWindow: 131072, supportsVision: false },
      { id: 'gemma3:12b', contextWindow: 131072, supportsVision: true },
      { id: 'qwen2.5vl:7b', contextWindow: 32768, supportsVision: true },
    ],
  },
  {
    key: 'custom',
    label: '自定义 OpenAI 兼容',
    name: '自定义模型',
    baseUrl: '',
    defaultModel: '',
    supportsVision: true,
    contextWindow: 262144,
    maxOutputTokens: 0,
    reasoningEffort: 'default',
    reasoningProtocol: 'auto',
    extraBodyJson: '',
    recommendedModels: [],
  },
];

export const SUPPORTED_LANGUAGES = [
  { code: 'zh-CN', label: '简体中文' },
  { code: 'zh-TW', label: '繁體中文' },
  { code: 'en', label: 'English' },
  { code: 'ja', label: '日本語' },
  { code: 'ko', label: '한국어' },
  { code: 'fr', label: 'Français' },
  { code: 'de', label: 'Deutsch' },
  { code: 'es', label: 'Español' },
  { code: 'ru', label: 'Русский' },
] as const;

export const DEFAULT_PROFILES: ModelProfile[] = [
  {
    id: 'default-text',
    name: '默认文本模型 (OpenAI 兼容)',
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: 'gpt-5-mini',
    supportsVision: true,
    contextWindow: 400000,
    maxOutputTokens: 0,
    reasoningEffort: 'minimal',
    reasoningProtocol: 'auto',
    extraBodyJson: '',
  },
];

export const CURRENT_SETTINGS_VERSION = 2;

export const DEFAULT_SETTINGS: Settings = {
  settingsVersion: CURRENT_SETTINGS_VERSION,
  profiles: DEFAULT_PROFILES,
  textProfileId: 'default-text',
  imageProfileId: 'default-text',
  targetLanguage: 'zh-CN',
  translationTemplate: 'auto',
  displayMode: 'bilingual',
  translationStyle: 'subtle',
  concurrency: 1,
  batchMaxChars: 12000,
  batchMaxItems: 80,
  customSystemPrompt: '',
  showFloatingBall: true,
  enableSelectionTranslate: true,
  showImageHoverButton: true,
  imageMinWidth: 120,
  imageMinHeight: 80,
  imageMaxDimension: 1536,
  imageRenderMode: 'auto',
  autoTranslateDomains: [],
  disabledDomains: [],
};

const STORAGE_KEY = 'k_translate_settings_v1';

const VALID_EFFORTS = new Set<ReasoningEffort>([
  'default',
  'off',
  'minimal',
  'low',
  'medium',
  'high',
]);

const VALID_PROTOCOLS = new Set<ReasoningProtocol>([
  'auto',
  'openai',
  'thinking-toggle',
  'openrouter',
]);

function normalizeProfile(raw: Partial<ModelProfile>): ModelProfile {
  const effort =
    typeof raw.reasoningEffort === 'string' &&
    VALID_EFFORTS.has(raw.reasoningEffort as ReasoningEffort)
      ? (raw.reasoningEffort as ReasoningEffort)
      : 'default';

  const protocol =
    typeof raw.reasoningProtocol === 'string' &&
    VALID_PROTOCOLS.has(raw.reasoningProtocol as ReasoningProtocol)
      ? (raw.reasoningProtocol as ReasoningProtocol)
      : 'auto';

  return {
    id: String(raw.id || `profile-${Date.now()}`),
    name: String(raw.name || '未命名配置'),
    baseUrl: String(raw.baseUrl ?? ''),
    apiKey: String(raw.apiKey ?? ''),
    model: String(raw.model ?? ''),
    supportsVision: Boolean(raw.supportsVision),
    contextWindow: clampInt(raw.contextWindow, 4096, 4_194_304, 262144),
    maxOutputTokens: clampInt(raw.maxOutputTokens, 0, 262_144, 0),
    reasoningEffort: effort,
    reasoningProtocol: protocol,
    extraBodyJson: String(raw.extraBodyJson ?? ''),
  };
}

export function mergeSettings(raw: Partial<Settings> | undefined | null): Settings {
  if (!raw || typeof raw !== 'object') {
    return {
      ...DEFAULT_SETTINGS,
      profiles: DEFAULT_PROFILES.map((p) => ({ ...p })),
      autoTranslateDomains: [],
      disabledDomains: [],
    };
  }

  const profiles =
    Array.isArray(raw.profiles) && raw.profiles.length > 0
      ? raw.profiles.map((p) => normalizeProfile(p))
      : DEFAULT_PROFILES.map((p) => ({ ...p }));

  const firstId = profiles[0]!.id;
  const textProfileId = profiles.some((p) => p.id === raw.textProfileId)
    ? String(raw.textProfileId)
    : firstId;
  const imageProfileId = profiles.some((p) => p.id === raw.imageProfileId)
    ? String(raw.imageProfileId)
    : firstId;

  const isLegacyV1 =
    typeof raw.settingsVersion !== 'number' ||
    raw.settingsVersion < CURRENT_SETTINGS_VERSION;

  let rawConcurrency = raw.concurrency;
  let rawBatchMaxChars = raw.batchMaxChars;
  let rawBatchMaxItems = raw.batchMaxItems;

  if (isLegacyV1) {
    if (rawConcurrency === 3) rawConcurrency = DEFAULT_SETTINGS.concurrency;
    if (rawBatchMaxChars === 1400) rawBatchMaxChars = DEFAULT_SETTINGS.batchMaxChars;
    if (rawBatchMaxItems === 10) rawBatchMaxItems = DEFAULT_SETTINGS.batchMaxItems;
  }

  return {
    settingsVersion: CURRENT_SETTINGS_VERSION,
    profiles,
    textProfileId,
    imageProfileId,
    targetLanguage: String(raw.targetLanguage || DEFAULT_SETTINGS.targetLanguage),
    translationTemplate: isValidTemplateId(raw.translationTemplate)
      ? raw.translationTemplate
      : DEFAULT_SETTINGS.translationTemplate,
    displayMode:
      raw.displayMode === 'bilingual' ||
      raw.displayMode === 'translated-only' ||
      raw.displayMode === 'original'
        ? raw.displayMode
        : DEFAULT_SETTINGS.displayMode,
    translationStyle:
      raw.translationStyle === 'subtle' ||
      raw.translationStyle === 'underline' ||
      raw.translationStyle === 'quote' ||
      raw.translationStyle === 'highlight'
        ? raw.translationStyle
        : DEFAULT_SETTINGS.translationStyle,
    concurrency: clampInt(rawConcurrency, 1, 6, DEFAULT_SETTINGS.concurrency),
    batchMaxChars: clampInt(
      rawBatchMaxChars,
      1000,
      100000,
      DEFAULT_SETTINGS.batchMaxChars,
    ),
    batchMaxItems: clampInt(rawBatchMaxItems, 5, 500, DEFAULT_SETTINGS.batchMaxItems),
    customSystemPrompt: String(raw.customSystemPrompt ?? ''),
    showFloatingBall:
      typeof raw.showFloatingBall === 'boolean'
        ? raw.showFloatingBall
        : DEFAULT_SETTINGS.showFloatingBall,
    enableSelectionTranslate:
      typeof raw.enableSelectionTranslate === 'boolean'
        ? raw.enableSelectionTranslate
        : DEFAULT_SETTINGS.enableSelectionTranslate,
    showImageHoverButton:
      typeof raw.showImageHoverButton === 'boolean'
        ? raw.showImageHoverButton
        : DEFAULT_SETTINGS.showImageHoverButton,
    imageMinWidth: clampInt(raw.imageMinWidth, 40, 600, DEFAULT_SETTINGS.imageMinWidth),
    imageMinHeight: clampInt(raw.imageMinHeight, 40, 600, DEFAULT_SETTINGS.imageMinHeight),
    imageMaxDimension: clampInt(
      raw.imageMaxDimension,
      512,
      4096,
      DEFAULT_SETTINGS.imageMaxDimension,
    ),
    imageRenderMode:
      raw.imageRenderMode === 'auto' ||
      raw.imageRenderMode === 'overlay' ||
      raw.imageRenderMode === 'card'
        ? raw.imageRenderMode
        : DEFAULT_SETTINGS.imageRenderMode,
    autoTranslateDomains: normalizeDomainList(raw.autoTranslateDomains),
    disabledDomains: normalizeDomainList(raw.disabledDomains),
  };
}

export function computeEffectiveBatchLimits(
  settings: Settings,
  profile: ModelProfile,
): { maxChars: number; maxItems: number } {
  const ctxWindow = Math.max(4096, profile.contextWindow || 262144);
  let safeCap = Math.max(1500, Math.floor(ctxWindow * 0.25 * 2.5));
  if (profile.maxOutputTokens > 0) {
    const outCap = Math.max(1500, Math.floor(profile.maxOutputTokens * 2.2));
    safeCap = Math.min(safeCap, outCap);
  }
  return {
    maxChars: Math.max(1000, Math.min(settings.batchMaxChars, safeCap)),
    maxItems: settings.batchMaxItems,
  };
}

export function formatContextWindowLabel(tokens: number): string {
  if (tokens >= 1_000_000) {
    const m = tokens / 1_048_576;
    return Number.isInteger(m) ? `${m}M` : `${(tokens / 1_000_000).toFixed(1)}M`;
  }
  if (tokens >= 1000) {
    const k = Math.round(tokens / 1024);
    if (tokens === 400000) return '400K';
    return `${k}K`;
  }
  return String(tokens);
}

function clampInt(val: unknown, min: number, max: number, fallback: number): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, Math.round(val)));
}

function normalizeDomainList(list: unknown): string[] {
  if (!Array.isArray(list)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const clean = String(item ?? '')
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, '')
      .replace(/\/.*$/, '');
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

export function isDomainInList(hostname: string, list: string[]): boolean {
  const host = hostname.trim().toLowerCase();
  if (!host) return false;
  return list.some((pattern) => {
    if (pattern.startsWith('*.')) {
      const base = pattern.slice(2);
      return host === base || host.endsWith('.' + base);
    }
    return host === pattern || host.endsWith('.' + pattern);
  });
}

export function getActiveTextProfile(settings: Settings): ModelProfile {
  return (
    settings.profiles.find((p) => p.id === settings.textProfileId) ??
    settings.profiles[0] ??
    DEFAULT_PROFILES[0]!
  );
}

export function getActiveImageProfile(settings: Settings): ModelProfile {
  return (
    settings.profiles.find((p) => p.id === settings.imageProfileId) ??
    settings.profiles[0] ??
    DEFAULT_PROFILES[0]!
  );
}

export function isLocalEndpoint(baseUrl: string): boolean {
  try {
    const u = new URL(baseUrl);
    return (
      u.hostname === 'localhost' ||
      u.hostname === '127.0.0.1' ||
      u.hostname === '::1' ||
      u.hostname === '[::1]'
    );
  } catch {
    return false;
  }
}

export function isProfileConfigured(profile: ModelProfile | undefined): boolean {
  if (!profile) return false;
  const base = profile.baseUrl.trim();
  const model = profile.model.trim();
  if (!base || !model) return false;
  if (!isLocalEndpoint(base) && !profile.apiKey.trim()) return false;
  return true;
}

export function getLanguageDisplayName(code: string): string {
  const found = SUPPORTED_LANGUAGES.find((l) => l.code === code);
  return found ? found.label : code;
}

export async function getSettings(): Promise<Settings> {
  const res = await chrome.storage.local.get(STORAGE_KEY);
  return mergeSettings(res[STORAGE_KEY] as Partial<Settings> | undefined);
}

export async function saveSettings(next: Settings): Promise<Settings> {
  const normalized = mergeSettings(next);
  await chrome.storage.local.set({ [STORAGE_KEY]: normalized });
  return normalized;
}

export async function updateSettings(
  updater: (prev: Settings) => Settings,
): Promise<Settings> {
  const current = await getSettings();
  return saveSettings(updater(current));
}

export function subscribeSettings(listener: (settings: Settings) => void): () => void {
  const handler = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => {
    if (areaName !== 'local' || !changes[STORAGE_KEY]) return;
    listener(mergeSettings(changes[STORAGE_KEY].newValue as Partial<Settings> | undefined));
  };
  chrome.storage.onChanged.addListener(handler);
  return () => chrome.storage.onChanged.removeListener(handler);
}
