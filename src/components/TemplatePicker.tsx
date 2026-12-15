import React, { useMemo, useState } from 'react';
import { Check, Search, Sparkles, X } from 'lucide-react';
import {
  filterTranslationTemplates,
  getTranslationTemplate,
  type TranslationTemplateId,
} from '../lib/llm/templates';

interface TemplatePickerProps {
  value: TranslationTemplateId;
  resolvedAutoId?: Exclude<TranslationTemplateId, 'auto'>;
  onSelect: (id: TranslationTemplateId) => void;
  onClose?: () => void;
  title?: string;
  compact?: boolean;
}

export const TemplatePicker: React.FC<TemplatePickerProps> = ({
  value,
  resolvedAutoId,
  onSelect,
  onClose,
  title = '翻译模板',
  compact = false,
}) => {
  const [query, setQuery] = useState('');

  const filtered = useMemo(
    () => filterTranslationTemplates(query),
    [query],
  );

  const resolvedTemplate = useMemo(
    () => (resolvedAutoId ? getTranslationTemplate(resolvedAutoId) : null),
    [resolvedAutoId],
  );

  return (
    <div className="flex flex-col">
      {(title || onClose) && (
        <div
          className={`flex items-center justify-between ${compact ? 'mb-2' : 'mb-2.5'}`}
        >
          <div className="flex items-center gap-1.5">
            <span
              className={`font-semibold text-slate-900 ${compact ? 'text-xs' : 'text-sm'}`}
            >
              {title}
            </span>
            {value === 'auto' && resolvedTemplate && (
              <span className="inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-medium text-indigo-700">
                <Sparkles className="h-2.5 w-2.5" />
                当前匹配：{resolvedTemplate.name}
              </span>
            )}
          </div>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              aria-label="关闭模板选择器"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      <div className="relative mb-2">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜索翻译模板…"
          className={`w-full rounded-xl border border-slate-200 bg-slate-50 pl-8 pr-7 text-slate-800 placeholder-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none ${
            compact ? 'py-1.5 text-xs' : 'py-2 text-xs'
          }`}
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-600"
            aria-label="清空搜索"
          >
            <X className="h-3 w-3" />
          </button>
        )}
      </div>

      <div
        className={`space-y-1 overflow-y-auto pr-0.5 ${
          compact ? 'max-h-60' : 'max-h-72'
        }`}
      >
        {filtered.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 py-5 text-center text-xs text-slate-400">
            未找到匹配的翻译模板
          </div>
        ) : (
          filtered.map((tpl) => {
            const selected = tpl.id === value;
            return (
              <button
                key={tpl.id}
                type="button"
                data-kt-template-id={tpl.id}
                onClick={() => onSelect(tpl.id)}
                className={`flex w-full items-start justify-between gap-2 rounded-xl border text-left transition ${
                  compact ? 'px-2.5 py-1.5' : 'px-3 py-2'
                } ${
                  selected
                    ? 'border-indigo-500 bg-indigo-50/80 text-indigo-950'
                    : 'border-transparent bg-white hover:border-slate-200 hover:bg-slate-50'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`font-medium ${
                        compact ? 'text-xs' : 'text-[13px]'
                      } ${selected ? 'text-indigo-700' : 'text-slate-900'}`}
                    >
                      {tpl.name}
                    </span>
                    <span className="truncate text-[10px] text-slate-400">
                      {tpl.enName}
                    </span>
                  </div>
                  {!compact && (
                    <div className="mt-0.5 text-[11px] leading-snug text-slate-500">
                      {tpl.description}
                    </div>
                  )}
                </div>
                {selected && (
                  <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-indigo-600" />
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
};
