import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Database,
  Eye,
  EyeOff,
  FileText,
  Globe,
  Image as ImageIcon,
  Languages,
  Loader2,
  Plus,
  RefreshCw,
  Server,
  Trash2,
  XCircle,
} from 'lucide-react';
import { TemplatePicker } from '../../src/components/TemplatePicker';
import {
  buildChatEndpoint,
  buildModelExtraParams,
  parseExtraBody,
} from '../../src/lib/llm/openai-client';
import type { RuntimeRequest } from '../../src/lib/messaging';
import {
  CONTEXT_WINDOW_OPTIONS,
  MAX_OUTPUT_TOKEN_OPTIONS,
  PROVIDER_PRESETS,
  REASONING_EFFORT_OPTIONS,
  REASONING_PROTOCOL_OPTIONS,
  SUPPORTED_LANGUAGES,
  computeEffectiveBatchLimits,
  formatContextWindowLabel,
  getActiveTextProfile,
  getSettings,
  mergeSettings,
  saveSettings,
  type ImageRenderMode,
  type ModelProfile,
  type ProviderPreset,
  type Settings,
  type TranslationStyle,
} from '../../src/lib/storage';

type TabKey = 'models' | 'web' | 'image' | 'rules';

export const App: React.FC = () => {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [activeTab, setActiveTab] = useState<TabKey>('models');
  const [selectedProfileId, setSelectedProfileId] = useState<string>('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [saveTip, setSaveTip] = useState<string | null>(null);

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    ok: boolean;
    latencyMs: number;
    reply?: string;
    error?: string;
  } | null>(null);

  const [fetchingModels, setFetchingModels] = useState(false);
  const [fetchedModels, setFetchedModels] = useState<string[]>([]);
  const [fetchModelsError, setFetchModelsError] = useState<string | null>(null);

  const [cacheStats, setCacheStats] = useState<{
    textCount: number;
    imageCount: number;
    totalBytes: number;
  } | null>(null);
  const [newAutoDomain, setNewAutoDomain] = useState('');
  const [newDisabledDomain, setNewDisabledDomain] = useState('');

  const loadCacheStats = async () => {
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'GET_CACHE_STATS',
      } satisfies RuntimeRequest)) as {
        ok: boolean;
        stats?: { textCount: number; imageCount: number; totalBytes: number };
      };
      if (res.ok && res.stats) {
        setCacheStats(res.stats);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    void getSettings().then((s) => {
      setSettings(s);
      setSelectedProfileId(s.textProfileId || s.profiles[0]?.id || '');
    });
    void loadCacheStats();
  }, []);

  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());
  const saveTipTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const persist = (updater: Settings | ((prev: Settings) => Settings)) => {
    setSettings((prev) => {
      if (!prev) return prev;
      const next = mergeSettings(
        typeof updater === 'function' ? updater(prev) : updater,
      );
      saveQueueRef.current = saveQueueRef.current
        .then(() => saveSettings(next))
        .then(() => undefined)
        .catch(() => undefined);
      return next;
    });
    setSaveTip('已保存');
    if (saveTipTimerRef.current) clearTimeout(saveTipTimerRef.current);
    saveTipTimerRef.current = setTimeout(() => {
      setSaveTip((prev) => (prev === '已保存' ? null : prev));
    }, 1500);
  };

  const selectedProfile = useMemo(() => {
    if (!settings) return null;
    return (
      settings.profiles.find((p) => p.id === selectedProfileId) ??
      settings.profiles[0] ??
      null
    );
  }, [settings, selectedProfileId]);

  const extraBodyError = useMemo(() => {
    if (!selectedProfile?.extraBodyJson.trim()) return null;
    try {
      parseExtraBody(selectedProfile.extraBodyJson);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  }, [selectedProfile?.extraBodyJson]);

  const endpointPreview = useMemo(() => {
    if (!selectedProfile?.baseUrl.trim()) return '';
    try {
      return buildChatEndpoint(selectedProfile.baseUrl);
    } catch {
      return '';
    }
  }, [selectedProfile?.baseUrl]);

  const matchingPreset = useMemo(() => {
    if (!selectedProfile) return null;
    const base = selectedProfile.baseUrl.trim().toLowerCase();
    if (!base) return null;
    try {
      const host = new URL(base).hostname;
      return (
        PROVIDER_PRESETS.find((preset) => {
          if (!preset.baseUrl) return false;
          try {
            return new URL(preset.baseUrl).hostname === host;
          } catch {
            return false;
          }
        }) ?? null
      );
    } catch {
      return null;
    }
  }, [selectedProfile]);

  const modelExtraPreview = useMemo(() => {
    if (!selectedProfile) return '{}';
    return JSON.stringify(buildModelExtraParams(selectedProfile));
  }, [selectedProfile]);

  const activeTextProfile = useMemo(
    () => (settings ? getActiveTextProfile(settings) : null),
    [settings],
  );

  const effectiveBatchLimits = useMemo(() => {
    if (!settings || !activeTextProfile) return null;
    return computeEffectiveBatchLimits(settings, activeTextProfile);
  }, [settings, activeTextProfile]);

  if (!settings || !selectedProfile) {
    return (
      <div className="flex min-h-screen items-center justify-center text-sm text-slate-500">
        加载配置中…
      </div>
    );
  }

  const updateProfile = (patch: Partial<ModelProfile>) => {
    const targetId = selectedProfile.id;
    persist((prev) => ({
      ...prev,
      profiles: prev.profiles.map((p) =>
        p.id === targetId ? { ...p, ...patch } : p,
      ),
    }));
  };

  const addFromPreset = (preset: ProviderPreset) => {
    const id = `profile-${Date.now()}`;
    const newProfile: ModelProfile = {
      id,
      name: preset.name,
      baseUrl: preset.baseUrl,
      apiKey: '',
      model: preset.defaultModel,
      supportsVision: preset.supportsVision,
      contextWindow: preset.contextWindow,
      maxOutputTokens: preset.maxOutputTokens,
      reasoningEffort: preset.reasoningEffort,
      reasoningProtocol: preset.reasoningProtocol,
      extraBodyJson: preset.extraBodyJson,
    };
    const next = {
      ...settings,
      profiles: [...settings.profiles, newProfile],
    };
    setSelectedProfileId(id);
    setTestResult(null);
    setFetchedModels([]);
    void persist(next);
  };

  const deleteSelectedProfile = () => {
    if (settings.profiles.length <= 1) return;
    const nextProfiles = settings.profiles.filter((p) => p.id !== selectedProfile.id);
    const fallbackId = nextProfiles[0]!.id;
    setSelectedProfileId(fallbackId);
    void persist({
      ...settings,
      profiles: nextProfiles,
      textProfileId:
        settings.textProfileId === selectedProfile.id
          ? fallbackId
          : settings.textProfileId,
      imageProfileId:
        settings.imageProfileId === selectedProfile.id
          ? fallbackId
          : settings.imageProfileId,
    });
  };

  const handleTestConnection = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'TEST_CONNECTION',
        profile: selectedProfile,
      } satisfies RuntimeRequest)) as {
        ok: boolean;
        latencyMs: number;
        reply?: string;
        error?: string;
      };
      setTestResult(res);
    } catch (err) {
      setTestResult({
        ok: false,
        latencyMs: 0,
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      setTesting(false);
    }
  };

  const handleFetchModels = async () => {
    setFetchingModels(true);
    setFetchModelsError(null);
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'FETCH_MODELS',
        profile: selectedProfile,
      } satisfies RuntimeRequest)) as {
        ok: boolean;
        models?: string[];
        error?: string;
      };
      if (!res.ok) throw new Error(res.error || '拉取失败');
      setFetchedModels(res.models ?? []);
    } catch (err) {
      setFetchModelsError(err instanceof Error ? err.message : String(err));
    } finally {
      setFetchingModels(false);
    }
  };

  const handleClearCache = async () => {
    await chrome.runtime.sendMessage({ type: 'CLEAR_CACHE' } satisfies RuntimeRequest);
    await loadCacheStats();
  };

  const imageBindingProfile = settings.profiles.find(
    (p) => p.id === settings.imageProfileId,
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <div className="mx-auto flex max-w-6xl gap-6 px-6 py-8">
        {/* Sidebar */}
        <aside className="w-60 shrink-0">
          <div className="mb-6 flex items-center gap-3 px-2">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-indigo-600 text-white shadow">
              <Languages className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-base font-bold text-slate-900">K-Translate</h1>
              <p className="text-xs text-slate-500">轻量化 LLM 翻译插件</p>
            </div>
          </div>

          <nav className="space-y-1">
            {(
              [
                ['models', '模型与 API', Server],
                ['web', '网页双语翻译', FileText],
                ['image', '图片视觉翻译', ImageIcon],
                ['rules', '站点规则与缓存', Database],
              ] as const
            ).map(([key, label, Icon]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  activeTab === key
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'text-slate-600 hover:bg-white hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{label}</span>
              </button>
            ))}
          </nav>

          {saveTip && (
            <div
              data-kt-save-tip="1"
              className="mt-4 flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-700"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>{saveTip}</span>
            </div>
          )}
        </aside>

        {/* Main Panel */}
        <main className="min-w-0 flex-1 space-y-6">
          {activeTab === 'models' && (
            <>
              {/* Active bindings */}
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="mb-4 text-base font-semibold">默认模型分配</h2>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-600">
                      网页文本 & 划词默认模型
                    </label>
                    <select
                      value={settings.textProfileId}
                      onChange={(e) =>
                        void persist({ ...settings, textProfileId: e.target.value })
                      }
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                    >
                      {settings.profiles.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.model || '未填模型'})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-600">
                      图片视觉翻译默认模型
                    </label>
                    <select
                      value={settings.imageProfileId}
                      onChange={(e) =>
                        void persist({ ...settings, imageProfileId: e.target.value })
                      }
                      className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                    >
                      {settings.profiles.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.model || '未填模型'})
                        </option>
                      ))}
                    </select>
                    {imageBindingProfile && !imageBindingProfile.supportsVision && (
                      <p className="mt-1 text-xs text-amber-600">
                        提示：所选配置未勾选“支持图片视觉输入”，若实际为纯文本模型将无法翻译图片。
                      </p>
                    )}
                  </div>
                </div>
              </section>

              {/* Profile Manager */}
              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-base font-semibold">
                    OpenAI 兼容 API 配置列表
                  </h2>
                  <div className="flex flex-wrap gap-1.5">
                    {PROVIDER_PRESETS.map((preset) => (
                      <button
                        key={preset.key}
                        type="button"
                        onClick={() => addFromPreset(preset)}
                        className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-indigo-50 hover:text-indigo-700"
                      >
                        <Plus className="h-3 w-3" />
                        <span>{preset.label}</span>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-12">
                  {/* Profile selector list */}
                  <div className="space-y-1.5 md:col-span-4">
                    {settings.profiles.map((p) => {
                      const effortLabel =
                        REASONING_EFFORT_OPTIONS.find(
                          (o) => o.value === p.reasoningEffort,
                        )?.label ?? '默认';
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            setSelectedProfileId(p.id);
                            setTestResult(null);
                            setFetchedModels([]);
                          }}
                          className={`flex w-full flex-col rounded-xl border px-3 py-2.5 text-left transition ${
                            p.id === selectedProfile.id
                              ? 'border-indigo-500 bg-indigo-50/70'
                              : 'border-slate-200 bg-white hover:bg-slate-50'
                          }`}
                        >
                          <span className="truncate text-sm font-medium text-slate-900">
                            {p.name}
                          </span>
                          <span className="truncate text-xs text-slate-500">
                            {p.model || '未设置 Model ID'}
                          </span>
                          <div className="mt-1 flex flex-wrap items-center gap-1 text-[10px] text-slate-500">
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">
                              {formatContextWindowLabel(p.contextWindow)}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5">
                              思考: {effortLabel}
                            </span>
                            {p.supportsVision && (
                              <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-indigo-700">
                                Vision
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Profile editor */}
                  <div className="space-y-4 md:col-span-8">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        配置名称
                      </label>
                      <input
                        type="text"
                        value={selectedProfile.name}
                        onChange={(e) => updateProfile({ name: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        API Base URL
                      </label>
                      <input
                        type="text"
                        data-kt-input-baseurl="1"
                        placeholder="https://api.openai.com/v1"
                        value={selectedProfile.baseUrl}
                        onChange={(e) => updateProfile({ baseUrl: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      />
                      {endpointPreview && (
                        <p className="mt-1 truncate text-[11px] text-slate-500">
                          实际请求端点：{endpointPreview}
                        </p>
                      )}
                    </div>

                    <div>
                      <label className="mb-1 block text-xs font-medium text-slate-600">
                        API Key（仅保存在本地浏览器，本地 Ollama 可留空）
                      </label>
                      <div className="relative">
                        <input
                          type={showApiKey ? 'text' : 'password'}
                          data-kt-input-apikey="1"
                          placeholder="sk-..."
                          value={selectedProfile.apiKey}
                          onChange={(e) => updateProfile({ apiKey: e.target.value })}
                          className="w-full rounded-xl border border-slate-200 py-2 pl-3 pr-10 text-sm focus:border-indigo-500 focus:outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => setShowApiKey((v) => !v)}
                          className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-600"
                        >
                          {showApiKey ? (
                            <EyeOff className="h-4 w-4" />
                          ) : (
                            <Eye className="h-4 w-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-xs font-medium text-slate-600">
                          Model ID
                        </label>
                        <button
                          type="button"
                          onClick={() => void handleFetchModels()}
                          disabled={fetchingModels}
                          className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700 disabled:opacity-50"
                        >
                          <RefreshCw
                            className={`h-3 w-3 ${fetchingModels ? 'animate-spin' : ''}`}
                          />
                          <span>拉取可用模型</span>
                        </button>
                      </div>
                      <input
                        type="text"
                        data-kt-input-model="1"
                        placeholder="例如 gpt-5-mini / gemini-2.5-flash / deepseek-chat / qwen3-32b"
                        value={selectedProfile.model}
                        onChange={(e) => updateProfile({ model: e.target.value })}
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                      />
                      {(() => {
                        const suggestions =
                          matchingPreset && matchingPreset.recommendedModels.length > 0
                            ? matchingPreset.recommendedModels
                            : [
                                { id: 'gpt-5-mini', contextWindow: 400000, supportsVision: true },
                                { id: 'gemini-2.5-flash', contextWindow: 1048576, supportsVision: true },
                                { id: 'deepseek-chat', contextWindow: 131072, supportsVision: false },
                                { id: 'claude-sonnet-4', contextWindow: 200000, supportsVision: true },
                              ];
                        return (
                          <div className="mt-2 flex flex-wrap items-center gap-1.5">
                            <span className="text-[11px] text-slate-400">
                              主流推荐：
                            </span>
                            {suggestions.map((item) => (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() =>
                                  updateProfile({
                                    model: item.id,
                                    ...(item.contextWindow
                                      ? { contextWindow: item.contextWindow }
                                      : {}),
                                    ...(typeof item.supportsVision === 'boolean'
                                      ? { supportsVision: item.supportsVision }
                                      : {}),
                                    ...(matchingPreset
                                      ? {
                                          reasoningProtocol:
                                            matchingPreset.reasoningProtocol,
                                          reasoningEffort:
                                            matchingPreset.reasoningEffort,
                                        }
                                      : {}),
                                  })
                                }
                                className={`rounded-lg border px-2 py-0.5 text-[11px] transition ${
                                  selectedProfile.model === item.id
                                    ? 'border-indigo-400 bg-indigo-50 font-medium text-indigo-700'
                                    : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-indigo-300 hover:text-indigo-700'
                                }`}
                              >
                                {item.id}
                              </button>
                            ))}
                          </div>
                        );
                      })()}
                      {fetchModelsError && (
                        <p className="mt-1 text-xs text-red-600">{fetchModelsError}</p>
                      )}
                      {fetchedModels.length > 0 && (
                        <select
                          value=""
                          onChange={(e) => {
                            if (e.target.value) updateProfile({ model: e.target.value });
                          }}
                          className="mt-2 w-full rounded-xl border border-indigo-200 bg-indigo-50/40 px-3 py-1.5 text-xs text-slate-800"
                        >
                          <option value="">
                            从拉取到的 {fetchedModels.length} 个模型中快速选择…
                          </option>
                          {fetchedModels.map((id) => (
                            <option key={id} value={id}>
                              {id}
                            </option>
                          ))}
                        </select>
                      )}
                    </div>

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-600">
                          上下文窗口 (Context Window)
                        </label>
                        <select
                          data-kt-select-context="1"
                          value={
                            CONTEXT_WINDOW_OPTIONS.some(
                              (o) => o.value === selectedProfile.contextWindow,
                            )
                              ? selectedProfile.contextWindow
                              : 'custom'
                          }
                          onChange={(e) => {
                            const val = Number.parseInt(e.target.value, 10);
                            if (Number.isFinite(val)) {
                              updateProfile({ contextWindow: val });
                            }
                          }}
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                        >
                          {CONTEXT_WINDOW_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                          {!CONTEXT_WINDOW_OPTIONS.some(
                            (o) => o.value === selectedProfile.contextWindow,
                          ) && (
                            <option value="custom">
                              自定义 ({selectedProfile.contextWindow.toLocaleString()})
                            </option>
                          )}
                        </select>
                      </div>

                      <div>
                        <label className="mb-1 block text-xs font-medium text-slate-600">
                          最大输出 Token (Max Output)
                        </label>
                        <select
                          data-kt-select-max-output="1"
                          value={selectedProfile.maxOutputTokens}
                          onChange={(e) =>
                            updateProfile({
                              maxOutputTokens: Number.parseInt(e.target.value, 10) || 0,
                            })
                          }
                          className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
                        >
                          {MAX_OUTPUT_TOKEN_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div>
                      <div className="mb-1.5 flex items-center justify-between">
                        <label className="text-xs font-medium text-slate-600">
                          思考强度 (Reasoning Effort)
                        </label>
                        <span className="text-[11px] text-slate-400">
                          网页翻译推荐「关闭」或「极低」
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-6">
                        {REASONING_EFFORT_OPTIONS.map((opt) => (
                          <button
                            key={opt.value}
                            type="button"
                            data-kt-effort-btn={opt.value}
                            title={opt.hint}
                            onClick={() => updateProfile({ reasoningEffort: opt.value })}
                            className={`rounded-xl border px-2.5 py-1.5 text-xs font-medium transition ${
                              selectedProfile.reasoningEffort === opt.value
                                ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                                : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                            }`}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                      <p className="mt-1 text-[11px] text-slate-500">
                        {
                          REASONING_EFFORT_OPTIONS.find(
                            (o) => o.value === selectedProfile.reasoningEffort,
                          )?.hint
                        }
                      </p>

                      {selectedProfile.reasoningEffort !== 'default' && (
                        <div className="mt-2.5 rounded-xl border border-slate-200 bg-slate-50/70 p-3">
                          <div className="grid grid-cols-1 items-center gap-2 sm:grid-cols-2">
                            <div>
                              <label className="mb-1 block text-[11px] font-medium text-slate-600">
                                思考参数协议格式
                              </label>
                              <select
                                value={selectedProfile.reasoningProtocol}
                                onChange={(e) =>
                                  updateProfile({
                                    reasoningProtocol: e.target
                                      .value as ModelProfile['reasoningProtocol'],
                                  })
                                }
                                className="w-full rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
                              >
                                {REASONING_PROTOCOL_OPTIONS.map((opt) => (
                                  <option key={opt.value} value={opt.value}>
                                    {opt.label}
                                  </option>
                                ))}
                              </select>
                            </div>
                            <div>
                              <div className="mb-1 text-[11px] font-medium text-slate-600">
                                实际附加参数预览
                              </div>
                              <code className="block truncate rounded-lg bg-slate-900 px-2.5 py-1.5 font-mono text-[11px] text-emerald-300">
                                {modelExtraPreview}
                              </code>
                            </div>
                          </div>
                        </div>
                      )}
                    </div>

                    <label className="flex items-center gap-2 text-sm text-slate-700">
                      <input
                        type="checkbox"
                        checked={selectedProfile.supportsVision}
                        onChange={(e) =>
                          updateProfile({ supportsVision: e.target.checked })
                        }
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span>此模型支持图片视觉输入（Vision / Multimodal）</span>
                    </label>

                    <div>
                      <div className="mb-1 flex items-center justify-between">
                        <label className="text-xs font-medium text-slate-600">
                          额外请求体 JSON（可选，会覆盖上方自动生成的参数）
                        </label>
                      </div>
                      <textarea
                        rows={2}
                        placeholder='例如 {"top_p": 0.9}'
                        value={selectedProfile.extraBodyJson}
                        onChange={(e) =>
                          updateProfile({ extraBodyJson: e.target.value })
                        }
                        className="w-full rounded-xl border border-slate-200 px-3 py-2 font-mono text-xs focus:border-indigo-500 focus:outline-none"
                      />
                      {extraBodyError && (
                        <p className="mt-1 text-xs text-red-600">{extraBodyError}</p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          data-kt-test-conn="1"
                          disabled={testing}
                          onClick={() => void handleTestConnection()}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-sm font-medium text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
                        >
                          {testing && <Loader2 className="h-4 w-4 animate-spin" />}
                          <span>测试连接</span>
                        </button>
                        {settings.profiles.length > 1 && (
                          <button
                            type="button"
                            onClick={deleteSelectedProfile}
                            className="inline-flex items-center gap-1 rounded-xl border border-red-200 px-3 py-2 text-xs font-medium text-red-600 hover:bg-red-50"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>删除</span>
                          </button>
                        )}
                      </div>

                      {testResult && (
                        <div
                          data-kt-test-result={testResult.ok ? 'ok' : 'fail'}
                          className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs ${
                            testResult.ok
                              ? 'bg-emerald-50 text-emerald-700'
                              : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {testResult.ok ? (
                            <>
                              <CheckCircle2 className="h-4 w-4 shrink-0" />
                              <span>
                                连接成功 ({testResult.latencyMs}ms)：
                                {testResult.reply}
                              </span>
                            </>
                          ) : (
                            <>
                              <XCircle className="h-4 w-4 shrink-0" />
                              <span>{testResult.error}</span>
                            </>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </section>
            </>
          )}

          {activeTab === 'web' && (
            <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-base font-semibold">网页双语翻译与交互偏好</h2>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    默认目标语言
                  </label>
                  <select
                    value={settings.targetLanguage}
                    onChange={(e) =>
                      void persist({ ...settings, targetLanguage: e.target.value })
                    }
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
                  >
                    {SUPPORTED_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code}>
                        {l.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    并发请求数 ({settings.concurrency} · 大上下文流式建议 1–2)
                  </label>
                  <input
                    type="range"
                    min={1}
                    max={6}
                    value={settings.concurrency}
                    onChange={(e) =>
                      void persist({
                        ...settings,
                        concurrency: Number.parseInt(e.target.value, 10),
                      })
                    }
                    className="mt-2.5 w-full accent-indigo-600"
                  />
                </div>

                <div>
                  <div className="mb-1 flex items-center justify-between">
                    <label className="text-xs font-medium text-slate-600">
                      单批合批最大字符数
                    </label>
                    <div className="flex gap-1">
                      {[
                        [6000, '6K'],
                        [12000, '12K'],
                        [24000, '24K'],
                        [48000, '48K'],
                      ].map(([chars, label]) => (
                        <button
                          key={chars}
                          type="button"
                          onClick={() =>
                            void persist({
                              ...settings,
                              batchMaxChars: Number(chars),
                            })
                          }
                          className={`rounded-md border px-1.5 py-0.5 text-[10px] font-medium ${
                            settings.batchMaxChars === chars
                              ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                              : 'border-slate-200 text-slate-500 hover:bg-slate-50'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                  <input
                    type="number"
                    min={1000}
                    max={100000}
                    step={1000}
                    value={settings.batchMaxChars}
                    onChange={(e) =>
                      void persist({
                        ...settings,
                        batchMaxChars: Number.parseInt(e.target.value, 10) || 12000,
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                  {activeTextProfile && effectiveBatchLimits && (
                    <p className="mt-1 text-[11px] text-slate-500">
                      当前模型上下文{' '}
                      {formatContextWindowLabel(activeTextProfile.contextWindow)}
                      ，实际生效单批上限约{' '}
                      {effectiveBatchLimits.maxChars.toLocaleString()} 字符
                    </p>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    单批合批最大段落数 (5–500)
                  </label>
                  <input
                    type="number"
                    min={5}
                    max={500}
                    step={5}
                    value={settings.batchMaxItems}
                    onChange={(e) =>
                      void persist({
                        ...settings,
                        batchMaxItems: Number.parseInt(e.target.value, 10) || 80,
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {/* Translation style selector + live preview */}
              <div>
                <label className="mb-2 block text-xs font-medium text-slate-600">
                  双语译文样式（仅在「双语对照」模式下生效，切换「仅显示译文」时自动忽略）
                </label>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
                  {(
                    [
                      ['subtle', '柔和弱化'],
                      ['underline', '虚线下划线'],
                      ['quote', '左侧引用条'],
                      ['highlight', '浅色高亮'],
                    ] as Array<[TranslationStyle, string]>
                  ).map(([styleKey, label]) => (
                    <button
                      key={styleKey}
                      type="button"
                      onClick={() =>
                        void persist({ ...settings, translationStyle: styleKey })
                      }
                      className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                        settings.translationStyle === styleKey
                          ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="mt-3 rounded-xl border border-slate-200 bg-slate-50 p-3 text-sm">
                  <p className="text-slate-800">
                    Large language models can translate web pages and images
                    cleanly when paired with a focused prompt.
                  </p>
                  <p
                    className={`mt-1.5 text-[13px] ${
                      settings.translationStyle === 'subtle'
                        ? 'text-slate-500'
                        : settings.translationStyle === 'underline'
                          ? 'border-b border-dashed border-indigo-400 pb-0.5 text-slate-700'
                          : settings.translationStyle === 'quote'
                            ? 'border-l-[3px] border-indigo-500 pl-2.5 text-slate-700'
                            : 'rounded bg-indigo-500/10 px-2 py-1 text-slate-800'
                    }`}
                  >
                    配合精简准确的提示词，大语言模型可以清晰自然地翻译网页内容和图片文字。
                  </p>
                </div>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50/50 p-3.5">
                <TemplatePicker
                  title="默认翻译模板"
                  value={settings.translationTemplate}
                  onSelect={(id) =>
                    void persist({ ...settings, translationTemplate: id })
                  }
                />
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-slate-600">
                  自定义翻译要求（可选，会附加到 System Prompt）
                </label>
                <textarea
                  rows={2}
                  placeholder="例如：技术文档术语保留英文原词并附中文解释，语气简洁。"
                  value={settings.customSystemPrompt}
                  onChange={(e) =>
                    void persist({ ...settings, customSystemPrompt: e.target.value })
                  }
                  className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                />
              </div>

              <div className="space-y-2.5 border-t border-slate-100 pt-3">
                <label className="flex items-center gap-2.5 text-sm">
                  <input
                    type="checkbox"
                    checked={settings.showFloatingBall}
                    onChange={(e) =>
                      void persist({ ...settings, showFloatingBall: e.target.checked })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  <span>在网页右侧显示可拖拽悬浮球</span>
                </label>
                <label className="flex items-center gap-2.5 text-sm">
                  <input
                    type="checkbox"
                    checked={settings.enableSelectionTranslate}
                    onChange={(e) =>
                      void persist({
                        ...settings,
                        enableSelectionTranslate: e.target.checked,
                      })
                    }
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                  />
                  <span>启用轻量划词翻译（选中英文时弹出「译」角标）</span>
                </label>
              </div>
            </section>
          )}

          {activeTab === 'image' && (
            <section className="space-y-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <h2 className="text-base font-semibold">图片视觉翻译设置</h2>

              <label className="flex items-center gap-2.5 text-sm">
                <input
                  type="checkbox"
                  checked={settings.showImageHoverButton}
                  onChange={(e) =>
                    void persist({
                      ...settings,
                      showImageHoverButton: e.target.checked,
                    })
                  }
                  className="h-4 w-4 rounded border-slate-300 text-indigo-600"
                />
                <span>鼠标悬停在图片上时，右上角显示「译」触发按钮</span>
              </label>

              <div>
                <label className="mb-2 block text-xs font-medium text-slate-600">
                  图片译文默认渲染模式
                </label>
                <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                  {(
                    [
                      [
                        'auto',
                        '自动（优先原位替换，坐标无效时降级为卡片）',
                      ],
                      ['overlay', '优先原位文字替换'],
                      ['card', '始终使用译文对照卡片'],
                    ] as Array<[ImageRenderMode, string]>
                  ).map(([mode, label]) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() =>
                        void persist({ ...settings, imageRenderMode: mode })
                      }
                      className={`rounded-xl border px-3 py-2.5 text-left text-xs font-medium ${
                        settings.imageRenderMode === mode
                          ? 'border-indigo-500 bg-indigo-50 text-indigo-700'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    最小触发宽度 (px)
                  </label>
                  <input
                    type="number"
                    min={40}
                    max={600}
                    value={settings.imageMinWidth}
                    onChange={(e) =>
                      void persist({
                        ...settings,
                        imageMinWidth: Number.parseInt(e.target.value, 10) || 120,
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    最小触发高度 (px)
                  </label>
                  <input
                    type="number"
                    min={40}
                    max={600}
                    value={settings.imageMinHeight}
                    onChange={(e) =>
                      void persist({
                        ...settings,
                        imageMinHeight: Number.parseInt(e.target.value, 10) || 80,
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-600">
                    上传压缩最大长边 (px)
                  </label>
                  <select
                    value={settings.imageMaxDimension}
                    onChange={(e) =>
                      void persist({
                        ...settings,
                        imageMaxDimension: Number.parseInt(e.target.value, 10),
                      })
                    }
                    className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-sm"
                  >
                    <option value={1024}>1024 px（省 Token / 极速）</option>
                    <option value={1536}>1536 px（推荐均衡）</option>
                    <option value={2048}>2048 px（高清小字截图）</option>
                  </select>
                </div>
              </div>
            </section>
          )}

          {activeTab === 'rules' && (
            <>
              <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="flex items-center gap-2 text-base font-semibold">
                  <Globe className="h-4 w-4 text-indigo-600" />
                  <span>站点自动翻译与停用名单</span>
                </h2>

                <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
                  <DomainListEditor
                    title="自动翻译域名"
                    placeholder="例如 docs.github.com 或 *.arxiv.org"
                    domains={settings.autoTranslateDomains}
                    inputValue={newAutoDomain}
                    onInputChange={setNewAutoDomain}
                    onAdd={() => {
                      if (!newAutoDomain.trim()) return;
                      void persist({
                        ...settings,
                        autoTranslateDomains: [
                          ...settings.autoTranslateDomains,
                          newAutoDomain.trim(),
                        ],
                      });
                      setNewAutoDomain('');
                    }}
                    onRemove={(domain) =>
                      void persist({
                        ...settings,
                        autoTranslateDomains: settings.autoTranslateDomains.filter(
                          (d) => d !== domain,
                        ),
                      })
                    }
                  />
                  <DomainListEditor
                    title="停用域名（不显示悬浮球与翻译）"
                    placeholder="例如 localhost 或 mail.google.com"
                    domains={settings.disabledDomains}
                    inputValue={newDisabledDomain}
                    onInputChange={setNewDisabledDomain}
                    onAdd={() => {
                      if (!newDisabledDomain.trim()) return;
                      void persist({
                        ...settings,
                        disabledDomains: [
                          ...settings.disabledDomains,
                          newDisabledDomain.trim(),
                        ],
                      });
                      setNewDisabledDomain('');
                    }}
                    onRemove={(domain) =>
                      void persist({
                        ...settings,
                        disabledDomains: settings.disabledDomains.filter(
                          (d) => d !== domain,
                        ),
                      })
                    }
                  />
                </div>
              </section>

              <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
                <h2 className="mb-3 text-base font-semibold">本地翻译缓存与快捷键</h2>
                <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl bg-slate-50 p-4 text-sm">
                  <div>
                    <div className="font-medium text-slate-800">
                      已缓存 {cacheStats?.textCount ?? 0} 条文本 ·{' '}
                      {cacheStats?.imageCount ?? 0} 张图片
                    </div>
                    <div className="text-xs text-slate-500">
                      占用约 {((cacheStats?.totalBytes ?? 0) / 1024).toFixed(1)} KB
                      （相同文本/图片二次访问零 Token 消耗）
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleClearCache()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-white px-3.5 py-2 text-xs font-medium text-red-600 hover:bg-red-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>清空翻译缓存</span>
                  </button>
                </div>
                <p className="mt-3 text-xs text-slate-500">
                  默认快捷键为 <code className="rounded bg-slate-100 px-1.5 py-0.5">Alt+T</code>
                  （切换当前网页翻译）。如需修改，请在 Chrome 地址栏打开{' '}
                  <code className="rounded bg-slate-100 px-1.5 py-0.5">
                    chrome://extensions/shortcuts
                  </code>
                  。
                </p>
              </section>
            </>
          )}
        </main>
      </div>
    </div>
  );
};

const DomainListEditor: React.FC<{
  title: string;
  placeholder: string;
  domains: string[];
  inputValue: string;
  onInputChange: (v: string) => void;
  onAdd: () => void;
  onRemove: (d: string) => void;
}> = ({
  title,
  placeholder,
  domains,
  inputValue,
  onInputChange,
  onAdd,
  onRemove,
}) => (
  <div className="space-y-2">
    <div className="text-xs font-medium text-slate-700">{title}</div>
    <div className="flex gap-1.5">
      <input
        type="text"
        value={inputValue}
        placeholder={placeholder}
        onChange={(e) => onInputChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onAdd();
        }}
        className="min-w-0 flex-1 rounded-xl border border-slate-200 px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none"
      />
      <button
        type="button"
        onClick={onAdd}
        className="rounded-xl bg-slate-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-slate-800"
      >
        添加
      </button>
    </div>
    <div className="flex flex-wrap gap-1.5">
      {domains.length === 0 ? (
        <span className="text-xs text-slate-400">暂无条目</span>
      ) : (
        domains.map((d) => (
          <span
            key={d}
            className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2.5 py-1 text-xs text-slate-700"
          >
            <span>{d}</span>
            <button
              type="button"
              onClick={() => onRemove(d)}
              className="text-slate-400 hover:text-red-600"
            >
              ×
            </button>
          </span>
        ))
      )}
    </div>
  </div>
);
