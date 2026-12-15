// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { extractTranslatableElements } from '../entrypoints/content/dom/extractor';
import {
  buildRichNodes,
  extractRichText,
  stripInlineMarkup,
} from '../entrypoints/content/dom/inline-markup';
import {
  PAGE_CSS,
  applyDisplaySettings,
  removeAllTranslations,
  renderTranslation,
  syncAllDisplayModes,
} from '../entrypoints/content/dom/renderer';

describe('inline markup extraction & reconstruction', () => {
  beforeEach(() => {
    removeAllTranslations();
    document.body.innerHTML = '';
  });

  it('keeps pure text slot-free while serializing rich inline elements cleanly', () => {
    const plainP = document.createElement('p');
    plainP.textContent = 'Simple plain paragraph.';
    const plainRes = extractRichText(plainP, {
      isIgnored: () => false,
      isHidden: () => false,
    });
    expect(plainRes.slots).toHaveLength(0);
    expect(plainRes.serializedText).toBe('Simple plain paragraph.');

    const richP = document.createElement('p');
    richP.innerHTML =
      'Run <code>pip install</code> and read <a href="/docs"><strong>official</strong> docs</a><br>after setup.<span style="display:none">hidden</span>';
    const richRes = extractRichText(richP, {
      isIgnored: () => false,
      isHidden: (el) => (el as HTMLElement).style?.display === 'none',
    });

    expect(richRes.plainText).toBe(
      'Run pip install and read official docs after setup.',
    );
    expect(richRes.proseText).toBe('Run and read official docs after setup.');
    expect(richRes.serializedText).toBe(
      'Run <x0/> and read <t1><t2>official</t2> docs</t1><x3/>after setup.',
    );
    expect(richRes.slots.map((s) => `${s.id}:${s.kind}:${s.node.tagName}`)).toEqual([
      '0:placeholder:CODE',
      '1:wrapper:A',
      '2:wrapper:STRONG',
      '3:placeholder:BR',
    ]);
    expect(stripInlineMarkup(richRes.serializedText)).toBe(
      'Run  and read official docsafter setup.',
    );
  });

  it('skips pure-code paragraphs while keeping sentences with inline code', () => {
    document.body.innerHTML = `
      <main>
        <p><code>const value = computeHash(input);</code></p>
        <p>Call <code>useEffect</code> after component mount.</p>
      </main>
    `;

    const items = extractTranslatableElements(document.body, 'zh-CN');
    expect(items).toHaveLength(1);
    expect(items[0]?.text).toBe('Call useEffect after component mount.');
    expect(items[0]?.serializedText).toBe(
      'Call <x0/> after component mount.',
    );
  });

  it('never uses font-size: 0 CSS hack and performs lossless pure-text in-place replacement', () => {
    expect(PAGE_CSS).not.toMatch(/font-size:\s*0(?:\s|;|!|$)/);
    expect(PAGE_CSS).not.toMatch(/line-height:\s*0(?:\s|;|!|$)/);
    expect(PAGE_CSS).toContain(':root[data-kt-mode="bilingual"][data-kt-style="quote"]');

    document.body.innerHTML = `<li class="nav-item">  Original Bullet Item  </li>`;
    const li = document.querySelector('li')!;
    const textNode = li.firstChild as Text;

    applyDisplaySettings('translated-only', 'quote');
    renderTranslation(li, {
      mode: 'translated-only',
      state: 'done',
      text: '已翻译列表项',
      slots: [],
    });

    expect(li.firstChild).toBe(textNode);
    expect(textNode.nodeValue).toBe('  已翻译列表项  ');
    expect(li.querySelector('kt-trans')).toBeNull();

    syncAllDisplayModes('original', 'quote');
    expect(textNode.nodeValue).toBe('  Original Bullet Item  ');

    syncAllDisplayModes('bilingual', 'quote');
    expect(textNode.nodeValue).toBe('  Original Bullet Item  ');
    expect(li.querySelector(':scope > kt-trans')?.textContent).toBe('已翻译列表项');

    removeAllTranslations();
    expect(textNode.nodeValue).toBe('  Original Bullet Item  ');
    expect(li.querySelector('kt-trans')).toBeNull();
  });

  it('preserves live <a> and <code> DOM identity in translated-only mode and supports full round-trip switching', () => {
    document.body.innerHTML = `
      <p id="target">Run <code>pip install</code> and read <a id="doc-link" href="/docs">docs</a>.</p>
    `;

    const items = extractTranslatableElements(document.body, 'zh-CN');
    expect(items).toHaveLength(1);
    const item = items[0]!;
    const p = item.element;
    const origCode = p.querySelector('code')!;
    const origLink = p.querySelector('a')!;

    applyDisplaySettings('translated-only', 'subtle');
    renderTranslation(p, {
      mode: 'translated-only',
      state: 'done',
      text: '运行 <x0/> 并阅读<t1>文档</t1>。',
      slots: item.slots,
    });

    // Live DOM identity & attributes preserved in-place
    expect(p.querySelector('code')).toBe(origCode);
    expect(p.querySelector('a')).toBe(origLink);
    expect(origCode.textContent).toBe('pip install');
    expect(origLink.getAttribute('href')).toBe('/docs');
    expect(origLink.textContent).toBe('文档');
    expect(p.textContent).toBe('运行 pip install 并阅读文档。');

    // Switch to bilingual -> restores English original inside <p> and clones rich nodes into <kt-trans>
    syncAllDisplayModes('bilingual', 'subtle');
    expect(origLink.textContent).toBe('docs');
    expect(p.childNodes[0]?.nodeValue).toBe('Run ');
    const ktTrans = p.querySelector(':scope > kt-trans')!;
    expect(ktTrans).toBeTruthy();
    const clonedLink = ktTrans.querySelector('a')!;
    expect(clonedLink).not.toBe(origLink);
    expect(clonedLink.hasAttribute('id')).toBe(false);
    expect(clonedLink.getAttribute('href')).toBe('/docs');
    expect(clonedLink.textContent).toBe('文档');
    expect(ktTrans.querySelector('code')?.textContent).toBe('pip install');

    // Switch to original -> original intact, <kt-trans> hidden by CSS
    syncAllDisplayModes('original', 'subtle');
    expect(origLink.textContent).toBe('docs');

    // Switch back to translated-only -> live nodes updated cleanly again
    syncAllDisplayModes('translated-only', 'subtle');
    expect(p.querySelector('a')).toBe(origLink);
    expect(origLink.textContent).toBe('文档');

    // Remove all -> 100% original DOM restored
    removeAllTranslations();
    expect(origLink.textContent).toBe('docs');
    expect(p.querySelector('kt-trans')).toBeNull();
    expect(p.textContent?.trim()).toBe('Run pip install and read docs.');
  });

  it('handles malformed LLM tags and preserves omitted non-BR placeholders gracefully', () => {
    const p = document.createElement('p');
    p.innerHTML = 'Execute <code>npm test</code> via <a href="/cli">CLI</a>.';
    const rich = extractRichText(p, {
      isIgnored: () => false,
      isHidden: () => false,
    });

    const nodes = buildRichNodes(
      '通过 <t1>命令行 <t99>工具</t99> 执行测试。',
      rich.slots,
      'live',
    );
    const container = document.createElement('div');
    nodes.forEach((n) => container.appendChild(n));

    expect(container.textContent).not.toContain('<t');
    expect(container.textContent).not.toContain('<x');
    expect(container.querySelector('a')?.textContent).toBe('命令行 工具 执行测试。');
    expect(container.querySelector('code')?.textContent).toBe('npm test');
  });

  it('ignores translationStyle in translated-only/original modes, cleans loading nodes, and refreshes stale styles', () => {
    document.getElementById('kt-page-styles')?.remove();
    const staleStyle = document.createElement('style');
    staleStyle.id = 'kt-page-styles';
    staleStyle.textContent = '/* stale css */';
    document.head.appendChild(staleStyle);

    document.body.innerHTML = `<p>Loading paragraph</p>`;
    const p = document.querySelector('p')!;

    applyDisplaySettings('bilingual', 'quote');
    expect(staleStyle.textContent).toBe(PAGE_CSS);
    expect(document.documentElement.dataset.ktStyle).toBe('quote');

    renderTranslation(p, {
      mode: 'bilingual',
      state: 'loading',
      text: '翻译中…',
      slots: [],
    });
    expect(p.querySelector(':scope > kt-trans')).toBeTruthy();

    syncAllDisplayModes('translated-only', 'quote');
    expect(document.documentElement.dataset.ktMode).toBe('translated-only');
    expect(document.documentElement.dataset.ktStyle).toBeUndefined();
    expect(p.querySelector(':scope > kt-trans')).toBeNull();
    expect(p.textContent).toBe('Loading paragraph');

    syncAllDisplayModes('bilingual', 'quote');
    expect(document.documentElement.dataset.ktStyle).toBe('quote');
    expect(p.querySelector(':scope > kt-trans')).toBeTruthy();

    applyDisplaySettings('original', 'quote');
    expect(document.documentElement.dataset.ktStyle).toBeUndefined();
  });

  it('preserves outer decorative icons in buttons during in-place translated-only replacement and restores losslessly', () => {
    document.body.innerHTML = `<button id="cta" type="button">Try ChatGPT <svg class="arrow"><path d="M0 0"/></svg></button>`;
    const items = extractTranslatableElements(document.body, 'zh-CN');
    expect(items).toHaveLength(1);
    const item = items[0]!;
    const btn = item.element;
    const svg = btn.querySelector('svg')!;

    expect(item.text).toBe('Try ChatGPT');
    expect(item.serializedText).toBe('Try ChatGPT');
    expect(item.slots).toEqual([]);

    applyDisplaySettings('translated-only', 'subtle');
    renderTranslation(btn, {
      mode: 'translated-only',
      state: 'done',
      text: '试用 ChatGPT',
      slots: item.slots,
    });

    expect(btn.querySelector('svg')).toBe(svg);
    expect(btn.lastElementChild).toBe(svg);
    expect(btn.firstChild?.nodeType).toBe(3);
    expect(btn.firstChild?.nodeValue).toBe('试用 ChatGPT ');

    removeAllTranslations();
    expect(btn.querySelector('svg')).toBe(svg);
    expect(btn.firstChild?.nodeValue).toBe('Try ChatGPT ');
  });
});
