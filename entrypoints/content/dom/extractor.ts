const BLOCK_TAGS = new Set([
  'P',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'LI',
  'BLOCKQUOTE',
  'TD',
  'TH',
  'FIGCAPTION',
  'DT',
  'DD',
  'SUMMARY',
  'CAPTION',
  'LEGEND',
]);

const CONTAINER_TAGS = new Set([
  'DIV',
  'ARTICLE',
  'SECTION',
  'MAIN',
  'HEADER',
  'FOOTER',
  'ASIDE',
  'SPAN',
]);

const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'TEMPLATE',
  'TEXTAREA',
  'INPUT',
  'SELECT',
  'OPTION',
  'CODE',
  'PRE',
  'KBD',
  'SAMP',
  'VAR',
  'SVG',
  'MATH',
  'CANVAS',
  'VIDEO',
  'AUDIO',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'BUTTON',
  'KT-TRANS',
]);

export function isIgnoredElement(el: Element): boolean {
  if (SKIP_TAGS.has(el.tagName)) return true;
  if (el.getAttribute('translate') === 'no') return true;
  if (el.classList.contains('notranslate')) return true;
  if (el.hasAttribute('data-kt-ignore')) return true;
  const ce = el.getAttribute('contenteditable');
  if (ce !== null && ce !== 'false') return true;
  if (el.getAttribute('aria-hidden') === 'true') return true;
  return false;
}

function isElementVisible(el: HTMLElement): boolean {
  if (el.hidden) return false;
  if (typeof getComputedStyle === 'function') {
    const style = getComputedStyle(el);
    if (style.display === 'none' || style.visibility === 'hidden') return false;
  }
  return true;
}

export function extractCleanText(el: Element): string {
  const parts: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === 3) {
      parts.push(node.nodeValue ?? '');
      return;
    }
    if (node.nodeType !== 1) return;
    const child = node as Element;
    if (child.tagName === 'KT-TRANS') return;
    if (child.tagName === 'BR') {
      parts.push(' ');
      return;
    }
    if (SKIP_TAGS.has(child.tagName)) return;
    if (child.getAttribute('translate') === 'no' || child.classList.contains('notranslate')) {
      parts.push(child.textContent ?? '');
      return;
    }
    for (let i = 0; i < child.childNodes.length; i++) {
      walk(child.childNodes[i]!);
    }
  };
  walk(el);
  return parts.join('').replace(/\s+/g, ' ').trim();
}

export function shouldTranslateText(text: string, targetLang: string): boolean {
  const clean = text.trim();
  if (clean.length < 2) return false;

  // Skip pure URLs, emails, numbers, punctuation
  if (/^https?:\/\/\S+$/i.test(clean)) return false;
  if (/^[\w.+-]+@[\w.-]+\.[a-z]{2,}$/i.test(clean)) return false;
  if (/^[\d\s.,:%+\-*/=()[\]{}<>!?@#$^&|~`'"\\/_]+$/.test(clean)) return false;

  const letterOrCjk = clean.replace(/[\d\s\p{P}\p{S}]/gu, '');
  if (letterOrCjk.length < 2) return false;

  const hanCount = (clean.match(/\p{Script=Han}/gu) ?? []).length;
  const latinCount = (clean.match(/[A-Za-z]/g) ?? []).length;
  const kanaCount = (clean.match(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu) ?? []).length;
  const hangulCount = (clean.match(/\p{Script=Hangul}/gu) ?? []).length;

  const totalChars = Math.max(1, letterOrCjk.length);

  if (targetLang === 'zh-CN' || targetLang === 'zh-TW') {
    if (hanCount / totalChars > 0.55 && kanaCount === 0) return false;
  } else if (targetLang === 'en') {
    if (latinCount / totalChars > 0.8) return false;
  } else if (targetLang === 'ja') {
    if ((kanaCount + hanCount) / totalChars > 0.7 && kanaCount > 0) return false;
  } else if (targetLang === 'ko') {
    if (hangulCount / totalChars > 0.6) return false;
  }

  return true;
}

function hasDirectText(el: Element): boolean {
  for (let i = 0; i < el.childNodes.length; i++) {
    const child = el.childNodes[i]!;
    if (child.nodeType === 3 && (child.nodeValue ?? '').trim().length >= 2) {
      return true;
    }
  }
  return false;
}

function hasNestedBlockCandidate(el: Element): boolean {
  for (let i = 0; i < el.children.length; i++) {
    const child = el.children[i]!;
    if (BLOCK_TAGS.has(child.tagName)) return true;
    if (child.tagName === 'DIV' || child.tagName === 'SECTION' || child.tagName === 'ARTICLE') {
      if (hasDirectText(child) || hasNestedBlockCandidate(child)) {
        return true;
      }
    }
  }
  return false;
}

export function extractTranslatableElements(
  root: ParentNode,
  targetLang: string,
): Array<{ element: HTMLElement; text: string }> {
  const results: Array<{ element: HTMLElement; text: string }> = [];
  const seen = new Set<HTMLElement>();

  const visit = (node: Element) => {
    if (isIgnoredElement(node)) return;
    if (node instanceof HTMLElement && !isElementVisible(node)) return;

    const tag = node.tagName;
    const isDirectBlock = BLOCK_TAGS.has(tag);
    const isLeafContainer =
      CONTAINER_TAGS.has(tag) && hasDirectText(node) && !hasNestedBlockCandidate(node);

    if ((isDirectBlock || isLeafContainer) && node instanceof HTMLElement) {
      // Do not nest translation inside an already chosen translatable ancestor
      if (!seen.has(node)) {
        const text = extractCleanText(node);
        if (shouldTranslateText(text, targetLang)) {
          seen.add(node);
          results.push({ element: node, text });
          return;
        }
      }
    }

    for (let i = 0; i < node.children.length; i++) {
      visit(node.children[i]!);
    }
  };

  if (root instanceof Element) {
    visit(root);
  } else {
    for (let i = 0; i < root.children.length; i++) {
      visit(root.children[i]!);
    }
  }

  return results;
}
