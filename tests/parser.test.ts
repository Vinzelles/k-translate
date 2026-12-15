import { describe, expect, it } from 'vitest';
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
});
