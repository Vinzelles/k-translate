import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Ban,
  ChevronRight,
  Globe,
  Image as ImageIcon,
  Languages,
  Settings as SettingsIcon,
  Sparkles,
} from 'lucide-react';
import { TemplatePicker } from '../../src/components/TemplatePicker';
import { getTranslationTemplate } from '../../src/lib/llm/templates';
import type { TabCommand, TabTranslationState } from '../../src/lib/messaging';
import {
  SUPPORTED_LANGUAGES,
  getActiveImageProfile,
  getActiveTextProfile,
  getSettings,
  isDomainInList,
  isProfileConfigured,
  mergeSettings,
  saveSettings,
  type DisplayMode,
  type Settings,
} from '../../src/lib/storage';

export const App: React.FC = () => {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [tabId, setTabId] = useState<number | null>(null);
  const [tabState, setTabState] = useState<TabTranslationState | null>(null);
  const [tabUnavailable, setTabUnavailable] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [showTemplatePicker, setShowTemplatePicker] = useState(false);

  const loadState = async () => {
    const s = await getSettings();
    setSettings(s);

    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (!tab?.id) {
      setTabUnavailable(true);
      return;
    }
    setTabId(tab.id);

    try {
      const state = (await chrome.tabs.sendMessage(tab.id, {
        type: 'GET_TAB_STATE',
      } satisfies TabCommand)) as TabTranslationState;
      setTabState(state);
      setTabUnavailable(false);
    } catch {
      const host = tab.url ? safeHostname(tab.url) : '';
      setTabState({
        active: false,
        total: 0,
        translated: 0,
        loading: 0,
        failed: 0,
        displayMode: s.displayMode,
        visibleImageCount: 0,
        hostname: host,
      });
      setTabUnavailable(true);
    }
  };

  const saveQueueRef = useRef<Promise<void>>(Promise.resolve());

  useEffect(() => {
    void loadState();
  }, []);

  if (!settings) {
    return (
      <div className="flex h-64 w-[360px] items-center justify-center bg-slate-50 text-xs text-slate-500">
        加载中…
      </div>
    );
  }

  const textProfile = getActiveTextProfile(settings);
  const imageProfile = getActiveImageProfile(settings);
  const textReady = isProfileConfigured(textProfile);
  const hostname = tabState?.hostname || '';
  const isAutoDomain = hostname
    ? isDomainInList(hostname, settings.autoTranslateDomains)
    : false;
  const isDisabledDomain = hostname
    ? isDomainInList(hostname, settings.disabledDomains)
    : false;

  const updateAndSave = (next: Settings) => {
    const normalized = mergeSettings(next);
    setSettings(normalized);
    saveQueueRef.current = saveQueueRef.current
      .then(() => saveSettings(normalized))
      .then(() => undefined)
      .catch(() => undefined);
  };

  const handleTogglePage = async () => {
    if (!tabId) return;
    try {
      const res = (await chrome.tabs.sendMessage(tabId, {
        type: 'TOGGLE_PAGE_TRANSLATION',
      } satisfies TabCommand)) as { active?: boolean };
      setTabState((prev) =>
        prev ? { ...prev, active: Boolean(res?.active) } : prev,
      );
      setTimeout(() => void loadState(), 350);
    } catch {
      setStatusMessage('当前页面不支持注入翻译（如浏览器内置页）');
    }
  };

  const handleDisplayMode = async (mode: DisplayMode) => {
    await updateAndSave({ ...settings, displayMode: mode });
    if (tabId) {
      try {
        await chrome.tabs.sendMessage(tabId, {
          type: 'SET_DISPLAY_MODE',
          mode,
        } satisfies TabCommand);
        setTabState((prev) => (prev ? { ...prev, displayMode: mode } : prev));
      } catch {
        // ignore
      }
    }
  };

  const handleTranslateImages = async () => {
    if (!tabId) return;
    try {
      const res = (await chrome.tabs.sendMessage(tabId, {
        type: 'TRIGGER_VISIBLE_IMAGES',
      } satisfies TabCommand)) as { count?: number };
      setStatusMessage(
        res?.count
          ? `已触发 ${res.count} 张可见图片翻译`
          : '当前视口未检测到符合尺寸的图片',
      );
    } catch {
      setStatusMessage('当前页面无法触发图片翻译');
    }
  };

  const toggleDomainRule = async (field: 'autoTranslateDomains' | 'disabledDomains') => {
    if (!hostname) return;
    const list = settings[field];
    const exists = list.includes(hostname);
    const nextList = exists
      ? list.filter((d) => d !== hostname)
      : [...list, hostname];
    await updateAndSave({ ...settings, [field]: nextList });
  };

  const pct =
    tabState && tabState.total > 0
      ? Math.round((tabState.translated / tabState.total) * 100)
      : 0;

  const currentTemplate = getTranslationTemplate(settings.translationTemplate);
  const effectiveTemplate =
    settings.translationTemplate === 'auto' && tabState?.effectiveTemplateId
      ? getTranslationTemplate(tabState.effectiveTemplateId)
      : null;

  return (
    <div
      className={`relative w-[360px] bg-slate-50 p-3.5 text-slate-800 ${
        showTemplatePicker ? 'min-h-[410px]' : ''
      }`}
    >
      {/* Header */}
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-sm">
            <Languages className="h-4 w-4" />
          </div>
          <div>
            <div className="text-sm font-bold leading-tight text-slate-900">
              K-Translate
            </div>
            <div className="text-[11px] text-slate-500">
              自定义 LLM 网页与图片翻译
            </div>
          </div>
        </div>
        <button
          type="button"
          data-kt-open-options="1"
          onClick={() => void chrome.runtime.openOptionsPage()}
          className="flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-sm hover:bg-slate-100"
        >
          <SettingsIcon className="h-3.5 w-3.5" />
          <span>设置</span>
        </button>
      </div>

      {/* Config warning */}
      {!textReady && (
        <button
          type="button"
          onClick={() => void chrome.runtime.openOptionsPage()}
          className="mb-3 flex w-full items-center gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-left text-xs text-amber-800 hover:bg-amber-100"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600" />
          <span>尚未完善 LLM API Key 或模型配置，点击前往设置</span>
        </button>
      )}

      {/* Primary toggle card */}
      <div className="mb-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <button
          type="button"
          data-kt-popup-toggle="1"
          disabled={tabUnavailable || isDisabledDomain}
          onClick={() => void handleTogglePage()}
          className={`flex w-full items-center justify-center gap-2 rounded-xl py-2.5 text-sm font-semibold transition ${
            tabUnavailable || isDisabledDomain
              ? 'cursor-not-allowed bg-slate-100 text-slate-400'
              : tabState?.active
                ? 'bg-slate-900 text-white hover:bg-slate-800'
                : 'bg-indigo-600 text-white shadow-sm hover:bg-indigo-700'
          }`}
        >
          <Sparkles className="h-4 w-4" />
          <span>
            {isDisabledDomain
              ? '当前站点已停用'
              : tabState?.active
                ? '恢复原文'
                : '翻译当前网页'}
          </span>
          <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-normal">
            Alt+T
          </span>
        </button>

        {tabState?.active && tabState.total > 0 && (
          <div className="mt-2.5">
            <div className="mb-1 flex justify-between text-[11px] text-slate-500">
              <span>
                已译 {tabState.translated} / {tabState.total} 段
                {tabState.failed > 0 ? ` · ${tabState.failed} 段失败` : ''}
              </span>
              <span>{pct}%</span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                style={{ width: `${pct}%` }}
                className="h-full rounded-full bg-indigo-600 transition-all"
              />
            </div>
          </div>
        )}

        {/* Display mode */}
        <div className="mt-3 grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 text-xs">
          {(
            [
              ['bilingual', '双语对照'],
              ['translated-only', '仅显示译文'],
              ['original', '仅原文'],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              data-kt-mode-btn={mode}
              onClick={() => void handleDisplayMode(mode)}
              className={`rounded-lg py-1.5 font-medium transition ${
                settings.displayMode === mode
                  ? 'bg-white text-indigo-700 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Model & Language selectors */}
      <div className="mb-3 space-y-2 rounded-2xl border border-slate-200 bg-white p-3 text-xs shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 text-slate-500">目标语言</span>
          <select
            value={settings.targetLanguage}
            onChange={(e) =>
              void updateAndSave({ ...settings, targetLanguage: e.target.value })
            }
            className="w-48 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
          >
            {SUPPORTED_LANGUAGES.map((lang) => (
              <option key={lang.code} value={lang.code}>
                {lang.label}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 text-slate-500">文本模型</span>
          <select
            value={textProfile.id}
            onChange={(e) =>
              void updateAndSave({ ...settings, textProfileId: e.target.value })
            }
            className="w-48 truncate rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
          >
            {settings.profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 text-slate-500">图片模型</span>
          <select
            value={imageProfile.id}
            onChange={(e) =>
              void updateAndSave({ ...settings, imageProfileId: e.target.value })
            }
            className="w-48 truncate rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-800 focus:border-indigo-500 focus:outline-none"
          >
            {settings.profiles.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center justify-between gap-2">
          <span className="shrink-0 text-slate-500">翻译模板</span>
          <button
            type="button"
            data-kt-popup-template-btn="1"
            onClick={() => setShowTemplatePicker(true)}
            className="flex w-48 items-center justify-between gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-left text-xs text-slate-800 hover:border-indigo-300 hover:bg-indigo-50/40 focus:border-indigo-500 focus:outline-none"
          >
            <span className="truncate">
              {effectiveTemplate
                ? `智能适配 · ${effectiveTemplate.name}`
                : currentTemplate.name}
            </span>
            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          </button>
        </div>
      </div>

      {/* Image translation & domain actions */}
      <div className="space-y-2">
        <button
          type="button"
          disabled={tabUnavailable || isDisabledDomain}
          onClick={() => void handleTranslateImages()}
          className="flex w-full items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-700 shadow-sm hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <span className="flex items-center gap-2">
            <ImageIcon className="h-4 w-4 text-indigo-600" />
            <span>翻译当前可见图片</span>
          </span>
          <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
            {tabState?.visibleImageCount ?? 0} 张
          </span>
        </button>

        {hostname && (
          <div className="grid grid-cols-2 gap-2 text-[11px]">
            <button
              type="button"
              onClick={() => void toggleDomainRule('autoTranslateDomains')}
              className={`flex items-center justify-center gap-1 rounded-xl border px-2 py-1.5 font-medium ${
                isAutoDomain
                  ? 'border-indigo-300 bg-indigo-50 text-indigo-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Globe className="h-3.5 w-3.5" />
              <span>{isAutoDomain ? '已设自动翻译' : '自动翻译此站'}</span>
            </button>
            <button
              type="button"
              onClick={() => void toggleDomainRule('disabledDomains')}
              className={`flex items-center justify-center gap-1 rounded-xl border px-2 py-1.5 font-medium ${
                isDisabledDomain
                  ? 'border-red-300 bg-red-50 text-red-700'
                  : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
              }`}
            >
              <Ban className="h-3.5 w-3.5" />
              <span>{isDisabledDomain ? '已在此站停用' : '在此站停用'}</span>
            </button>
          </div>
        )}
      </div>

      {statusMessage && (
        <div className="mt-2.5 rounded-lg bg-slate-800 px-2.5 py-1.5 text-center text-[11px] text-white">
          {statusMessage}
        </div>
      )}

      {showTemplatePicker && (
        <div className="absolute inset-0 z-20 flex flex-col overflow-hidden bg-white p-3.5">
          <TemplatePicker
            title="选择翻译模板"
            value={settings.translationTemplate}
            resolvedAutoId={tabState?.effectiveTemplateId}
            onSelect={(id) => {
              updateAndSave({ ...settings, translationTemplate: id });
              setShowTemplatePicker(false);
            }}
            onClose={() => setShowTemplatePicker(false)}
          />
        </div>
      )}
    </div>
  );
};

function safeHostname(url: string): string {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}
