// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  extractCleanText,
  extractTranslatableElements,
  shouldTranslateText,
} from '../entrypoints/content/dom/extractor';

describe('DOM extractor', () => {
  it('filters noise and same-language text', () => {
    expect(shouldTranslateText('Hello world, welcome to Chrome.', 'zh-CN')).toBe(true);
    expect(shouldTranslateText('https://example.com/docs', 'zh-CN')).toBe(false);
    expect(shouldTranslateText('12345.67%', 'zh-CN')).toBe(false);
    expect(shouldTranslateText('这是一段纯中文段落，不需要翻译。', 'zh-CN')).toBe(false);
    expect(shouldTranslateText('English sentence here.', 'en')).toBe(false);
  });

  it('extracts semantic blocks and skips code/notranslate/kt-trans', () => {
    document.body.innerHTML = `
      <main>
        <h1>Building Reliable Extensions</h1>
        <p>This paragraph contains a <a href="#doc">documentation link</a> inside it.<kt-trans>已有译文</kt-trans></p>
        <pre><code>const x = "do not translate code";</code></pre>
        <p class="notranslate">Keep this brand phrase verbatim</p>
        <p>这段已经是中文说明，应该自动跳过。</p>
        <div class="card-caption">Leaf container text directly inside div</div>
      </main>
    `;

    const items = extractTranslatableElements(document.body, 'zh-CN');
    const texts = items.map((i) => i.text);

    expect(texts).toContain('Building Reliable Extensions');
    expect(texts).toContain(
      'This paragraph contains a documentation link inside it.',
    );
    expect(texts).toContain('Leaf container text directly inside div');
    expect(texts.some((t) => t.includes('do not translate code'))).toBe(false);
    expect(texts.some((t) => t.includes('Keep this brand phrase verbatim'))).toBe(false);
    expect(texts.some((t) => t.includes('已有译文'))).toBe(false);
    expect(texts.some((t) => t.includes('这段已经是中文说明'))).toBe(false);
  });

  it('extractCleanText preserves inline elements and skips kt-trans', () => {
    const p = document.createElement('p');
    p.innerHTML = 'Read <strong>carefully</strong> before running.<kt-trans>译文</kt-trans>';
    expect(extractCleanText(p)).toBe('Read carefully before running.');
  });
});
