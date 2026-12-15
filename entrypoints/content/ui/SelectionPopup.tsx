import React, { useEffect, useState } from 'react';
import { Check, Copy, Languages, Loader2, X } from 'lucide-react';
import type { RuntimeRequest } from '../../../src/lib/messaging';

interface SelectionPopupProps {
  enabled: boolean;
  externalTrigger?: { text: string; seq: number } | null;
}

interface SelectionState {
  text: string;
  x: number;
  y: number;
  mode: 'badge' | 'result';
  loading: boolean;
  translated?: string;
  error?: string;
}

function resolveTargetElement(target: EventTarget | null): HTMLElement | null {
  if (target instanceof HTMLElement) return target;
  if (target instanceof Node) return target.parentElement;
  return null;
}

export const SelectionPopup: React.FC<SelectionPopupProps> = ({
  enabled,
  externalTrigger,
}) => {
  const [state, setState] = useState<SelectionState | null>(null);
  const [copied, setCopied] = useState(false);

  const runTranslate = async (text: string, x: number, y: number) => {
    setState({ text, x, y, mode: 'result', loading: true });
    try {
      const res = (await chrome.runtime.sendMessage({
        type: 'TRANSLATE_SELECTION',
        text,
        pageContext: {
          hostname: window.location.hostname,
          pathname: window.location.pathname,
          title: document.title,
        },
      } satisfies RuntimeRequest)) as {
        ok: boolean;
        translated?: string;
        error?: string;
      };
      if (!res.ok) {
        throw new Error(res.error || '划词翻译失败');
      }
      setState({
        text,
        x,
        y,
        mode: 'result',
        loading: false,
        translated: res.translated,
      });
    } catch (err) {
      setState({
        text,
        x,
        y,
        mode: 'result',
        loading: false,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  };

  useEffect(() => {
    if (!externalTrigger?.text) return;
    const x = Math.round((window.innerWidth || 1000) / 2 - 150);
    const y = Math.round((window.innerHeight || 700) / 3);
    void runTranslate(externalTrigger.text, x, y);
  }, [externalTrigger]);

  useEffect(() => {
    if (!enabled) {
      setState(null);
      return;
    }

    const handleMouseUp = (e: MouseEvent) => {
      // Ignore clicks inside our own shadow root host
      const target = resolveTargetElement(e.target);
      if (target?.closest('k-translate-ui')) return;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      setTimeout(() => {
        const sel = window.getSelection();
        const text = sel?.toString().trim() ?? '';
        if (text.length < 2 || text.length > 2000 || !sel || sel.rangeCount === 0) {
          setState((prev) => (prev?.mode === 'result' ? prev : null));
          return;
        }
        const rect = sel.getRangeAt(0).getBoundingClientRect();
        const vw = window.innerWidth || 1200;
        const vh = window.innerHeight || 900;
        const x = Math.min(vw - 320, Math.max(12, rect.left || e.clientX));
        const y = Math.min(vh - 180, Math.max(12, (rect.bottom || e.clientY) + 8));

        setState({
          text,
          x,
          y,
          mode: 'badge',
          loading: false,
        });
      }, 20);
    };

    const handleMouseDown = (e: MouseEvent) => {
      const target = resolveTargetElement(e.target);
      if (target?.closest('k-translate-ui')) return;
      setState(null);
    };

    document.addEventListener('mouseup', handleMouseUp);
    document.addEventListener('mousedown', handleMouseDown);
    return () => {
      document.removeEventListener('mouseup', handleMouseUp);
      document.removeEventListener('mousedown', handleMouseDown);
    };
  }, [enabled]);

  if (!state) return null;

  if (state.mode === 'badge') {
    return (
      <button
        type="button"
        data-kt-selection-btn="1"
        style={{ top: `${state.y}px`, left: `${state.x}px` }}
        onClick={(e) => {
          e.stopPropagation();
          void runTranslate(state.text, state.x, state.y);
        }}
        className="pointer-events-auto fixed z-[2147483643] flex items-center gap-1 rounded-full border border-indigo-200 bg-white px-2.5 py-1 text-xs font-medium text-indigo-700 shadow-lg hover:bg-indigo-50"
      >
        <Languages className="h-3.5 w-3.5" />
        <span>译</span>
      </button>
    );
  }

  return (
    <div
      data-kt-selection-popover="1"
      style={{ top: `${state.y}px`, left: `${state.x}px` }}
      className="pointer-events-auto fixed z-[2147483643] w-80 rounded-xl border border-slate-200 bg-white/95 p-3 font-sans text-xs text-slate-800 shadow-2xl backdrop-blur"
    >
      <div className="mb-2 flex items-center justify-between border-b border-slate-100 pb-1.5">
        <span className="flex items-center gap-1 font-semibold text-indigo-700">
          <Languages className="h-3.5 w-3.5" />
          划词翻译
        </span>
        <div className="flex items-center gap-1">
          {state.translated && (
            <button
              type="button"
              onClick={async () => {
                await navigator.clipboard.writeText(state.translated ?? '');
                setCopied(true);
                setTimeout(() => setCopied(false), 1400);
              }}
              className="rounded p-1 text-slate-500 hover:bg-slate-100"
              title="复制译文"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-emerald-600" />
              ) : (
                <Copy className="h-3.5 w-3.5" />
              )}
            </button>
          )}
          <button
            type="button"
            onClick={() => setState(null)}
            className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {state.loading && (
        <div className="flex items-center gap-2 py-2 text-slate-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-600" />
          <span>翻译中…</span>
        </div>
      )}

      {state.error && (
        <div className="rounded-lg bg-red-50 p-2 text-red-700">{state.error}</div>
      )}

      {state.translated && (
        <div className="max-h-48 overflow-y-auto whitespace-pre-wrap leading-relaxed text-slate-900">
          {state.translated}
        </div>
      )}
    </div>
  );
};
