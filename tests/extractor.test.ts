// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import {
  extractCleanText,
  extractTranslatableElements,
  shouldTranslateText,
} from '../entrypoints/content/dom/extractor';
import {
  applyDisplaySettings,
  createOrUpdateTranslationNode,
  removeAllTranslations,
  removeTranslationNode,
} from '../entrypoints/content/dom/renderer';

describe('DOM extractor', () => {
  it('filters noise, technical identifiers, and same-language text', () => {
    expect(shouldTranslateText('Hello world, welcome to Chrome.', 'zh-CN')).toBe(true);
    expect(shouldTranslateText('Introduction', 'zh-CN')).toBe(true);
    expect(shouldTranslateText('quantized', 'zh-CN')).toBe(true);
    expect(shouldTranslateText('OVERVIEW', 'zh-CN')).toBe(true);

    expect(shouldTranslateText('https://example.com/docs', 'zh-CN')).toBe(false);
    expect(shouldTranslateText('12345.67%', 'zh-CN')).toBe(false);
    expect(shouldTranslateText('这是一段纯中文段落，不需要翻译。', 'zh-CN')).toBe(false);
    expect(shouldTranslateText('English sentence here.', 'en')).toBe(false);

    expect(
      shouldTranslateText('MirkoCovizzi/Qwen3.8-27B-QUASAR-NVFP4-NInfer', 'zh-CN'),
    ).toBe(false);
    expect(shouldTranslateText('nvfp4', 'zh-CN')).toBe(false);
    expect(shouldTranslateText('qwen3.8', 'zh-CN')).toBe(false);
    expect(shouldTranslateText('NInfer', 'zh-CN')).toBe(false);
    expect(shouldTranslateText('arxiv:2608.13966', 'zh-CN')).toBe(false);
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

  it('skips Hugging Face style navbars and never leaks hidden dropdown menus', () => {
    document.body.innerHTML = `
      <header>
        <nav>
          <ul>
            <li><a href="/models">Models</a></li>
            <li>
              <button type="button">More</button>
              <div style="display: none">
                <ul>
                  <li>Website</li>
                  <li>Tasks</li>
                  <li>HuggingChat</li>
                </ul>
              </div>
            </li>
          </ul>
        </nav>
      </header>
      <main>
        <p>Hugging Face is way more fun with friends and colleagues!</p>
      </main>
    `;

    const items = extractTranslatableElements(document.body, 'zh-CN');
    const texts = items.map((i) => i.text);
    expect(texts).toEqual([
      'Hugging Face is way more fun with friends and colleagues!',
    ]);
  });

  it('excludes hidden descendants from extractCleanText and extractTranslatableElements', () => {
    document.body.innerHTML = `
      <main>
        <p>
          Visible introduction text
          <span style="display: none">Hidden display none</span>
          <span style="visibility: hidden">Hidden visibility</span>
          <span hidden>Hidden attribute</span>
          <span aria-hidden="true">Aria hidden</span>
          <span class="sr-only">Screen reader only</span>
        </p>
        <details>
          <summary>Model configuration details</summary>
          <p>Collapsed details body should stay hidden</p>
        </details>
      </main>
    `;

    const p = document.querySelector('p')!;
    expect(extractCleanText(p)).toBe('Visible introduction text');

    const items = extractTranslatableElements(document.body, 'zh-CN');
    const texts = items.map((i) => i.text);
    expect(texts).toContain('Visible introduction text');
    expect(texts).toContain('Model configuration details');
    expect(
      texts.some((t) => t.includes('Collapsed details body')),
    ).toBe(false);
  });

  it('preserves article headers, avoids swallowing buttons, and unwraps single text links', () => {
    document.body.innerHTML = `
      <article>
        <header>
          <h1>Article Title Inside Header</h1>
        </header>
        <h2><a href="/post">How Transformers Work</a></h2>
        <div class="title-row">
          <h1>
            <span>Quantized Model Overview</span>
            <button type="button">Copy</button>
            <button type="button">Like 19</button>
          </h1>
        </div>
      </article>
    `;

    const items = extractTranslatableElements(document.body, 'zh-CN');
    const texts = items.map((i) => i.text);

    expect(texts).toContain('Article Title Inside Header');
    expect(texts).toContain('How Transformers Work');
    expect(texts).toContain('Quantized Model Overview');
    expect(texts.some((t) => t.includes('Copy'))).toBe(false);
    expect(texts.some((t) => t.includes('Like 19'))).toBe(false);

    const unwrappedItem = items.find((i) => i.text === 'How Transformers Work');
    expect(unwrappedItem?.element.tagName).toBe('A');
  });

  it('extractCleanText preserves inline elements and skips kt-trans', () => {
    const p = document.createElement('p');
    p.innerHTML = 'Read <strong>carefully</strong> before running.<kt-trans>译文</kt-trans>';
    expect(extractCleanText(p)).toBe('Read carefully before running.');
  });
});

describe('DOM renderer', () => {
  it('manages data-kt-trans-ready, inline mode, font-weight, and removal cleanly', () => {
    removeAllTranslations();
    document.body.innerHTML = `
      <h1 style="font-weight: 700">Building Extensions</h1>
      <span style="display: inline-block; white-space: nowrap">Datasets</span>
    `;

    applyDisplaySettings('translated-only', 'subtle');
    const h1 = document.querySelector('h1')!;
    const span = document.querySelector('span')!;

    createOrUpdateTranslationNode(h1, { state: 'loading', text: '翻译中…' });
    expect(h1.dataset.ktHasTrans).toBe('1');
    expect(h1.dataset.ktTransReady).toBeUndefined();

    const h1Node = createOrUpdateTranslationNode(h1, {
      state: 'streaming',
      text: '构建扩展',
    });
    expect(h1.dataset.ktTransReady).toBe('1');
    expect(h1Node.style.getPropertyValue('--kt-orig-font-weight')).toBe('700');

    createOrUpdateTranslationNode(h1, { state: 'error', text: '翻译失败' });
    expect(h1.dataset.ktTransReady).toBeUndefined();

    createOrUpdateTranslationNode(h1, { state: 'done', text: '构建扩展' });
    expect(h1.dataset.ktTransReady).toBe('1');

    const spanNode = createOrUpdateTranslationNode(span, {
      state: 'done',
      text: '数据集',
    });
    expect(spanNode.dataset.ktInline).toBe('1');

    removeTranslationNode(h1);
    expect(h1.querySelector(':scope > kt-trans')).toBeNull();
    expect(h1.dataset.ktHasTrans).toBeUndefined();
    expect(h1.dataset.ktTransReady).toBeUndefined();

    removeAllTranslations();
    expect(span.querySelector(':scope > kt-trans')).toBeNull();
  });
});
