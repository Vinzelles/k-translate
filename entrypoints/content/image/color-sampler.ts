import type { ImageTextBlock } from '../../../src/lib/llm/types';

export interface SampledBoxStyle {
  backgroundColor: string;
  textColor: string;
  backdropBlur: boolean;
}

export interface ContentRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

function parsePositionOffset(
  token: string | undefined,
  containerSpan: number,
  contentSpan: number,
): number {
  const diff = containerSpan - contentSpan;
  const raw = (token ?? '50%').trim().toLowerCase();
  if (raw === 'left' || raw === 'top') return 0;
  if (raw === 'center') return diff * 0.5;
  if (raw === 'right' || raw === 'bottom') return diff;
  if (raw.endsWith('%')) {
    const pct = Number.parseFloat(raw);
    return Number.isFinite(pct) ? diff * (pct / 100) : diff * 0.5;
  }
  if (raw.endsWith('px')) {
    const px = Number.parseFloat(raw);
    return Number.isFinite(px) ? px : diff * 0.5;
  }
  const num = Number.parseFloat(raw);
  return Number.isFinite(num) ? num : diff * 0.5;
}

export function computeImageContentRect(
  rect: { width: number; height: number },
  naturalWidth: number,
  naturalHeight: number,
  objectFit = 'fill',
  objectPosition = '50% 50%',
): ContentRect {
  const cw = rect.width;
  const ch = rect.height;
  if (cw <= 0 || ch <= 0 || naturalWidth <= 0 || naturalHeight <= 0) {
    return { top: 0, left: 0, width: Math.max(0, cw), height: Math.max(0, ch) };
  }

  const fit = objectFit.trim().toLowerCase() || 'fill';
  if (fit === 'fill') {
    return { top: 0, left: 0, width: cw, height: ch };
  }

  let scale = 1;
  if (fit === 'contain') {
    scale = Math.min(cw / naturalWidth, ch / naturalHeight);
  } else if (fit === 'cover') {
    scale = Math.max(cw / naturalWidth, ch / naturalHeight);
  } else if (fit === 'scale-down') {
    scale = Math.min(1, cw / naturalWidth, ch / naturalHeight);
  } else if (fit === 'none') {
    scale = 1;
  } else {
    return { top: 0, left: 0, width: cw, height: ch };
  }

  const contentW = naturalWidth * scale;
  const contentH = naturalHeight * scale;
  const parts = objectPosition.trim().split(/\s+/);
  const posX = parts[0] ?? '50%';
  const posY = parts[1] ?? posX;

  return {
    left: parsePositionOffset(posX, cw, contentW),
    top: parsePositionOffset(posY, ch, contentH),
    width: contentW,
    height: contentH,
  };
}

export function isVerticalTextBox(
  block: ImageTextBlock,
  boxW: number,
  boxH: number,
): boolean {
  if (block.orientation === 'vertical') return true;
  if (block.orientation === 'horizontal') return false;
  return (
    boxH > boxW * 1.65 &&
    boxW < 76 &&
    /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(
      block.translated,
    )
  );
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('无法加载图片数据进行采样'));
    img.src = src;
  });
}

function median(values: number[]): number {
  if (values.length === 0) return 255;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 255;
}

function stdDev(values: number[], avg: number): number {
  if (values.length === 0) return 0;
  let sum = 0;
  for (const v of values) {
    const d = v - avg;
    sum += d * d;
  }
  return Math.sqrt(sum / values.length);
}

function relativeLuminance(r: number, g: number, b: number): number {
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

export async function sampleBoxStyles(
  processedDataUrl: string,
  blocks: ImageTextBlock[],
): Promise<SampledBoxStyle[]> {
  const defaultStyle: SampledBoxStyle = {
    backgroundColor: 'rgba(15, 23, 42, 0.94)',
    textColor: '#f8fafc',
    backdropBlur: true,
  };

  if (!processedDataUrl || blocks.length === 0) {
    return blocks.map(() => defaultStyle);
  }

  try {
    const img = await loadImage(processedDataUrl);
    const maxSampleW = 480;
    const scale = Math.min(1, maxSampleW / Math.max(1, img.naturalWidth));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return blocks.map(() => defaultStyle);

    ctx.drawImage(img, 0, 0, w, h);
    const imgData = ctx.getImageData(0, 0, w, h).data;

    return blocks.map((block) => {
      if (!block.bboxValid) return defaultStyle;
      const [ymin, xmin, ymax, xmax] = block.bbox;
      const x0 = Math.max(0, Math.floor((xmin / 1000) * w));
      const y0 = Math.max(0, Math.floor((ymin / 1000) * h));
      const x1 = Math.min(w - 1, Math.ceil((xmax / 1000) * w));
      const y1 = Math.min(h - 1, Math.ceil((ymax / 1000) * h));

      const rs: number[] = [];
      const gs: number[] = [];
      const bs: number[] = [];

      const pushPixel = (px: number, py: number) => {
        if (px < 0 || py < 0 || px >= w || py >= h) return;
        const idx = (py * w + px) * 4;
        rs.push(imgData[idx] ?? 255);
        gs.push(imgData[idx + 1] ?? 255);
        bs.push(imgData[idx + 2] ?? 255);
      };

      // Sample 2px ring immediately outside & at box border
      for (let x = Math.max(0, x0 - 2); x <= Math.min(w - 1, x1 + 2); x += 2) {
        pushPixel(x, Math.max(0, y0 - 1));
        pushPixel(x, Math.min(h - 1, y1 + 1));
      }
      for (let y = Math.max(0, y0 - 2); y <= Math.min(h - 1, y1 + 2); y += 2) {
        pushPixel(Math.max(0, x0 - 1), y);
        pushPixel(Math.min(w - 1, x1 + 1), y);
      }

      if (rs.length === 0) return defaultStyle;

      const mr = median(rs);
      const mg = median(gs);
      const mb = median(bs);
      const avgLum = relativeLuminance(mr, mg, mb);
      const lums = rs.map((r, i) => relativeLuminance(r, gs[i] ?? 0, bs[i] ?? 0));
      const dev = stdDev(lums, avgLum) * 255;

      if (dev < 46) {
        return {
          backgroundColor: `rgb(${mr}, ${mg}, ${mb})`,
          textColor: avgLum > 0.54 ? '#0f172a' : '#f8fafc',
          backdropBlur: false,
        };
      }

      return defaultStyle;
    });
  } catch {
    return blocks.map(() => defaultStyle);
  }
}

export function fitFontSize(
  text: string,
  boxWidthPx: number,
  boxHeightPx: number,
): number {
  const padX = boxWidthPx < 44 ? 6 : 10;
  const padY = boxHeightPx < 28 ? 4 : 8;
  const usableW = Math.max(14, boxWidthPx - padX);
  const usableH = Math.max(12, boxHeightPx - padY);
  const chars = Array.from(text.trim());
  if (chars.length === 0) return 12;

  // Approximate visual width weight (CJK=1.0, ASCII=0.58)
  const weightedLen = chars.reduce(
    (sum, ch) => sum + (/[\u0000-\u00ff]/.test(ch) ? 0.58 : 1.0),
    0,
  );

  const maxSize = Math.min(44, Math.max(7, Math.floor(usableH * 0.76)));
  for (let size = maxSize; size >= 7; size--) {
    const charsPerLine = Math.max(1, Math.floor(usableW / (size * 1.08)));
    const effectivePerLine =
      weightedLen > charsPerLine
        ? Math.max(1, charsPerLine - (charsPerLine >= 3 ? 0.65 : 0.25))
        : charsPerLine;
    const lines = Math.ceil(weightedLen / effectivePerLine);
    const neededH = lines * size * 1.24;
    if (neededH <= usableH * 0.94) {
      return size;
    }
  }
  return 7;
}

export async function exportTranslatedImagePng(
  processedDataUrl: string,
  blocks: ImageTextBlock[],
  styles: SampledBoxStyle[],
): Promise<string> {
  const img = await loadImage(processedDataUrl);
  const w = img.naturalWidth;
  const h = img.naturalHeight;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 不可用');

  ctx.drawImage(img, 0, 0, w, h);

  blocks.forEach((block, i) => {
    if (!block.bboxValid) return;
    const style = styles[i] ?? {
      backgroundColor: 'rgba(15, 23, 42, 0.94)',
      textColor: '#f8fafc',
      backdropBlur: true,
    };
    const [ymin, xmin, ymax, xmax] = block.bbox;
    const x = (xmin / 1000) * w;
    const y = (ymin / 1000) * h;
    const bw = Math.max(12, ((xmax - xmin) / 1000) * w);
    const bh = Math.max(12, ((ymax - ymin) / 1000) * h);

    const bleedX = Math.max(0, x - 2);
    const bleedY = Math.max(0, y - 2);
    const bleedW = Math.min(w - bleedX, bw + 4);
    const bleedH = Math.min(h - bleedY, bh + 4);
    ctx.fillStyle = style.backgroundColor;
    ctx.beginPath();
    ctx.roundRect(bleedX, bleedY, bleedW, bleedH, Math.min(6, Math.min(bw, bh) * 0.16));
    ctx.fill();

    const vertical = isVerticalTextBox(block, bw, bh);
    let fontSize = vertical
      ? fitFontSize(block.translated, bh, bw)
      : fitFontSize(block.translated, bw, bh);

    const fontStack =
      'system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif';
    ctx.fillStyle = style.textColor;
    ctx.font = `600 ${fontSize}px ${fontStack}`;
    ctx.textBaseline = 'top';

    if (vertical) {
      const colStep = fontSize * 1.18;
      const charStep = fontSize * 1.08;
      const maxCharsPerCol = Math.max(1, Math.floor((bh - 4) / charStep));
      const chars = Array.from(block.translated.trim());
      const cols: string[][] = [];
      for (let idx = 0; idx < chars.length; idx += maxCharsPerCol) {
        cols.push(chars.slice(idx, idx + maxCharsPerCol));
      }
      const totalColsW = cols.length * colStep;
      let cx = x + bw - Math.max(2, (bw - totalColsW) / 2) - fontSize;
      for (const col of cols) {
        if (cx < x) break;
        const colH = col.length * charStep;
        let cy = y + Math.max(2, (bh - colH) / 2);
        for (const ch of col) {
          if (cy + fontSize > y + bh) break;
          ctx.fillText(ch, cx, cy);
          cy += charStep;
        }
        cx -= colStep;
      }
      return;
    }

    const maxLineW = Math.max(10, bw - 8);
    const wrapHorizontalLines = (size: number): string[] => {
      ctx.font = `600 ${size}px ${fontStack}`;
      const wrapped: string[] = [];
      let currentLine = '';
      for (const ch of Array.from(block.translated)) {
        const test = currentLine + ch;
        if (ctx.measureText(test).width > maxLineW && currentLine.length > 0) {
          wrapped.push(currentLine);
          currentLine = ch;
        } else {
          currentLine = test;
        }
      }
      if (currentLine) wrapped.push(currentLine);
      return wrapped;
    };

    let lines = wrapHorizontalLines(fontSize);
    while (fontSize > 7 && lines.length * fontSize * 1.22 > bh - 6) {
      fontSize -= 1;
      lines = wrapHorizontalLines(fontSize);
    }

    const lineHeight = fontSize * 1.22;
    const totalTextH = lines.length * lineHeight;
    let ty = y + Math.max(2, (bh - totalTextH) / 2);
    for (const line of lines) {
      if (ty + fontSize > y + bh) break;
      ctx.fillText(line, x + 4, ty, maxLineW);
      ty += lineHeight;
    }
  });

  return canvas.toDataURL('image/png');
}

export interface ViewportCropGeometry {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  canvasWidth: number;
  canvasHeight: number;
}

/**
 * Computes exact screenshot source crop and normalized full-image canvas placement
 * so partially scrolled images preserve 0..1000 overlay bbox alignment.
 */
export function computeViewportCropGeometry(
  imgRect: { left: number; top: number; width: number; height: number },
  contentRect: ContentRect,
  viewport: { width: number; height: number },
  screenshotSize: { width: number; height: number },
  maxDimension: number,
): ViewportCropGeometry | null {
  const cLeft = imgRect.left + contentRect.left;
  const cTop = imgRect.top + contentRect.top;
  const cWidth = contentRect.width;
  const cHeight = contentRect.height;

  if (
    cWidth <= 0 ||
    cHeight <= 0 ||
    viewport.width <= 0 ||
    viewport.height <= 0 ||
    screenshotSize.width <= 0 ||
    screenshotSize.height <= 0
  ) {
    return null;
  }

  const visLeft = Math.max(0, cLeft);
  const visTop = Math.max(0, cTop);
  const visRight = Math.min(viewport.width, cLeft + cWidth);
  const visBottom = Math.min(viewport.height, cTop + cHeight);
  const visW = visRight - visLeft;
  const visH = visBottom - visTop;

  if (visW < 12 || visH < 12) {
    return null;
  }

  const scaleX = screenshotSize.width / viewport.width;
  const scaleY = screenshotSize.height / viewport.height;

  const sx = Math.max(0, Math.round(visLeft * scaleX));
  const sy = Math.max(0, Math.round(visTop * scaleY));
  const sRight = Math.min(screenshotSize.width, Math.round(visRight * scaleX));
  const sBottom = Math.min(screenshotSize.height, Math.round(visBottom * scaleY));
  const sw = sRight - sx;
  const sh = sBottom - sy;

  if (sw <= 0 || sh <= 0) {
    return null;
  }

  const fullSrcW = cWidth * scaleX;
  const fullSrcH = cHeight * scaleY;
  const outScale = Math.min(
    1,
    Math.max(12, maxDimension) / Math.max(fullSrcW, fullSrcH, 1),
  );
  const canvasWidth = Math.max(1, Math.round(fullSrcW * outScale));
  const canvasHeight = Math.max(1, Math.round(fullSrcH * outScale));

  const dx = ((visLeft - cLeft) / cWidth) * canvasWidth;
  const dy = ((visTop - cTop) / cHeight) * canvasHeight;
  const dw = (visW / cWidth) * canvasWidth;
  const dh = (visH / cHeight) * canvasHeight;

  return {
    sx,
    sy,
    sw,
    sh,
    dx,
    dy,
    dw,
    dh,
    canvasWidth,
    canvasHeight,
  };
}
