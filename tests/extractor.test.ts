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
  renderTranslation,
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

  it('translates visible navbar links while never leaking hidden dropdown menus', () => {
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
    const modelsItem = items.find((i) => i.text === 'Models');
    expect(modelsItem?.element.tagName).toBe('A');
    expect(texts).toContain('Models');
    expect(texts).toContain('More');
    expect(texts).toContain(
      'Hugging Face is way more fun with friends and colleagues!',
    );
    expect(texts).not.toContain('Website');
    expect(texts).not.toContain('Tasks');
    expect(texts).not.toContain('HuggingChat');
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

  it('preserves article headers, avoids swallowing buttons into headings, and unwraps single text links', () => {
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
    expect(texts).toContain('Copy');
    expect(
      texts.some((t) => t.includes('Quantized Model Overview') && t.includes('Copy')),
    ).toBe(false);

    const unwrappedItem = items.find((i) => i.text === 'How Transformers Work');
    expect(unwrappedItem?.element.tagName).toBe('A');
    const copyItem = items.find((i) => i.text === 'Copy');
    expect(copyItem?.element.tagName).toBe('BUTTON');
  });

  it('extracts OpenAI Docs style navbars, tabs, sidebars, pagination, labels, and text buttons while skipping shortcuts and closed dialogs', () => {
    document.body.innerHTML = `
      <header>
        <nav>
          <ul>
            <li><a href="/home">Home</a></li>
            <li><a href="/docs">Docs</a></li>
          </ul>
          <button type="button">Try ChatGPT <svg><path d="M0 0"/></svg></button>
          <div><span>Ctrl K</span></div>
        </nav>
        <div role="tablist">
          <a role="tab" href="/overview">Overview</a>
          <a role="tab" href="/features">Features</a>
        </div>
      </header>
      <aside>
        <nav>
          <div>Get started</div>
          <a href="/quickstart">Quickstart</a>
          <a href="/prompting">Prompting</a>
        </nav>
      </aside>
      <main>
        <label>Target Audience</label>
        <nav>
          <a href="/prev">Previous</a>
          <a href="/next">Next</a>
        </nav>
        <button type="button">Ask AI</button>
      </main>
      <dialog>Closed modal text</dialog>
      <dialog open>Open modal confirmation</dialog>
    `;

    const items = extractTranslatableElements(document.body, 'zh-CN');
    const texts = items.map((i) => i.text);

    expect(texts).toContain('Home');
    expect(texts).toContain('Docs');
    expect(texts).toContain('Try ChatGPT');
    expect(texts).toContain('Overview');
    expect(texts).toContain('Features');
    expect(texts).toContain('Get started');
    expect(texts).toContain('Quickstart');
    expect(texts).toContain('Prompting');
    expect(texts).toContain('Target Audience');
    expect(texts).toContain('Previous');
    expect(texts).toContain('Next');
    expect(texts).toContain('Ask AI');
    expect(texts).toContain('Open modal confirmation');

    expect(texts).not.toContain('Ctrl K');
    expect(texts).not.toContain('Closed modal text');
  });

  it('extracts media-only icon div buttons, 1-char prefix divs, and inline prose divs while keeping link lists separate', () => {
    removeAllTranslations();
    document.body.innerHTML = `
      <main>
        <button id="ask-btn" type="button"><div class="icon"><svg><circle/></svg></div> Ask AI</button>
        <div id="guide-div">A <a href="/guide">complete guide</a>.</div>
        <div id="prose-div"><span>Welcome to </span><strong>OpenAI</strong><span> docs</span></div>
        <div id="link-list"><a href="/home">Home</a><a href="/docs">Docs</a></div>
      </main>
    `;

    const items = extractTranslatableElements(document.body, 'zh-CN');
    const askItem = items.find((i) => i.text === 'Ask AI');
    expect(askItem?.element.id).toBe('ask-btn');
    expect(askItem?.slots).toEqual([]);

    const btn = document.getElementById('ask-btn')!;
    const iconDiv = btn.querySelector('.icon')!;
    applyDisplaySettings('translated-only', 'subtle');
    renderTranslation(btn, {
      mode: 'translated-only',
      state: 'done',
      text: '询问 AI',
      slots: askItem!.slots,
    });
    expect(btn.querySelector('.icon')).toBe(iconDiv);
    expect(btn.textContent?.trim()).toBe('询问 AI');
    removeAllTranslations();

    const guideItem = items.find((i) => i.text === 'A complete guide.');
    expect(guideItem?.element.id).toBe('guide-div');
    expect(guideItem?.serializedText).toBe('A <t0>complete guide</t0>.');

    const proseItem = items.find((i) => i.text === 'Welcome to OpenAI docs');
    expect(proseItem?.element.id).toBe('prose-div');
    expect(proseItem?.serializedText).toBe('Welcome to <t0>OpenAI</t0> docs');

    expect(items.some((i) => i.text === 'Home')).toBe(true);
    expect(items.some((i) => i.text === 'Docs')).toBe(true);
    expect(items.some((i) => i.text === 'HomeDocs')).toBe(false);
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
