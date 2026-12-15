import type { ImageTextBlock } from '../../../src/lib/llm/types';

export interface SampledBoxStyle {
  backgroundColor: string;
  textColor: string;
  backdropBlur: boolean;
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
    backgroundColor: 'rgba(15, 23, 42, 0.86)',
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

      if (dev < 32) {
        return {
          backgroundColor: `rgba(${mr}, ${mg}, ${mb}, 0.96)`,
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
  const usableW = Math.max(18, boxWidthPx - 6);
  const usableH = Math.max(14, boxHeightPx - 4);
  const chars = Array.from(text.trim());
  if (chars.length === 0) return 12;

  // Approximate visual width weight (CJK=1.0, ASCII=0.58)
  const weightedLen = chars.reduce(
    (sum, ch) => sum + (/[\u0000-\u00ff]/.test(ch) ? 0.58 : 1.0),
    0,
  );

  for (let size = Math.min(26, Math.floor(usableH * 0.72)); size >= 9; size--) {
    const charsPerLine = Math.max(1, usableW / size);
    const lines = Math.ceil(weightedLen / charsPerLine);
    const neededH = lines * size * 1.24;
    if (neededH <= usableH) {
      return size;
    }
  }
  return 9;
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
      backgroundColor: 'rgba(15, 23, 42, 0.88)',
      textColor: '#f8fafc',
      backdropBlur: true,
    };
    const [ymin, xmin, ymax, xmax] = block.bbox;
    const x = (xmin / 1000) * w;
    const y = (ymin / 1000) * h;
    const bw = Math.max(12, ((xmax - xmin) / 1000) * w);
    const bh = Math.max(12, ((ymax - ymin) / 1000) * h);

    ctx.fillStyle = style.backgroundColor;
    ctx.beginPath();
    ctx.roundRect(x, y, bw, bh, Math.min(6, bh * 0.16));
    ctx.fill();

    const fontSize = fitFontSize(block.translated, bw, bh);
    ctx.fillStyle = style.textColor;
    ctx.font = `600 ${fontSize}px system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif`;
    ctx.textBaseline = 'top';

    const maxLineW = Math.max(10, bw - 8);
    const lines: string[] = [];
    let currentLine = '';
    for (const ch of Array.from(block.translated)) {
      const test = currentLine + ch;
      if (ctx.measureText(test).width > maxLineW && currentLine.length > 0) {
        lines.push(currentLine);
        currentLine = ch;
      } else {
        currentLine = test;
      }
    }
    if (currentLine) lines.push(currentLine);

    const lineHeight = fontSize * 1.24;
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
