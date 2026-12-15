import React, { useRef, useState } from 'react';
import {
  Ban,
  BookOpen,
  Image as ImageIcon,
  Languages,
  Loader2,
  Settings as SettingsIcon,
  Sparkles,
} from 'lucide-react';
import { TemplatePicker } from '../../../src/components/TemplatePicker';
import {
  getTranslationTemplate,
  type TranslationTemplateId,
} from '../../../src/lib/llm/templates';
import type { DisplayMode } from '../../../src/lib/storage';
import type { TranslationProgress } from '../dom/scheduler';

interface FloatingBallProps {
  progress: TranslationProgress;
  visible: boolean;
  templateId: TranslationTemplateId;
  effectiveTemplateId: Exclude<TranslationTemplateId, 'auto'>;
  onTogglePage: () => void;
  onChangeMode: (mode: DisplayMode) => void;
  onChangeTemplate: (id: TranslationTemplateId) => void;
  onTranslateImages: () => void;
  onOpenOptions: () => void;
  onDisableSite: () => void;
}

export const FloatingBall: React.FC<FloatingBallProps> = ({
  progress,
  visible,
  templateId,
  effectiveTemplateId,
  onTogglePage,
  onChangeMode,
  onChangeTemplate,
  onTranslateImages,
  onOpenOptions,
  onDisableSite,
}) => {
  const [topPct, setTopPct] = useState(58);
  const [expanded, setExpanded] = useState(false);
  const [showTemplates, setShowTemplates] = useState(false);
  const dragMovedRef = useRef(false);

  if (!visible) return null;

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    const startY = e.clientY;
    const startPct = topPct;
    dragMovedRef.current = false;

    const onMove = (ev: PointerEvent) => {
      const dy = ev.clientY - startY;
      if (Math.abs(dy) > 4) {
        dragMovedRef.current = true;
      }
      const vh = window.innerHeight || 800;
      const nextPct = Math.min(88, Math.max(12, startPct + (dy / vh) * 100));
      setTopPct(nextPct);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const isLoading = progress.active && progress.loading > 0;
  const currentTpl = getTranslationTemplate(templateId);
  const matchedTpl =
    templateId === 'auto' ? getTranslationTemplate(effectiveTemplateId) : null;

  return (
    <div
      style={{ top: `${topPct}%` }}
      className="pointer-events-auto fixed right-0 z-[2147483642] -translate-y-1/2 font-sans"
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => {
        if (!showTemplates) setExpanded(false);
      }}
    >
      <div className="flex items-center">
        {showTemplates && (
          <div className="mr-2 w-64 rounded-xl border border-slate-200 bg-white/95 p-2.5 text-xs text-slate-700 shadow-2xl backdrop-blur">
            <TemplatePicker
              compact
              title="翻译模板"
              value={templateId}
              resolvedAutoId={effectiveTemplateId}
              onSelect={(id) => {
                onChangeTemplate(id);
                setShowTemplates(false);
                setExpanded(false);
              }}
              onClose={() => {
                setShowTemplates(false);
                setExpanded(false);
              }}
            />
          </div>
        )}
        {expanded && !showTemplates && (
          <div className="mr-2 flex flex-col gap-1 rounded-xl border border-slate-200 bg-white/95 p-1.5 text-xs text-slate-700 shadow-xl backdrop-blur">
            <button
              type="button"
              onClick={onTogglePage}
              className="flex items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-indigo-50 hover:text-indigo-700"
            >
              <Languages className="h-3.5 w-3.5 text-indigo-600" />
              <span>{progress.active ? '恢复原文' : '翻译当前网页'}</span>
            </button>
            <button
              type="button"
              onClick={() =>
                onChangeMode(
                  progress.displayMode === 'bilingual'
                    ? 'translated-only'
                    : 'bilingual',
                )
              }
              className="flex items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-slate-100"
            >
              <BookOpen className="h-3.5 w-3.5 text-slate-500" />
              <span>
                {progress.displayMode === 'bilingual'
                  ? '切换仅译文'
                  : '切换双语对照'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowTemplates(true)}
              className="flex items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-indigo-50 hover:text-indigo-700"
            >
              <Sparkles className="h-3.5 w-3.5 text-indigo-500" />
              <span>
                模板：
                {matchedTpl
                  ? `智能(${matchedTpl.name})`
                  : currentTpl.name}
              </span>
            </button>
            <button
              type="button"
              onClick={onTranslateImages}
              className="flex items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-slate-100"
            >
              <ImageIcon className="h-3.5 w-3.5 text-slate-500" />
              <span>翻译可见图片</span>
            </button>
            <div className="my-0.5 h-px bg-slate-100" />
            <button
              type="button"
              onClick={onOpenOptions}
              className="flex items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left hover:bg-slate-100"
            >
              <SettingsIcon className="h-3.5 w-3.5 text-slate-500" />
              <span>模型与设置</span>
            </button>
            <button
              type="button"
              onClick={onDisableSite}
              className="flex items-center gap-2 whitespace-nowrap rounded-lg px-2.5 py-1.5 text-left text-red-600 hover:bg-red-50"
            >
              <Ban className="h-3.5 w-3.5" />
              <span>在此站点停用</span>
            </button>
          </div>
        )}

        <button
          type="button"
          data-kt-floating-ball="1"
          onPointerDown={handlePointerDown}
          onClick={() => {
            if (dragMovedRef.current) return;
            onTogglePage();
          }}
          title={
            progress.active
              ? `已译 ${progress.translated}/${progress.total} 段（点击恢复原文）`
              : '点击翻译当前网页 (Alt+T)'
          }
          className={`flex h-10 w-10 items-center justify-center rounded-l-full border border-r-0 shadow-lg transition ${
            progress.active
              ? 'border-indigo-500 bg-indigo-600 text-white hover:bg-indigo-700'
              : 'border-slate-200 bg-white/95 text-indigo-600 hover:bg-indigo-50'
          }`}
        >
          {isLoading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Languages className="h-4 w-4" />
          )}
        </button>
      </div>
    </div>
  );
};
