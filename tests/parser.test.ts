import { describe, expect, it } from 'vitest';
import {
  computeImageContentRect,
  computeViewportCropGeometry,
  fitFontSize,
  isVerticalTextBox,
} from '../entrypoints/content/image/color-sampler';
import {
  StreamingBatchParser,
  parseImageTranslationResponse,
  stripThinkTags,
} from '../src/lib/llm/parser';

describe('StreamingBatchParser', () => {
  it('parses segmented stream across arbitrary chunk boundaries', () => {
    const parser = new StreamingBatchParser([0, 1, 2]);
    const chunks = [
      '<<<',
      '0>>>\n第一段',
      '翻译完成。\n\n<<',
      '<1>>>\n第二段',
      '继续流式输出<<<2>>>\n第三段',
    ];

    const emitted: Array<{ index: number; text: string; done: boolean }> = [];
    for (const chunk of chunks) {
      emitted.push(...parser.push(chunk));
    }
    const done = parser.finish();
    emitted.push(...done.events);

    expect(done.missingIndices).toEqual([]);
    expect(done.results.get(0)).toBe('第一段翻译完成。');
    expect(done.results.get(1)).toBe('第二段继续流式输出');
    expect(done.results.get(2)).toBe('第三段');
    expect(emitted.some((e) => e.index === 0 && e.done)).toBe(true);
    expect(emitted.some((e) => e.index === 2 && e.done)).toBe(true);
  });

  it('strips leading <think> block before markers', () => {
    const parser = new StreamingBatchParser([0]);
    parser.push('<think>internal reasoning</think>\n<<<0>>>\n你好世界');
    const done = parser.finish();
    expect(done.missingIndices).toEqual([]);
    expect(done.results.get(0)).toBe('你好世界');
  });

  it('recovers single-item output when model omits <<<0>>> marker', () => {
    const parser = new StreamingBatchParser([0]);
    parser.push('这是单段直接译文');
    const done = parser.finish();
    expect(done.missingIndices).toEqual([]);
    expect(done.results.get(0)).toBe('这是单段直接译文');
  });

  it('reports missing indices when model drops a segment', () => {
    const parser = new StreamingBatchParser([0, 1, 2]);
    parser.push('<<<0>>>\n译文零\n<<<2>>>\n译文二');
    const done = parser.finish();
    expect(done.results.get(0)).toBe('译文零');
    expect(done.results.get(2)).toBe('译文二');
    expect(done.missingIndices).toEqual([1]);
  });

  it('strips think tags cleanly', () => {
    expect(stripThinkTags('<think>abc</think>hello')).toBe('hello');
  });
});

describe('parseImageTranslationResponse', () => {
  it('parses fenced JSON with 0..1000 bbox coordinates and enables overlay', () => {
    const raw = `\`\`\`json
{
  "blocks": [
    {"bbox": [100, 120, 200, 480], "original": "Hello", "translated": "你好"},
    {"bbox": [300, 150, 420, 620], "original": "World", "translated": "世界",}
  ]
}
\`\`\``;
    const res = parseImageTranslationResponse(raw, 'gpt-4o');
    expect(res.validOverlay).toBe(true);
    expect(res.blocks).toHaveLength(2);
    expect(res.blocks[0]?.bbox).toEqual([100, 120, 200, 480]);
    expect(res.blocks[1]?.translated).toBe('世界');
  });

  it('normalizes 0..1 normalized coordinates into 0..1000 scale', () => {
    const raw = JSON.stringify({
      blocks: [{ bbox: [0.1, 0.2, 0.3, 0.8], original: 'API', translated: '接口' }],
    });
    const res = parseImageTranslationResponse(raw, 'qwen-vl');
    expect(res.validOverlay).toBe(true);
    expect(res.blocks[0]?.bbox).toEqual([100, 200, 300, 800]);
  });

  it('falls back to card mode when bboxes are missing or invalid', () => {
    const raw = JSON.stringify({
      blocks: [
        { bbox: [0, 0, 0, 0], original: 'Text A', translated: '文本 A' },
        { original: 'Text B', translated: '文本 B' },
      ],
    });
    const res = parseImageTranslationResponse(raw, 'weak-vision');
    expect(res.validOverlay).toBe(false);
    expect(res.fallbackReason).toBeTruthy();
    expect(res.blocks).toHaveLength(2);
  });

  it('falls back to card mode when model outputs plain text instead of JSON', () => {
    const res = parseImageTranslationResponse('图片中的文字翻译：欢迎使用', 'plain-vlm');
    expect(res.validOverlay).toBe(false);
    expect(res.blocks).toHaveLength(1);
    expect(res.blocks[0]?.translated).toContain('欢迎使用');
  });

  it('falls back when boxes heavily overlap', () => {
    const raw = JSON.stringify({
      blocks: [
        { bbox: [100, 100, 500, 500], original: 'A', translated: '甲' },
        { bbox: [110, 110, 490, 490], original: 'B', translated: '乙' },
      ],
    });
    const res = parseImageTranslationResponse(raw, 'overlap-vlm');
    expect(res.validOverlay).toBe(false);
  });

  it('parses explicit named xmin/ymin/xmax/ymax and orientation fields', () => {
    const raw = JSON.stringify({
      blocks: [
        {
          xmin: 120,
          ymin: 770,
          xmax: 960,
          ymax: 910,
          orientation: 'horizontal',
          original: '文民統制上の課題あった',
          translated: '文民统制方面存在问题',
        },
        {
          xmin: 20,
          ymin: 180,
          xmax: 95,
          ymax: 820,
          orientation: 'vertical',
          original: '小泉防衛大臣',
          translated: '小泉防卫大臣',
        },
      ],
    });
    const res = parseImageTranslationResponse(raw, 'gpt-5-mini');
    expect(res.validOverlay).toBe(true);
    expect(res.blocks[0]?.bbox).toEqual([770, 120, 910, 960]);
    expect(res.blocks[0]?.orientation).toBe('horizontal');
    expect(res.blocks[1]?.bbox).toEqual([180, 20, 820, 95]);
    expect(res.blocks[1]?.orientation).toBe('vertical');
  });

  it('parses size-based {x, y, width, height} object coordinates', () => {
    const raw = JSON.stringify({
      blocks: [
        {
          bbox: { x: 100, y: 750, width: 800, height: 150 },
          original: 'Headline text',
          translated: '新闻标题',
        },
      ],
    });
    const res = parseImageTranslationResponse(raw, 'custom-vlm');
    expect(res.validOverlay).toBe(true);
    expect(res.blocks[0]?.bbox).toEqual([750, 100, 900, 900]);
  });

  it('rescales pixel coordinates > 1000 against image dimensions', () => {
    const raw = JSON.stringify({
      blocks: [
        {
          xmin: 160,
          ymin: 540,
          xmax: 1120,
          ymax: 684,
          original: 'News ticker',
          translated: '新闻字幕',
        },
      ],
    });
    const res = parseImageTranslationResponse(raw, 'pixel-vlm', {
      imageWidth: 1280,
      imageHeight: 720,
    });
    expect(res.validOverlay).toBe(true);
    expect(res.blocks[0]?.bbox).toEqual([750, 125, 950, 875]);
  });

  it('auto-corrects transposed [xmin, ymin, xmax, ymax] arrays on 16:9 thumbnails', () => {
    const singleBannerRaw = JSON.stringify({
      blocks: [
        {
          bbox: [130, 770, 950, 910],
          original: '文民統制上の課題あった',
          translated: '文民统制方面存在问题',
        },
      ],
    });
    const singleRes = parseImageTranslationResponse(singleBannerRaw, 'xyxy-vlm', {
      imageWidth: 1280,
      imageHeight: 720,
    });
    expect(singleRes.validOverlay).toBe(true);
    expect(singleRes.blocks[0]?.bbox).toEqual([770, 130, 910, 950]);

    const mixedRaw = JSON.stringify({
      blocks: [
        {
          bbox: [130, 770, 950, 910],
          orientation: 'horizontal',
          original: '文民統制上の課題あった',
          translated: '文民统制方面存在问题',
        },
        {
          bbox: [20, 180, 95, 820],
          orientation: 'vertical',
          original: '小泉防衛大臣',
          translated: '小泉防卫大臣',
        },
      ],
    });
    const mixedRes = parseImageTranslationResponse(mixedRaw, 'xyxy-vlm', {
      imageWidth: 1280,
      imageHeight: 720,
    });
    expect(mixedRes.validOverlay).toBe(true);
    expect(mixedRes.blocks[0]?.bbox).toEqual([770, 130, 910, 950]);
    expect(mixedRes.blocks[1]?.bbox).toEqual([180, 20, 820, 95]);
  });
});

describe('image geometry & typography helpers', () => {
  it('computes content rect for object-fit cover and contain accurately', () => {
    // 4:3 image inside 16:9 container with object-fit: cover crops top & bottom equally
    const coverRect = computeImageContentRect(
      { width: 320, height: 180 },
      800,
      600,
      'cover',
      '50% 50%',
    );
    expect(coverRect.width).toBeCloseTo(320);
    expect(coverRect.height).toBeCloseTo(240);
    expect(coverRect.left).toBeCloseTo(0);
    expect(coverRect.top).toBeCloseTo(-30);

    // 16:9 image inside 4:3 container with object-fit: contain letterboxes top & bottom
    const containRect = computeImageContentRect(
      { width: 400, height: 300 },
      1280,
      720,
      'contain',
      '50% 50%',
    );
    expect(containRect.width).toBeCloseTo(400);
    expect(containRect.height).toBeCloseTo(225);
    expect(containRect.left).toBeCloseTo(0);
    expect(containRect.top).toBeCloseTo(37.5);
  });

  it('fits font sizes cleanly and detects vertical CJK text boxes', () => {
    const bigBannerSize = fitFontSize('文民统制方面存在问题', 360, 48);
    expect(bigBannerSize).toBeGreaterThanOrEqual(24);
    expect(bigBannerSize).toBeLessThanOrEqual(44);

    expect(
      isVerticalTextBox(
        {
          bbox: [180, 20, 820, 95],
          original: '小泉防衛大臣',
          translated: '小泉防卫大臣',
          bboxValid: true,
        },
        36,
        160,
      ),
    ).toBe(true);

    expect(
      isVerticalTextBox(
        {
          bbox: [770, 130, 910, 950],
          original: 'News',
          translated: '新闻',
          bboxValid: true,
          orientation: 'horizontal',
        },
        300,
        40,
      ),
    ).toBe(false);

    const cardTitleSize = fitFontSize('如何逃出我主人（主人）的手掌心', 165, 115);
    const usableW = 165 - 10;
    const usableH = 115 - 8;
    const charsPerLine = Math.max(1, Math.floor(usableW / (cardTitleSize * 1.08)));
    const effectivePerLine = Math.max(1, charsPerLine - (charsPerLine >= 3 ? 0.65 : 0.25));
    const estimatedLines = Math.ceil(14 / effectivePerLine);
    expect(estimatedLines).toBeGreaterThanOrEqual(3);
    expect(estimatedLines * cardTitleSize * 1.24).toBeLessThanOrEqual(usableH);
  });

  it('computes DPR-aware viewport crop geometry and preserves partially scrolled bbox alignment', () => {
    // Fully visible lightbox at DPR = 1.5 (1200x800 viewport -> 1800x1200 screenshot)
    const full = computeViewportCropGeometry(
      { left: 200, top: 100, width: 600, height: 400 },
      { left: 0, top: 0, width: 600, height: 400 },
      { width: 1200, height: 800 },
      { width: 1800, height: 1200 },
      1280,
    );
    expect(full).toEqual({
      sx: 300,
      sy: 150,
      sw: 900,
      sh: 600,
      dx: 0,
      dy: 0,
      dw: 900,
      dh: 600,
      canvasWidth: 900,
      canvasHeight: 600,
    });

    // Partially scrolled off top (top 25% outside viewport): dy preserves 0..1000 alignment
    const partial = computeViewportCropGeometry(
      { left: 100, top: -50, width: 400, height: 200 },
      { left: 0, top: 0, width: 400, height: 200 },
      { width: 1000, height: 800 },
      { width: 1000, height: 800 },
      1280,
    );
    expect(partial).not.toBeNull();
    expect(partial?.sx).toBe(100);
    expect(partial?.sy).toBe(0);
    expect(partial?.sw).toBe(400);
    expect(partial?.sh).toBe(150);
    expect(partial?.canvasWidth).toBe(400);
    expect(partial?.canvasHeight).toBe(200);
    expect(partial?.dy).toBeCloseTo(50, 4);
    expect(partial?.dh).toBeCloseTo(150, 4);

    // Completely off-screen image returns null
    const offscreen = computeViewportCropGeometry(
      { left: 100, top: 900, width: 400, height: 200 },
      { left: 0, top: 0, width: 400, height: 200 },
      { width: 1000, height: 800 },
      { width: 1000, height: 800 },
      1280,
    );
    expect(offscreen).toBeNull();
  });
});
