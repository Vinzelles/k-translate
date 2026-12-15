import React, { useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  Eye,
  Languages,
  Layers,
  Loader2,
  Maximize2,
  RefreshCw,
  X,
} from 'lucide-react';
import { exportTranslatedImagePng, fitFontSize } from './color-sampler';
import type {
  ImageTranslationManager,
  ImageViewMode,
  TrackedImageState,
} from './manager';

interface ImageOverlayRootProps {
  manager: ImageTranslationManager;
}

interface ImageGeometry {
  top: number;
  left: number;
  width: number;
  height: number;
  visible: boolean;
}

function measureRect(el: HTMLImageElement): ImageGeometry {
  const r = el.getBoundingClientRect();
  const vw = window.innerWidth || 1200;
  const vh = window.innerHeight || 900;
  const visible =
    el.isConnected &&
    r.width >= 20 &&
    r.height >= 20 &&
    r.bottom > 0 &&
    r.top < vh &&
    r.right > 0 &&
    r.left < vw;
  return {
    top: r.top,
    left: r.left,
    width: r.width,
    height: r.height,
    visible,
  };
}

export const ImageOverlayRoot: React.FC<ImageOverlayRootProps> = ({ manager }) => {
  const [items, setItems] = useState<TrackedImageState[]>([]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [geometries, setGeometries] = useState<Record<string, ImageGeometry>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lightboxId, setLightboxId] = useState<string | null>(null);

  useEffect(() => {
    return manager.subscribe((nextItems, nextHoveredId) => {
      setItems([...nextItems]);
      setHoveredId(nextHoveredId);
    });
  }, [manager]);

  useEffect(() => {
    const syncGeometries = () => {
      const next: Record<string, ImageGeometry> = {};
      for (const item of items) {
        if (item.id === hoveredId || item.status !== 'idle') {
          next[item.id] = measureRect(item.element);
        }
      }
      setGeometries(next);
    };

    syncGeometries();
    let raf = 0;
    const scheduleSync = () => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        syncGeometries();
      });
    };

    window.addEventListener('scroll', scheduleSync, { passive: true, capture: true });
    window.addEventListener('resize', scheduleSync, { passive: true });
    const ro = new ResizeObserver(scheduleSync);
    for (const item of items) {
      ro.observe(item.element);
    }

    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.removeEventListener('scroll', scheduleSync, true);
      window.removeEventListener('resize', scheduleSync);
      ro.disconnect();
    };
  }, [items, hoveredId]);

  const handleCopyAll = async (item: TrackedImageState) => {
    if (!item.result) return;
    const text = item.result.blocks
      .map((b) => (b.original ? `${b.original}\n${b.translated}` : b.translated))
      .join('\n\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(item.id);
      setTimeout(() => setCopiedId((prev) => (prev === item.id ? null : prev)), 1500);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownload = async (item: TrackedImageState) => {
    if (!item.result || !item.processedDataUrl) return;
    try {
      const pngUrl = await exportTranslatedImagePng(
        item.processedDataUrl,
        item.result.blocks,
        item.sampledStyles ?? [],
      );
      const a = document.createElement('a');
      a.href = pngUrl;
      a.download = 'k-translate-image.png';
      a.click();
    } catch {
      // ignore export error
    }
  };

  const lightboxItem = lightboxId ? items.find((i) => i.id === lightboxId) : null;

  return (
    <div className="pointer-events-none fixed inset-0 z-[2147483640] font-sans">
      {items.map((item) => {
        const geom = geometries[item.id];
        if (!geom || !geom.visible) return null;
        const showHoverIdle = item.status === 'idle' && hoveredId === item.id;
        if (!showHoverIdle && item.status === 'idle') return null;

        const hasOverlayBoxes = Boolean(
          item.result?.blocks.some((b) => b.bboxValid),
        );

        return (
          <React.Fragment key={item.id}>
            {/* Positioned image frame */}
            <div
              data-kt-img-id={item.id}
              data-kt-img-status={item.status}
              data-kt-img-view={item.viewMode}
              style={{
                position: 'fixed',
                top: `${geom.top}px`,
                left: `${geom.left}px`,
                width: `${geom.width}px`,
                height: `${geom.height}px`,
              }}
              className="pointer-events-none overflow-hidden"
            >
              {/* Idle hover button */}
              {showHoverIdle && (
                <button
                  type="button"
                  data-kt-img-translate-btn={item.id}
                  onClick={(e) => {
                    e.stopPropagation();
                    void manager.translateImageById(item.id);
                  }}
                  title="翻译此图片中的文字"
                  className="pointer-events-auto absolute right-2 top-2 flex items-center gap-1 rounded-full bg-indigo-600/95 px-2.5 py-1 text-xs font-medium text-white shadow-lg backdrop-blur transition hover:bg-indigo-700"
                >
                  <Languages className="h-3.5 w-3.5" />
                  <span>译</span>
                </button>
              )}

              {/* Loading pill */}
              {item.status === 'loading' && (
                <div className="pointer-events-auto absolute right-2 top-2 flex items-center gap-1.5 rounded-full bg-slate-900/85 px-3 py-1 text-xs text-white shadow-lg backdrop-blur">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-indigo-300" />
                  <span>识图翻译中…</span>
                </div>
              )}

              {/* Error toast */}
              {item.status === 'error' && (
                <div className="pointer-events-auto absolute right-2 top-2 flex max-w-[260px] items-center gap-1.5 rounded-lg bg-red-600/95 px-2.5 py-1.5 text-xs text-white shadow-lg">
                  <span className="truncate" title={item.error}>
                    {item.error}
                  </span>
                  <button
                    type="button"
                    onClick={() => void manager.translateImageById(item.id, true)}
                    className="shrink-0 rounded bg-white/20 px-1.5 py-0.5 text-[11px] hover:bg-white/30"
                  >
                    重试
                  </button>
                  <button
                    type="button"
                    onClick={() => manager.dismissError(item.id)}
                    className="shrink-0 opacity-80 hover:opacity-100"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* In-place overlay text replacement */}
              {item.status === 'done' &&
                item.viewMode === 'overlay' &&
                item.result &&
                item.result.blocks.map((block, idx) => {
                  if (!block.bboxValid) return null;
                  const [ymin, xmin, ymax, xmax] = block.bbox;
                  const topPct = ymin / 10;
                  const leftPct = xmin / 10;
                  const heightPct = (ymax - ymin) / 10;
                  const widthPct = (xmax - xmin) / 10;
                  const boxW = ((xmax - xmin) / 1000) * geom.width;
                  const boxH = ((ymax - ymin) / 1000) * geom.height;
                  const sampled = item.sampledStyles?.[idx] ?? {
                    backgroundColor: 'rgba(15, 23, 42, 0.86)',
                    textColor: '#f8fafc',
                    backdropBlur: true,
                  };
                  const fontSize = fitFontSize(block.translated, boxW, boxH);

                  return (
                    <div
                      key={idx}
                      data-kt-overlay-box="1"
                      title={block.original ? `原文: ${block.original}` : undefined}
                      style={{
                        position: 'absolute',
                        top: `${topPct}%`,
                        left: `${leftPct}%`,
                        width: `${widthPct}%`,
                        height: `${heightPct}%`,
                        backgroundColor: sampled.backgroundColor,
                        color: sampled.textColor,
                        fontSize: `${fontSize}px`,
                        lineHeight: 1.22,
                        backdropFilter: sampled.backdropBlur ? 'blur(4px)' : undefined,
                      }}
                      className="pointer-events-auto flex select-text items-center justify-center overflow-hidden rounded px-1 py-0.5 text-center font-semibold shadow-sm"
                    >
                      <span className="line-clamp-6 break-words">{block.translated}</span>
                    </div>
                  );
                })}

              {/* Compact toolbar when done */}
              {item.status === 'done' && (
                <div className="pointer-events-auto absolute right-1.5 top-1.5 flex items-center gap-0.5 rounded-full bg-slate-900/85 p-1 text-[11px] text-white shadow-lg backdrop-blur">
                  {hasOverlayBoxes && (
                    <ModePill
                      active={item.viewMode === 'overlay'}
                      onClick={() => manager.setViewMode(item.id, 'overlay')}
                      label="译图"
                    />
                  )}
                  <ModePill
                    active={item.viewMode === 'card'}
                    onClick={() => manager.setViewMode(item.id, 'card')}
                    label="卡片"
                  />
                  <ModePill
                    active={item.viewMode === 'original'}
                    onClick={() => manager.setViewMode(item.id, 'original')}
                    label="原图"
                  />
                  <button
                    type="button"
                    onClick={() => void handleCopyAll(item)}
                    title="复制全部译文"
                    className="rounded-full p-1 text-slate-200 hover:bg-white/15"
                  >
                    {copiedId === item.id ? (
                      <Check className="h-3 w-3 text-emerald-400" />
                    ) : (
                      <Copy className="h-3 w-3" />
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLightboxId(item.id)}
                    title="大图对照查看"
                    className="rounded-full p-1 text-slate-200 hover:bg-white/15"
                  >
                    <Maximize2 className="h-3 w-3" />
                  </button>
                  {hasOverlayBoxes && item.processedDataUrl && (
                    <button
                      type="button"
                      onClick={() => void handleDownload(item)}
                      title="导出合成译图 PNG"
                      className="rounded-full p-1 text-slate-200 hover:bg-white/15"
                    >
                      <Download className="h-3 w-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void manager.translateImageById(item.id, true)}
                    title="重新翻译此图片"
                    className="rounded-full p-1 text-slate-200 hover:bg-white/15"
                  >
                    <RefreshCw className="h-3 w-3" />
                  </button>
                </div>
              )}
            </div>

            {/* Bilingual card view (automatic fallback or user-toggled) */}
            {item.status === 'done' &&
              item.viewMode === 'card' &&
              item.result && (
                <div
                  data-kt-img-card={item.id}
                  style={{
                    position: 'fixed',
                    top: `${Math.min(
                      (window.innerHeight || 900) - 240,
                      Math.max(12, geom.top + geom.height + 6),
                    )}px`,
                    left: `${Math.min(
                      (window.innerWidth || 1200) - 340,
                      Math.max(12, geom.left),
                    )}px`,
                    width: `${Math.min(380, Math.max(260, geom.width))}px`,
                  }}
                  className="pointer-events-auto max-h-60 overflow-y-auto rounded-xl border border-slate-200 bg-white/95 p-3 text-xs text-slate-800 shadow-xl backdrop-blur"
                >
                  <div className="mb-2 flex items-center justify-between gap-2 border-b border-slate-100 pb-1.5">
                    <span className="flex items-center gap-1 font-semibold text-indigo-700">
                      <Layers className="h-3.5 w-3.5" />
                      图片译文卡片
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void handleCopyAll(item)}
                        className="rounded px-1.5 py-0.5 text-[11px] text-slate-600 hover:bg-slate-100"
                      >
                        {copiedId === item.id ? '已复制' : '复制'}
                      </button>
                      <button
                        type="button"
                        onClick={() => manager.setViewMode(item.id, 'original')}
                        className="rounded px-1.5 py-0.5 text-[11px] text-slate-500 hover:bg-slate-100"
                      >
                        收起
                      </button>
                    </div>
                  </div>
                  {item.result.fallbackReason && (
                    <div className="mb-2 rounded-md bg-amber-50 px-2 py-1 text-[11px] text-amber-800">
                      {item.result.fallbackReason}
                    </div>
                  )}
                  {item.result.blocks.length === 0 ? (
                    <div className="py-2 text-slate-500">未检测到可翻译的文字。</div>
                  ) : (
                    <div className="space-y-2">
                      {item.result.blocks.map((block, idx) => (
                        <div
                          key={idx}
                          className="rounded-lg bg-slate-50 p-2 leading-relaxed"
                        >
                          {block.original && (
                            <div className="mb-0.5 text-[11px] text-slate-500">
                              {block.original}
                            </div>
                          )}
                          <div className="font-medium text-slate-900">
                            {block.translated}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
          </React.Fragment>
        );
      })}

      {/* Lightbox modal */}
      {lightboxItem && lightboxItem.result && (
        <div
          className="pointer-events-auto fixed inset-0 z-[2147483645] flex items-center justify-center bg-slate-950/75 p-6 backdrop-blur-sm"
          onClick={() => setLightboxId(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
              <div className="flex items-center gap-2 text-sm font-semibold text-slate-800">
                <Eye className="h-4 w-4 text-indigo-600" />
                <span>图片双语对照详情</span>
                <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-normal text-slate-600">
                  {lightboxItem.result.model}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {(['overlay', 'original'] as ImageViewMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => manager.setViewMode(lightboxItem.id, m)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-medium ${
                      lightboxItem.viewMode === m
                        ? 'bg-indigo-600 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {m === 'overlay' ? '原位译图' : '原图'}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setLightboxId(null)}
                  className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 overflow-y-auto p-4 md:grid-cols-5">
              <div className="relative flex items-center justify-center rounded-xl bg-slate-100 p-2 md:col-span-3">
                <div className="relative inline-block max-w-full">
                  <img
                    src={
                      lightboxItem.processedDataUrl ||
                      lightboxItem.element.currentSrc ||
                      lightboxItem.element.src
                    }
                    alt=""
                    className="max-h-[70vh] w-auto rounded-lg object-contain"
                  />
                  {lightboxItem.viewMode !== 'original' &&
                    lightboxItem.result.blocks.map((b, idx) =>
                      b.bboxValid ? (
                        <div
                          key={idx}
                          style={{
                            position: 'absolute',
                            top: `${b.bbox[0] / 10}%`,
                            left: `${b.bbox[1] / 10}%`,
                            height: `${(b.bbox[2] - b.bbox[0]) / 10}%`,
                            width: `${(b.bbox[3] - b.bbox[1]) / 10}%`,
                            backgroundColor:
                              lightboxItem.sampledStyles?.[idx]?.backgroundColor ??
                              'rgba(15,23,42,0.86)',
                            color:
                              lightboxItem.sampledStyles?.[idx]?.textColor ?? '#f8fafc',
                          }}
                          className="flex items-center justify-center overflow-hidden rounded px-1 text-center text-xs font-semibold"
                        >
                          {b.translated}
                        </div>
                      ) : null,
                    )}
                </div>
              </div>
              <div className="space-y-2 overflow-y-auto md:col-span-2">
                {lightboxItem.result.blocks.map((b, idx) => (
                  <div
                    key={idx}
                    className="rounded-lg border border-slate-200 bg-slate-50 p-2.5 text-xs"
                  >
                    {b.original && (
                      <div className="mb-1 text-slate-500">{b.original}</div>
                    )}
                    <div className="font-medium text-slate-900">{b.translated}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

const ModePill: React.FC<{
  active: boolean;
  label: string;
  onClick: () => void;
}> = ({ active, label, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    className={`rounded-full px-2 py-0.5 font-medium transition ${
      active
        ? 'bg-indigo-500 text-white'
        : 'text-slate-200 hover:bg-white/15'
    }`}
  >
    {label}
  </button>
);
