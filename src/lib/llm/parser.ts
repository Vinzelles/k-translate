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
): ImageTranslateResult {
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

  for (const entry of rawBlocks) {
    if (!entry || typeof entry !== 'object') continue;
    const rec = entry as Record<string, unknown>;
    const translated = String(rec.translated ?? rec.translation ?? rec.text ?? '').trim();
    const original = String(rec.original ?? rec.source ?? '').trim();
    if (!translated && !original) continue;

    const rawBbox = Array.isArray(rec.bbox)
      ? rec.bbox
      : Array.isArray(rec.box_2d)
        ? rec.box_2d
        : null;

    let bbox: [number, number, number, number] = [0, 0, 0, 0];
    let bboxValid = false;

    if (rawBbox && rawBbox.length === 4) {
      const nums = rawBbox.map((n) => Number(n));
      if (nums.every((n) => Number.isFinite(n))) {
        const maxVal = Math.max(...nums);
        const minVal = Math.min(...nums);
        const scaled =
          minVal >= 0 && maxVal <= 1 && maxVal > 0
            ? nums.map((n) => Math.round(n * 1000))
            : nums.map((n) => Math.round(n));

        const ymin = clamp(scaled[0]!, 0, 1000);
        const xmin = clamp(scaled[1]!, 0, 1000);
        const ymax = clamp(scaled[2]!, 0, 1000);
        const xmax = clamp(scaled[3]!, 0, 1000);

        if (ymax - ymin >= 6 && xmax - xmin >= 6) {
          bbox = [ymin, xmin, ymax, xmax];
          bboxValid = true;
        }
      }
    }

    blocks.push({
      bbox,
      original,
      translated: translated || original,
      bboxValid,
    });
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
