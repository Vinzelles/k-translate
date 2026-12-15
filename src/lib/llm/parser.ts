import type { ImageTextBlock, ImageTranslateResult } from './types';

export interface ParsedSegmentEvent {
  index: number;
  text: string;
  done: boolean;
}

const MARKER_RE = /<<<(\d+)>>>\s*/g;

export class StreamingBatchParser {
  private readonly expectedIndices: number[];
  private buffer = '';
  private currentIdx: number | null = null;
  private emitted = new Map<number, string>();
  private completed = new Set<number>();

  constructor(expectedIndices: number[]) {
    this.expectedIndices = [...expectedIndices];
  }

  push(delta: string): ParsedSegmentEvent[] {
    if (!delta) return [];
    this.buffer += delta;
    return this.drain(false);
  }

  finish(): {
    events: ParsedSegmentEvent[];
    results: Map<number, string>;
    missingIndices: number[];
  } {
    const events = this.drain(true);

    // Fallback when single-item response omitted <<<index>>>
    if (
      this.expectedIndices.length === 1 &&
      this.emitted.size === 0 &&
      this.buffer.trim().length > 0
    ) {
      const onlyIdx = this.expectedIndices[0]!;
      const cleaned = stripThinkTags(this.buffer).trim();
      if (cleaned) {
        this.emitted.set(onlyIdx, cleaned);
        this.completed.add(onlyIdx);
        events.push({ index: onlyIdx, text: cleaned, done: true });
      }
    }

    const results = new Map<number, string>();
    const missingIndices: number[] = [];

    for (const idx of this.expectedIndices) {
      const val = this.emitted.get(idx)?.trim();
      if (val) {
        results.set(idx, val);
      } else {
        missingIndices.push(idx);
      }
    }

    return { events, results, missingIndices };
  }

  private drain(isEOF: boolean): ParsedSegmentEvent[] {
    const events: ParsedSegmentEvent[] = [];

    // Strip leading <think>...</think> blocks if present before markers
    if (this.currentIdx === null && this.buffer.includes('<think>')) {
      const closePos = this.buffer.indexOf('</think>');
      if (closePos !== -1) {
        this.buffer = this.buffer.slice(closePos + '</think>'.length);
      } else if (!isEOF) {
        return events;
      }
    }

    while (true) {
      MARKER_RE.lastIndex = 0;
      const match = MARKER_RE.exec(this.buffer);

      if (!match) {
        if (this.currentIdx !== null) {
          // Hold back potential partial marker at tail like "<<" or "<<<1"
          const holdLen = isEOF ? 0 : findPartialMarkerTail(this.buffer);
          const readyLen = this.buffer.length - holdLen;
          if (readyLen > 0) {
            const chunk = this.buffer.slice(0, readyLen);
            this.buffer = this.buffer.slice(readyLen);
            const nextText = (this.emitted.get(this.currentIdx) ?? '') + chunk;
            const trimmed = isEOF ? nextText.trim() : nextText.replace(/^\n+/, '');
            this.emitted.set(this.currentIdx, trimmed);
            if (isEOF) {
              this.completed.add(this.currentIdx);
            }
            events.push({
              index: this.currentIdx,
              text: trimmed,
              done: isEOF,
            });
          } else if (isEOF && this.emitted.has(this.currentIdx)) {
            const finalText = (this.emitted.get(this.currentIdx) ?? '').trim();
            this.emitted.set(this.currentIdx, finalText);
            this.completed.add(this.currentIdx);
            events.push({
              index: this.currentIdx,
              text: finalText,
              done: true,
            });
          }
        }
        break;
      }

      const markerStart = match.index;
      const markerEnd = markerStart + match[0].length;
      const parsedIndex = Number.parseInt(match[1]!, 10);

      if (this.currentIdx !== null) {
        const before = this.buffer.slice(0, markerStart);
        const finalText = ((this.emitted.get(this.currentIdx) ?? '') + before).trim();
        this.emitted.set(this.currentIdx, finalText);
        this.completed.add(this.currentIdx);
        events.push({
          index: this.currentIdx,
          text: finalText,
          done: true,
        });
      }

      this.buffer = this.buffer.slice(markerEnd);
      this.currentIdx = this.expectedIndices.includes(parsedIndex) ? parsedIndex : null;
      if (this.currentIdx !== null && !this.emitted.has(this.currentIdx)) {
        this.emitted.set(this.currentIdx, '');
      }
    }

    return events;
  }
}

function findPartialMarkerTail(text: string): number {
  const tailStart = Math.max(0, text.length - 12);
  const tail = text.slice(tailStart);
  const m = tail.match(/<{1,3}(?:\d+>{0,2})?$/);
  return m ? m[0].length : 0;
}

export function stripThinkTags(text: string): string {
  return text.replace(/<think>[\s\S]*?<\/think>/gi, '');
}

function stripMarkdownFences(text: string): string {
  const cleaned = stripThinkTags(text).trim();
  const fenced = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenced?.[1]) return fenced[1].trim();
  return cleaned;
}

function extractBalancedJson(text: string): string | null {
  const startObj = text.indexOf('{');
  const startArr = text.indexOf('[');
  let start = -1;
  if (startObj !== -1 && startArr !== -1) {
    start = Math.min(startObj, startArr);
  } else {
    start = Math.max(startObj, startArr);
  }
  if (start === -1) return null;

  const openChar = text[start];
  const closeChar = openChar === '{' ? '}' : ']';
  let depth = 0;
  let inString = false;
  let escape = false;

  for (let i = start; i < text.length; i++) {
    const ch = text[i]!;
    if (escape) {
      escape = false;
      continue;
    }
    if (ch === '\\' && inString) {
      escape = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (inString) continue;
    if (ch === openChar) depth++;
    else if (ch === closeChar) {
      depth--;
      if (depth === 0) {
        return text.slice(start, i + 1);
      }
    }
  }
  return text.slice(start);
}

function removeTrailingCommas(jsonText: string): string {
  return jsonText.replace(/,\s*([}\]])/g, '$1');
}

function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

function toFiniteNumber(val: unknown): number | null {
  if (val === undefined || val === null || val === '') return null;
  const n = Number(val);
  return Number.isFinite(n) ? n : null;
}

function normalizeBoxEdges(
  rawXmin: number,
  rawYmin: number,
  rawXmax: number,
  rawYmax: number,
  imageWidth = 0,
  imageHeight = 0,
): { bbox: [number, number, number, number]; bboxValid: boolean } {
  const nums = [rawXmin, rawYmin, rawXmax, rawYmax];
  const maxVal = Math.max(...nums);
  const minVal = Math.min(...nums);

  let x1 = rawXmin;
  let y1 = rawYmin;
  let x2 = rawXmax;
  let y2 = rawYmax;

  if (minVal >= 0 && maxVal <= 1 && maxVal > 0) {
    x1 *= 1000;
    y1 *= 1000;
    x2 *= 1000;
    y2 *= 1000;
  } else if (maxVal > 1000 && imageWidth > 0 && imageHeight > 0) {
    x1 = (x1 / imageWidth) * 1000;
    x2 = (x2 / imageWidth) * 1000;
    y1 = (y1 / imageHeight) * 1000;
    y2 = (y2 / imageHeight) * 1000;
  }

  const cX1 = clamp(Math.round(x1), 0, 1000);
  const cX2 = clamp(Math.round(x2), 0, 1000);
  const cY1 = clamp(Math.round(y1), 0, 1000);
  const cY2 = clamp(Math.round(y2), 0, 1000);

  const ymin = Math.min(cY1, cY2);
  const ymax = Math.max(cY1, cY2);
  const xmin = Math.min(cX1, cX2);
  const xmax = Math.max(cX1, cX2);

  if (ymax - ymin >= 6 && xmax - xmin >= 6) {
    return { bbox: [ymin, xmin, ymax, xmax], bboxValid: true };
  }
  return { bbox: [0, 0, 0, 0], bboxValid: false };
}

function extractNamedCoords(
  obj: Record<string, unknown>,
): [number, number, number, number] | null {
  const xmin = toFiniteNumber(obj.xmin ?? obj.x1 ?? obj.left);
  const ymin = toFiniteNumber(obj.ymin ?? obj.y1 ?? obj.top);
  const xmax = toFiniteNumber(obj.xmax ?? obj.x2 ?? obj.right);
  const ymax = toFiniteNumber(obj.ymax ?? obj.y2 ?? obj.bottom);

  if (xmin !== null && ymin !== null && xmax !== null && ymax !== null) {
    return [xmin, ymin, xmax, ymax];
  }

  const x = toFiniteNumber(obj.x);
  const y = toFiniteNumber(obj.y);
  const w = toFiniteNumber(obj.w ?? obj.width);
  const h = toFiniteNumber(obj.h ?? obj.height);
  if (x !== null && y !== null && w !== null && h !== null) {
    return [x, y, x + w, y + h];
  }

  return null;
}

interface PendingArrayBlock {
  blockIndex: number;
  nums: [number, number, number, number];
  key: 'bbox' | 'box_2d' | 'box';
  orientation?: 'horizontal' | 'vertical';
  original: string;
  translated: string;
}

function detectArrayAxisOrder(
  entries: PendingArrayBlock[],
  imageWidth = 0,
  imageHeight = 0,
): 'yx' | 'xy' {
  if (entries.length === 0) return 'yx';

  let xyScore = 0;
  let yxScore = 0;
  const aspect =
    imageWidth > 0 && imageHeight > 0 ? imageWidth / imageHeight : 1;

  for (const item of entries) {
    const [n0, n1, n2, n3] = item.nums;
    const maxVal = Math.max(n0, n1, n2, n3);

    if (item.key === 'box_2d') {
      yxScore += 0.5;
    }

    if (maxVal > 1000 && imageWidth > 0 && imageHeight > 0) {
      const evenMax = Math.max(n0, n2);
      const oddMax = Math.max(n1, n3);
      if (
        evenMax > imageHeight * 1.05 &&
        oddMax <= imageHeight * 1.05 &&
        evenMax <= imageWidth * 1.05
      ) {
        xyScore += 10;
      } else if (
        oddMax > imageHeight * 1.05 &&
        evenMax <= imageHeight * 1.05 &&
        oddMax <= imageWidth * 1.05
      ) {
        yxScore += 10;
      }
    }

    const wYX = Math.abs(n3 - n1) * aspect;
    const hYX = Math.abs(n2 - n0);
    const wXY = Math.abs(n2 - n0) * aspect;
    const hXY = Math.abs(n3 - n1);

    if (item.orientation === 'horizontal') {
      if (wYX > hYX) yxScore += 2;
      else if (hYX > wYX * 1.4) yxScore -= 2;

      if (wXY > hXY) xyScore += 2;
      else if (hXY > wXY * 1.4) xyScore -= 2;
    } else if (item.orientation === 'vertical') {
      if (hYX > wYX) yxScore += 2;
      if (hXY > wXY) xyScore += 2;
    } else if (Math.max(item.original.length, item.translated.length) >= 4) {
      if (hYX > wYX * 1.6 && wXY > hXY * 1.3) {
        xyScore += 1;
      } else if (wYX > hYX * 1.3 && hXY > wXY * 1.6) {
        yxScore += 1;
      }
    }
  }

  return xyScore > yxScore ? 'xy' : 'yx';
}

function computeIoU(
  a: [number, number, number, number],
  b: [number, number, number, number],
): number {
  const iyMin = Math.max(a[0], b[0]);
  const ixMin = Math.max(a[1], b[1]);
  const iyMax = Math.min(a[2], b[2]);
  const ixMax = Math.min(a[3], b[3]);
  if (iyMax <= iyMin || ixMax <= ixMin) return 0;
  const inter = (iyMax - iyMin) * (ixMax - ixMin);
  const areaA = Math.max(1, (a[2] - a[0]) * (a[3] - a[1]));
  const areaB = Math.max(1, (b[2] - b[0]) * (b[3] - b[1]));
  return inter / Math.max(1, areaA + areaB - inter);
}

export function parseImageTranslationResponse(
  rawText: string,
  model: string,
  options?: { imageWidth?: number; imageHeight?: number },
): ImageTranslateResult {
  const imageWidth = options?.imageWidth ?? 0;
  const imageHeight = options?.imageHeight ?? 0;
  const stripped = stripMarkdownFences(rawText);
  const jsonCandidate = extractBalancedJson(stripped);

  if (!jsonCandidate) {
    const fallbackText = stripped.trim();
    if (!fallbackText) {
      return {
        blocks: [],
        validOverlay: false,
        fallbackReason: '模型未返回可识别的文本内容',
        model,
        rawText,
      };
    }
    return {
      blocks: [
        {
          bbox: [0, 0, 0, 0],
          original: '',
          translated: fallbackText,
          bboxValid: false,
        },
      ],
      validOverlay: false,
      fallbackReason: '当前视觉模型未返回坐标 JSON，已自动切换为译文卡片展示',
      model,
      rawText,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(removeTrailingCommas(jsonCandidate));
  } catch {
    return {
      blocks: [
        {
          bbox: [0, 0, 0, 0],
          original: '',
          translated: stripped.trim(),
          bboxValid: false,
        },
      ],
      validOverlay: false,
      fallbackReason: '视觉模型返回的 JSON 格式无法解析，已自动切换为译文卡片展示',
      model,
      rawText,
    };
  }

  const rawBlocks: unknown[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { blocks?: unknown[] }).blocks)
      ? (parsed as { blocks: unknown[] }).blocks
      : [];

  const blocks: ImageTextBlock[] = [];
  const pendingArrays: PendingArrayBlock[] = [];

  for (const entry of rawBlocks) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const translated = String(rec.translated ?? rec.translation ?? rec.text ?? '').trim();
    const original = String(rec.original ?? rec.source ?? '').trim();
    if (!translated && !original) continue;

    const orientation =
      rec.orientation === 'horizontal' || rec.orientation === 'vertical'
        ? rec.orientation
        : undefined;

    let bbox: [number, number, number, number] = [0, 0, 0, 0];
    let bboxValid = false;

    const directNamed = extractNamedCoords(rec);
    const nestedObj =
      !directNamed &&
      [rec.bbox, rec.box, rec.rect].find(
        (candidate) =>
          candidate && typeof candidate === 'object' && !Array.isArray(candidate),
      );
    const namedCoords =
      directNamed ??
      (nestedObj
        ? extractNamedCoords(nestedObj as Record<string, unknown>)
        : null);

    if (namedCoords) {
      const normalized = normalizeBoxEdges(
        namedCoords[0],
        namedCoords[1],
        namedCoords[2],
        namedCoords[3],
        imageWidth,
        imageHeight,
      );
      bbox = normalized.bbox;
      bboxValid = normalized.bboxValid;
    } else {
      const arrayCandidate: {
        arr: unknown[];
        key: 'bbox' | 'box_2d' | 'box';
      } | null = Array.isArray(rec.bbox)
        ? { arr: rec.bbox, key: 'bbox' }
        : Array.isArray(rec.box_2d)
          ? { arr: rec.box_2d, key: 'box_2d' }
          : Array.isArray(rec.box)
            ? { arr: rec.box, key: 'box' }
            : null;

      if (arrayCandidate && arrayCandidate.arr.length === 4) {
        const nums = arrayCandidate.arr.map((n) => Number(n));
        if (nums.every((n) => Number.isFinite(n))) {
          pendingArrays.push({
            blockIndex: blocks.length,
            nums: [nums[0]!, nums[1]!, nums[2]!, nums[3]!],
            key: arrayCandidate.key,
            orientation,
            original,
            translated: translated || original,
          });
        }
      }
    }

    blocks.push({
      bbox,
      original,
      translated: translated || original,
      bboxValid,
      ...(orientation ? { orientation } : {}),
    });
  }

  if (pendingArrays.length > 0) {
    const axisOrder = detectArrayAxisOrder(pendingArrays, imageWidth, imageHeight);
    for (const item of pendingArrays) {
      const [n0, n1, n2, n3] = item.nums;
      const normalized =
        axisOrder === 'xy'
          ? normalizeBoxEdges(n0, n1, n2, n3, imageWidth, imageHeight)
          : normalizeBoxEdges(n1, n0, n3, n2, imageWidth, imageHeight);
      const targetBlock = blocks[item.blockIndex];
      if (targetBlock) {
        targetBlock.bbox = normalized.bbox;
        targetBlock.bboxValid = normalized.bboxValid;
      }
    }
  }

  if (blocks.length === 0) {
    return {
      blocks: [],
      validOverlay: false,
      fallbackReason: '图片中未检测到需要翻译的文字',
      model,
      rawText,
    };
  }

  const validBlocks = blocks.filter((b) => b.bboxValid);
  const validRatio = validBlocks.length / blocks.length;

  if (validRatio < 0.7) {
    return {
      blocks,
      validOverlay: false,
      fallbackReason: '部分区域缺少有效定位坐标，已自动切换为译文卡片展示',
      model,
      rawText,
    };
  }

  // Reject degenerate full-canvas box when multiple text blocks exist
  if (validBlocks.length > 1) {
    const hasHugeBox = validBlocks.some((b) => {
      const areaRatio = ((b.bbox[2] - b.bbox[0]) * (b.bbox[3] - b.bbox[1])) / 1_000_000;
      return areaRatio > 0.92;
    });
    if (hasHugeBox) {
      return {
        blocks,
        validOverlay: false,
        fallbackReason: '检测到覆盖整张图片的异常定位框，已自动切换为译文卡片展示',
        model,
        rawText,
      };
    }

    let overlapPairs = 0;
    let totalPairs = 0;
    for (let i = 0; i < validBlocks.length; i++) {
      for (let j = i + 1; j < validBlocks.length; j++) {
        totalPairs++;
        if (computeIoU(validBlocks[i]!.bbox, validBlocks[j]!.bbox) > 0.65) {
          overlapPairs++;
        }
      }
    }
    if (totalPairs > 0 && overlapPairs / totalPairs > 0.4) {
      return {
        blocks,
        validOverlay: false,
        fallbackReason: '文字定位框重叠度过高，已自动切换为译文卡片展示',
        model,
        rawText,
      };
    }
  }

  return {
    blocks,
    validOverlay: true,
    model,
    rawText,
  };
}
