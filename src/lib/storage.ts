export type DisplayMode = 'bilingual' | 'translated-only' | 'original';
export type TranslationStyle = 'subtle' | 'underline' | 'quote' | 'highlight';
export type ImageRenderMode = 'auto' | 'overlay' | 'card';

export interface ModelProfile {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  supportsVision: boolean;
  temperature: number;
  extraBodyJson: string;
}

export interface Settings {
  profiles: ModelProfile[];
  textProfileId: string;
  imageProfileId: string;
  targetLanguage: string;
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

export interface ProviderPreset {
  key: string;
  label: string;
  name: string;
  baseUrl: string;
  defaultModel: string;
  supportsVision: boolean;
  extraBodyJson: string;
}

export const PROVIDER_PRESETS: ProviderPreset[] = [
  {
    key: 'openai',
    label: 'OpenAI',
    name: 'OpenAI (GPT-4o-mini)',
    baseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    supportsVision: true,
    extraBodyJson: '',
  },
  {
    key: 'deepseek',
    label: 'DeepSeek',
    name: 'DeepSeek (deepseek-chat)',
    baseUrl: 'https://api.deepseek.com/v1',
    defaultModel: 'deepseek-chat',
    supportsVision: false,
    extraBodyJson: '',
  },
  {
    key: 'openrouter',
    label: 'OpenRouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-flash',
    supportsVision: true,
    extraBodyJson: '',
  },
  {
    key: 'siliconflow',
    label: 'SiliconFlow',
    name: 'SiliconFlow (硅基流动)',
    baseUrl: 'https://api.siliconflow.cn/v1',
    defaultModel: 'Qwen/Qwen2.5-7B-Instruct',
    supportsVision: false,
    extraBodyJson: '',
  },
  {
    key: 'ollama',
    label: 'Ollama 本地',
    name: 'Ollama 本地',
    baseUrl: 'http://127.0.0.1:11434/v1',
    defaultModel: 'qwen2.5:7b',
    supportsVision: false,
    extraBodyJson: '',
  },
  {
    key: 'custom',
    label: '自定义 OpenAI 兼容',
    name: '自定义模型',
    baseUrl: '',
    defaultModel: '',
    supportsVision: true,
    extraBodyJson: '',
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
    model: 'gpt-4o-mini',
    supportsVision: true,
    temperature: 0.2,
    extraBodyJson: '',
  },
];

export const DEFAULT_SETTINGS: Settings = {
  profiles: DEFAULT_PROFILES,
  textProfileId: 'default-text',
  imageProfileId: 'default-text',
  targetLanguage: 'zh-CN',
  displayMode: 'bilingual',
  translationStyle: 'subtle',
  concurrency: 3,
  batchMaxChars: 1400,
  batchMaxItems: 10,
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
      ? raw.profiles.map((p) => ({
          id: String(p.id || `profile-${Date.now()}`),
          name: String(p.name || '未命名配置'),
          baseUrl: String(p.baseUrl ?? ''),
          apiKey: String(p.apiKey ?? ''),
          model: String(p.model ?? ''),
          supportsVision: Boolean(p.supportsVision),
          temperature:
            typeof p.temperature === 'number' && Number.isFinite(p.temperature)
              ? Math.min(2, Math.max(0, p.temperature))
              : 0.2,
          extraBodyJson: String(p.extraBodyJson ?? ''),
        }))
      : DEFAULT_PROFILES.map((p) => ({ ...p }));

  const firstId = profiles[0]!.id;
  const textProfileId = profiles.some((p) => p.id === raw.textProfileId)
    ? String(raw.textProfileId)
    : firstId;
  const imageProfileId = profiles.some((p) => p.id === raw.imageProfileId)
    ? String(raw.imageProfileId)
    : firstId;

  return {
    profiles,
    textProfileId,
    imageProfileId,
    targetLanguage: String(raw.targetLanguage || DEFAULT_SETTINGS.targetLanguage),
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
    concurrency: clampInt(raw.concurrency, 1, 8, DEFAULT_SETTINGS.concurrency),
    batchMaxChars: clampInt(raw.batchMaxChars, 300, 6000, DEFAULT_SETTINGS.batchMaxChars),
    batchMaxItems: clampInt(raw.batchMaxItems, 1, 30, DEFAULT_SETTINGS.batchMaxItems),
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
