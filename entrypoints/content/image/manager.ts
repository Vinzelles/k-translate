import type { ImageTranslateResult } from '../../../src/lib/llm/types';
import type {
  CaptureVisibleTabResponse,
  ImageTranslateResponse,
  RuntimeRequest,
} from '../../../src/lib/messaging';
import type { ImageRenderMode, Settings } from '../../../src/lib/storage';
import {
  computeImageContentRect,
  computeViewportCropGeometry,
  sampleBoxStyles,
  type SampledBoxStyle,
} from './color-sampler';

export type ImageViewMode = 'overlay' | 'card' | 'original';

export interface TrackedImageState {
  id: string;
  element: HTMLImageElement;
  status: 'idle' | 'loading' | 'done' | 'error';
  viewMode: ImageViewMode;
  result?: ImageTranslateResult;
  processedDataUrl?: string;
  sampledStyles?: SampledBoxStyle[];
  error?: string;
}

type StateListener = (items: TrackedImageState[], hoveredId: string | null) => void;

export class ImageTranslationManager {
  private settings: Settings;
  private tracked = new Map<HTMLImageElement, TrackedImageState>();
  private byId = new Map<string, TrackedImageState>();
  private hoveredElement: HTMLImageElement | null = null;
  private lastContextElement: HTMLImageElement | null = null;
  private seq = 0;
  private listeners = new Set<StateListener>();
  private hoverTimer: ReturnType<typeof setTimeout> | null = null;
  private pendingTabCapture: Promise<string> | null = null;

  constructor(initialSettings: Settings) {
    this.settings = initialSettings;
    this.bindEvents();
  }

  updateSettings(next: Settings): void {
    this.settings = next;
    this.emit();
  }

  subscribe(listener: StateListener): () => void {
    this.listeners.add(listener);
    this.emit();
    return () => this.listeners.delete(listener);
  }

  private emit(): void {
    const list = Array.from(this.tracked.values()).filter(
      (item) => item.element.isConnected,
    );
    const hoveredId =
      this.hoveredElement && this.hoveredElement.isConnected
        ? this.getOrCreateState(this.hoveredElement).id
        : null;
    for (const listener of this.listeners) {
      listener(list, hoveredId);
    }
  }

  private bindEvents(): void {
    document.addEventListener(
      'mousemove',
      (e) => {
        if (!this.settings.showImageHoverButton) {
          if (this.hoveredElement) {
            this.hoveredElement = null;
            this.emit();
          }
          return;
        }
        if (this.hoverTimer) return;
        this.hoverTimer = setTimeout(() => {
          this.hoverTimer = null;
          const img = this.findEligibleImageAtPoint(e.target, e.clientX, e.clientY);

          if (img) {
            if (this.hoveredElement !== img) {
              this.hoveredElement = img;
              this.getOrCreateState(img);
              this.emit();
            }
          } else if (this.hoveredElement && !this.isPointerNearElement(this.hoveredElement, e.clientX, e.clientY)) {
            this.hoveredElement = null;
            this.emit();
          }
        }, 60);
      },
      { passive: true },
    );

    document.addEventListener(
      'contextmenu',
      (e) => {
        this.lastContextElement = this.findEligibleImageAtPoint(
          e.target,
          e.clientX,
          e.clientY,
        );
      },
      true,
    );
  }

  private findEligibleImageAtPoint(
    target: EventTarget | null,
    clientX: number,
    clientY: number,
  ): HTMLImageElement | null {
    if (target instanceof HTMLImageElement && this.isEligibleImage(target)) {
      return target;
    }
    // Check elements under cursor in case transparent link/placeholder overlays the image
    const under = document.elementsFromPoint(clientX, clientY);
    for (const el of under) {
      if (el instanceof HTMLImageElement && this.isEligibleImage(el)) {
        return el;
      }
    }
    return null;
  }

  private isPointerNearElement(el: HTMLElement, x: number, y: number): boolean {
    const r = el.getBoundingClientRect();
    return x >= r.left - 8 && x <= r.right + 8 && y >= r.top - 8 && y <= r.bottom + 8;
  }

  isEligibleImage(img: HTMLImageElement): boolean {
    if (!img.isConnected) return false;
    const src = img.currentSrc || img.src;
    if (!src) return false;
    if (!img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
      return false;
    }
    const rect = img.getBoundingClientRect();
    if (
      rect.width < this.settings.imageMinWidth ||
      rect.height < this.settings.imageMinHeight
    ) {
      return false;
    }
    const style = getComputedStyle(img);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
    const opacity = parseFloat(style.opacity || '1');
    if (Number.isFinite(opacity) && opacity <= 0.05) return false;
    return true;
  }

  getVisibleTranslatableImages(): HTMLImageElement[] {
    const imgs = Array.from(document.querySelectorAll('img'));
    const vh = window.innerHeight || 900;
    const vw = window.innerWidth || 1200;
    return imgs.filter((img) => {
      if (!this.isEligibleImage(img)) return false;
      const r = img.getBoundingClientRect();
      return r.bottom > 0 && r.top < vh && r.right > 0 && r.left < vw;
    });
  }

  private getOrCreateState(img: HTMLImageElement): TrackedImageState {
    const existing = this.tracked.get(img);
    if (existing) return existing;
    const id = `kt-img-${++this.seq}`;
    const state: TrackedImageState = {
      id,
      element: img,
      status: 'idle',
      viewMode: 'overlay',
    };
    this.tracked.set(img, state);
    this.byId.set(id, state);
    return state;
  }

  private resolveInitialViewMode(
    result: ImageTranslateResult,
    pref: ImageRenderMode,
  ): ImageViewMode {
    if (pref === 'card') return 'card';
    if (!result.validOverlay) return 'card';
    return 'overlay';
  }

  private async rasterizeElementOnCanvas(
    img: HTMLImageElement,
    rawDataUrl?: string,
  ): Promise<{ dataUrl: string; width: number; height: number }> {
    const sourceImg = await new Promise<HTMLImageElement>((resolve, reject) => {
      if (!rawDataUrl && img.complete && img.naturalWidth > 0) {
        resolve(img);
        return;
      }
      const tmp = new Image();
      tmp.crossOrigin = 'anonymous';
      tmp.onload = () => resolve(tmp);
      tmp.onerror = () => reject(new Error('无法在页面画布栅格化图片'));
      tmp.src = rawDataUrl || img.currentSrc || img.src;
    });

    const natW = sourceImg.naturalWidth || Math.round(img.getBoundingClientRect().width) || 600;
    const natH = sourceImg.naturalHeight || Math.round(img.getBoundingClientRect().height) || 400;
    const scale = Math.min(
      1,
      this.settings.imageMaxDimension / Math.max(natW, natH, 1),
    );
    const w = Math.max(1, Math.round(natW * scale));
    const h = Math.max(1, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D 不可用');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(sourceImg, 0, 0, w, h);
    return {
      dataUrl: canvas.toDataURL('image/jpeg', 0.86),
      width: w,
      height: h,
    };
  }

  async translateImageById(id: string, bypassCache = false): Promise<void> {
    const state = this.byId.get(id);
    if (!state) return;
    await this.translateImage(state.element, bypassCache);
  }

  async translateByContextSrc(srcUrl?: string): Promise<void> {
    let target = this.lastContextElement;
    if (!target && srcUrl) {
      target =
        Array.from(document.querySelectorAll('img')).find(
          (img) => img.currentSrc === srcUrl || img.src === srcUrl,
        ) ?? null;
    }
    if (target) {
      await this.translateImage(target, false);
    }
  }

  async translateVisibleImages(): Promise<number> {
    const imgs = this.getVisibleTranslatableImages();
    for (const img of imgs) {
      const existing = this.tracked.get(img);
      if (existing?.status === 'done' || existing?.status === 'loading') continue;
      void this.translateImage(img, false);
    }
    return imgs.length;
  }

  async translateImage(img: HTMLImageElement, bypassCache = false): Promise<void> {
    const state = this.getOrCreateState(img);
    if (state.status === 'loading') return;

    state.status = 'loading';
    state.error = undefined;
    this.emit();

    const imageUrl = img.currentSrc || img.src;

    try {
      let response: ImageTranslateResponse;

      // Tier 1: Read pixels directly from already-rendered DOM image (same-origin / CORS / blob / data)
      const directCapture = this.tryCaptureFromRenderedElement(img);
      if (directCapture) {
        response = (await chrome.runtime.sendMessage({
          type: 'TRANSLATE_IMAGE',
          imageUrl,
          inlineDataUrl: directCapture.dataUrl,
          width: directCapture.width,
          height: directCapture.height,
          bypassCache,
        } satisfies RuntimeRequest)) as ImageTranslateResponse;
      } else {
        // Tier 2: Background fetch (using cache + credentials)
        response = (await chrome.runtime.sendMessage({
          type: 'TRANSLATE_IMAGE',
          imageUrl,
          bypassCache,
        } satisfies RuntimeRequest)) as ImageTranslateResponse;

        if (response.ok && response.needsContentRasterize) {
          const rasterized = await this.rasterizeElementOnCanvas(
            img,
            response.rawDataUrl,
          );
          response = (await chrome.runtime.sendMessage({
            type: 'TRANSLATE_IMAGE',
            imageUrl,
            inlineDataUrl: rasterized.dataUrl,
            width: rasterized.width,
            height: rasterized.height,
            bypassCache,
          } satisfies RuntimeRequest)) as ImageTranslateResponse;
        }

        // Tier 3: Viewport screenshot crop fallback when remote fetch fails (anti-hotlink / 404 / expired URL)
        if (!response.ok && response.fetchFailed) {
          try {
            const tabCapture = await this.captureVisibleRegionForImg(img);
            if (tabCapture) {
              response = (await chrome.runtime.sendMessage({
                type: 'TRANSLATE_IMAGE',
                imageUrl,
                inlineDataUrl: tabCapture.dataUrl,
                width: tabCapture.width,
                height: tabCapture.height,
                bypassCache,
              } satisfies RuntimeRequest)) as ImageTranslateResponse;
            }
          } catch {
            // Preserve original fetch error below if viewport capture also fails
          }
        }
      }

      if (!response.ok || !response.result) {
        throw new Error(response.error || '图片翻译失败');
      }

      const sampledStyles = response.processedDataUrl
        ? await sampleBoxStyles(response.processedDataUrl, response.result.blocks)
        : [];

      state.status = 'done';
      state.result = response.result;
      state.processedDataUrl = response.processedDataUrl;
      state.sampledStyles = sampledStyles;
      state.viewMode = this.resolveInitialViewMode(
        response.result,
        this.settings.imageRenderMode,
      );
      this.emit();
    } catch (err) {
      state.status = 'error';
      state.error = err instanceof Error ? err.message : String(err);
      this.emit();
    }
  }

  setViewMode(id: string, mode: ImageViewMode): void {
    const state = this.byId.get(id);
    if (!state) return;
    state.viewMode = mode;
    this.emit();
  }

  dismissError(id: string): void {
    const state = this.byId.get(id);
    if (!state) return;
    state.status = 'idle';
    state.error = undefined;
    this.emit();
  }

  private tryCaptureFromRenderedElement(
    img: HTMLImageElement,
  ): { dataUrl: string; width: number; height: number } | null {
    if (!img.complete || img.naturalWidth <= 0 || img.naturalHeight <= 0) {
      return null;
    }
    try {
      const natW = img.naturalWidth;
      const natH = img.naturalHeight;
      const scale = Math.min(
        1,
        this.settings.imageMaxDimension / Math.max(natW, natH, 1),
      );
      const w = Math.max(1, Math.round(natW * scale));
      const h = Math.max(1, Math.round(natH * scale));
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, w, h);
      ctx.drawImage(img, 0, 0, w, h);
      return {
        dataUrl: canvas.toDataURL('image/jpeg', 0.88),
        width: w,
        height: h,
      };
    } catch {
      // Cross-origin tainted canvas falls back to background fetch / tab capture
      return null;
    }
  }

  private async captureTabScreenshotClean(): Promise<string> {
    if (this.pendingTabCapture) {
      return this.pendingTabCapture;
    }
    const run = async (): Promise<string> => {
      const uiHost = document.querySelector('k-translate-ui') as HTMLElement | null;
      const prevVisibility = uiHost?.style.visibility ?? '';
      if (uiHost) {
        uiHost.style.visibility = 'hidden';
      }
      try {
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        const res = (await chrome.runtime.sendMessage({
          type: 'CAPTURE_VISIBLE_TAB',
        } satisfies RuntimeRequest)) as CaptureVisibleTabResponse;
        if (!res.ok || !res.dataUrl) {
          throw new Error(res.error || '截屏捕获失败');
        }
        return res.dataUrl;
      } finally {
        if (uiHost) {
          uiHost.style.visibility = prevVisibility;
        }
        this.pendingTabCapture = null;
      }
    };
    this.pendingTabCapture = run();
    return this.pendingTabCapture;
  }

  private async captureVisibleRegionForImg(
    img: HTMLImageElement,
  ): Promise<{ dataUrl: string; width: number; height: number } | null> {
    const screenshotDataUrl = await this.captureTabScreenshotClean();
    const capImg = await new Promise<HTMLImageElement>((resolve, reject) => {
      const tmp = new Image();
      tmp.onload = () => resolve(tmp);
      tmp.onerror = () => reject(new Error('无法解码页面截图'));
      tmp.src = screenshotDataUrl;
    });

    const r = img.getBoundingClientRect();
    const style = getComputedStyle(img);
    const contentRect = computeImageContentRect(
      { width: r.width, height: r.height },
      img.naturalWidth,
      img.naturalHeight,
      style.objectFit,
      style.objectPosition,
    );
    const geom = computeViewportCropGeometry(
      { left: r.left, top: r.top, width: r.width, height: r.height },
      contentRect,
      {
        width: window.innerWidth || 1200,
        height: window.innerHeight || 900,
      },
      { width: capImg.naturalWidth, height: capImg.naturalHeight },
      this.settings.imageMaxDimension,
    );
    if (!geom) return null;

    const canvas = document.createElement('canvas');
    canvas.width = geom.canvasWidth;
    canvas.height = geom.canvasHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, geom.canvasWidth, geom.canvasHeight);
    ctx.drawImage(
      capImg,
      geom.sx,
      geom.sy,
      geom.sw,
      geom.sh,
      geom.dx,
      geom.dy,
      geom.dw,
      geom.dh,
    );
    return {
      dataUrl: canvas.toDataURL('image/jpeg', 0.88),
      width: geom.canvasWidth,
      height: geom.canvasHeight,
    };
  }

  dispose(): void {
    this.tracked.clear();
    this.byId.clear();
    this.listeners.clear();
  }
}
