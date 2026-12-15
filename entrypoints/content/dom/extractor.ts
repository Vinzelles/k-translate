import { extractRichText, type InlineSlot } from './inline-markup';

export interface TranslatableItem {
  element: HTMLElement;
  text: string;
  serializedText: string;
  slots: InlineSlot[];
}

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
  'A',
  'BUTTON',
  'LABEL',
  'STRONG',
  'EM',
  'B',
  'I',
  'SMALL',
  'MARK',
  'ABBR',
  'TIME',
  'CITE',
  'Q',
  'DIALOG',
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
  'KT-TRANS',
]);

const SKIP_ROLES = new Set([
  'combobox',
  'listbox',
  'option',
  'search',
  'searchbox',
  'switch',
  'slider',
  'progressbar',
  'scrollbar',
]);

const STRUCTURAL_OR_WIDGET_TAGS = new Set([
  ...BLOCK_TAGS,
  'DIV',
  'SECTION',
  'ARTICLE',
  'MAIN',
  'ASIDE',
  'HEADER',
  'FOOTER',
  'NAV',
  'UL',
  'OL',
  'DL',
  'TABLE',
  'THEAD',
  'TBODY',
  'TR',
  'FORM',
  'FIGURE',
  'DETAILS',
  'DIALOG',
  'BUTTON',
  'INPUT',
  'SELECT',
  'TEXTAREA',
]);

const WIDGET_ROLES = new Set([
  'button',
  'menu',
  'menubar',
  'listbox',
  'dialog',
  'navigation',
]);

const VISUALLY_HIDDEN_CLASSES = [
  'sr-only',
  'visually-hidden',
  'screen-reader-text',
  'sr_only',
];

const MEDIA_OR_LINE_BREAK_TAGS = new Set([
  'SVG',
  'IMG',
  'PICTURE',
  'BR',
  'KT-TRANS',
]);

function detectRealLayout(): boolean {
  if (typeof document === 'undefined' || !document.body) return false;
  if (typeof document.body.getBoundingClientRect !== 'function') return false;
  const rect = document.body.getBoundingClientRect();
  return rect.width > 0;
}

export function isIgnoredElement(el: Element): boolean {
  if (SKIP_TAGS.has(el.tagName)) return true;
  if (el.getAttribute('translate') === 'no') return true;
  if (el.classList.contains('notranslate')) return true;
  if (el.hasAttribute('data-kt-ignore')) return true;
  if (el.hasAttribute('inert')) return true;
  const ce = el.getAttribute('contenteditable');
  if (ce !== null && ce !== 'false') return true;
  if (el.getAttribute('aria-hidden') === 'true') return true;
  const role = el.getAttribute('role')?.trim().toLowerCase();
  if (role && SKIP_ROLES.has(role)) return true;
  return false;
}

export function isElementHidden(el: Element, hasRealLayout: boolean): boolean {
  if (el instanceof HTMLElement && el.hidden) return true;
  if (el.hasAttribute('hidden') || el.hasAttribute('inert')) return true;
  if (el.getAttribute('aria-hidden') === 'true') return true;
  if (el.tagName === 'DIALOG' && !el.hasAttribute('open')) return true;

  const parent = el.parentElement;
  if (
    parent?.tagName === 'DETAILS' &&
    !(parent as HTMLDetailsElement).open &&
    el.tagName !== 'SUMMARY'
  ) {
    return true;
  }

  for (const cls of VISUALLY_HIDDEN_CLASSES) {
    if (el.classList.contains(cls)) return true;
  }

  if (typeof getComputedStyle === 'function') {
    const style = getComputedStyle(el);
    if (
      style.display === 'none' ||
      style.visibility === 'hidden' ||
      style.visibility === 'collapse' ||
      style.opacity === '0'
    ) {
      return true;
    }
    if (
      style.clip === 'rect(0px, 0px, 0px, 0px)' ||
      style.clip === 'rect(0, 0, 0, 0)'
    ) {
      return true;
    }
    if (
      style.clipPath &&
      /inset\(\s*(?:50%|100%)/.test(style.clipPath)
    ) {
      return true;
    }
    if (style.overflow === 'hidden') {
      const w = Number.parseFloat(style.width);
      const h = Number.parseFloat(style.height);
      if (
        Number.isFinite(w) &&
        Number.isFinite(h) &&
        style.width.endsWith('px') &&
        style.height.endsWith('px') &&
        w <= 1 &&
        h <= 1
      ) {
        return true;
      }
    }
    if (hasRealLayout && style.display !== 'contents') {
      const rect = el.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        return true;
      }
    }
  }

  return false;
}

export function extractCleanText(
  el: Element,
  hasRealLayout = detectRealLayout(),
): string {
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
    if (isElementHidden(child, hasRealLayout)) return;
    if (
      child.getAttribute('translate') === 'no' ||
      child.classList.contains('notranslate')
    ) {
      parts.push(child.textContent ?? '');
      return;
    }
    if (isIgnoredElement(child)) return;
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

  // Skip keyboard shortcut hints like Ctrl K, Cmd+K, Alt+T, Shift+P
  if (
    /^(?:Ctrl|Cmd|Command|Alt|Option|Shift|Meta|Esc|Enter|Tab)(?:\s*[+\s]\s*[A-Za-z0-9]{1,3})?$/i.test(
      clean,
    )
  ) {
    return false;
  }

  // Skip slash-delimited repo slugs / paths and colon-prefixed identifiers without spaces
  if (/^[\w.-]+(?:\/[\w.-]+)+$/.test(clean)) return false;
  if (/^[A-Za-z][\w.-]*:[\w./-]+$/.test(clean)) return false;

  // Skip single technical tokens without spaces (mixed alphanumeric, snake_case, dotted id, CamelCase)
  if (!/\s/.test(clean)) {
    if (/^(?=.*[A-Za-z])(?=.*\d)[A-Za-z0-9._-]+$/.test(clean)) return false;
    if (clean.includes('_')) return false;
    if (/^[A-Za-z_][\w-]*\.[A-Za-z0-9_.-]+$/.test(clean)) return false;
    if (/[a-z][A-Z]|[A-Z]{2,}[a-z]/.test(clean)) return false;
  }

  const letterOrCjk = clean.replace(/[\d\s\p{P}\p{S}]/gu, '');
  if (letterOrCjk.length < 2) return false;

  const hanCount = (clean.match(/\p{Script=Han}/gu) ?? []).length;
  const latinCount = (clean.match(/[A-Za-z]/g) ?? []).length;
  const kanaCount = (
    clean.match(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu) ?? []
  ).length;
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

const INLINE_PHRASING_TAGS = new Set([
  'SPAN',
  'STRONG',
  'B',
  'EM',
  'I',
  'U',
  'S',
  'DEL',
  'INS',
  'MARK',
  'SUP',
  'SUB',
  'SMALL',
  'ABBR',
  'TIME',
  'CITE',
  'Q',
  'A',
  'CODE',
  'KBD',
  'SAMP',
  'VAR',
]);

const DECORATIVE_MEDIA_TAGS = new Set(['SVG', 'IMG', 'PICTURE']);

function isMediaOnlyContainer(el: Element, hasRealLayout: boolean): boolean {
  const tag = el.tagName.toUpperCase();
  if (tag !== 'DIV' && tag !== 'SPAN') return false;
  if (isIgnoredElement(el) || isElementHidden(el, hasRealLayout)) return false;
  const role = el.getAttribute('role')?.trim().toLowerCase();
  if (role && (WIDGET_ROLES.has(role) || SKIP_ROLES.has(role))) return false;
  if ((el.textContent ?? '').trim().length > 0) return false;
  let hasMedia = false;
  const check = (node: Element): boolean => {
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i]!;
      const cTag = child.tagName.toUpperCase();
      if (DECORATIVE_MEDIA_TAGS.has(cTag)) {
        hasMedia = true;
        continue;
      }
      if (cTag === 'DIV' || cTag === 'SPAN') {
        if (!check(child)) return false;
        continue;
      }
      return false;
    }
    return true;
  };
  return check(el) && hasMedia;
}

function hasDirectText(el: Element): boolean {
  for (let i = 0; i < el.childNodes.length; i++) {
    const child = el.childNodes[i]!;
    if (child.nodeType === 3 && (child.nodeValue ?? '').trim().length >= 1) {
      return true;
    }
  }
  return false;
}

function hasSignificantDirectText(el: Element): boolean {
  return hasDirectText(el);
}

function hasNestedBlockOrWidget(el: Element, hasRealLayout: boolean): boolean {
  const walkChildren = (node: Element): boolean => {
    for (let i = 0; i < node.children.length; i++) {
      const child = node.children[i]!;
      if (child.tagName === 'KT-TRANS') continue;
      if (isElementHidden(child, hasRealLayout)) continue;
      if (isMediaOnlyContainer(child, hasRealLayout)) continue;
      if (STRUCTURAL_OR_WIDGET_TAGS.has(child.tagName)) return true;
      const role = child.getAttribute('role')?.trim().toLowerCase();
      if (role && (WIDGET_ROLES.has(role) || SKIP_ROLES.has(role))) return true;
      if (isIgnoredElement(child)) continue;
      if (walkChildren(child)) return true;
    }
    return false;
  };
  return walkChildren(el);
}

function isInlineProseContainer(el: Element, hasRealLayout: boolean): boolean {
  if (el.tagName !== 'DIV') return false;
  if (typeof getComputedStyle === 'function') {
    const display = getComputedStyle(el).display;
    if (display && display !== 'block' && display !== 'flow-root') {
      return false;
    }
  }
  let phrasingCount = 0;
  let linkCount = 0;
  for (let i = 0; i < el.children.length; i++) {
    const child = el.children[i]!;
    if (child.tagName === 'KT-TRANS') continue;
    if (isElementHidden(child, hasRealLayout)) continue;
    if (isMediaOnlyContainer(child, hasRealLayout)) continue;
    const tag = child.tagName.toUpperCase();
    if (!INLINE_PHRASING_TAGS.has(tag)) return false;
    if (tag === 'A') linkCount++;
    phrasingCount++;
  }
  if (phrasingCount < 2) return false;
  // Do not merge pure link lists (e.g. <div><a>Home</a><a>Docs</a></div>) into one string
  if (linkCount === phrasingCount && !hasDirectText(el)) return false;
  return true;
}

function unwrapSingleTextWrapper(
  el: HTMLElement,
  hasRealLayout: boolean,
): HTMLElement {
  let current: HTMLElement = el;
  for (let depth = 0; depth < 2; depth++) {
    if (hasSignificantDirectText(current)) break;
    const meaningfulChildren: Element[] = [];
    for (let i = 0; i < current.children.length; i++) {
      const child = current.children[i]!;
      if (MEDIA_OR_LINE_BREAK_TAGS.has(child.tagName.toUpperCase())) continue;
      if (isMediaOnlyContainer(child, hasRealLayout)) continue;
      if (isElementHidden(child, hasRealLayout)) continue;
      if (isIgnoredElement(child)) continue;
      meaningfulChildren.push(child);
    }
    if (meaningfulChildren.length !== 1) break;
    const only = meaningfulChildren[0]!;
    if (
      (only.tagName === 'A' || only.tagName === 'SPAN') &&
      only instanceof HTMLElement
    ) {
      current = only;
    } else {
      break;
    }
  }
  return current;
}

export function extractTranslatableElements(
  root: ParentNode,
  targetLang: string,
): TranslatableItem[] {
  const results: TranslatableItem[] = [];
  const seen = new Set<HTMLElement>();
  const hasRealLayout = detectRealLayout();

  const visit = (node: Element) => {
    if (isIgnoredElement(node)) return;
    if (isElementHidden(node, hasRealLayout)) return;

    const tag = node.tagName;
    const isDirectBlock =
      BLOCK_TAGS.has(tag) && !hasNestedBlockOrWidget(node, hasRealLayout);
    const isLeafContainer =
      CONTAINER_TAGS.has(tag) &&
      !hasNestedBlockOrWidget(node, hasRealLayout) &&
      (hasDirectText(node) || isInlineProseContainer(node, hasRealLayout));

    if ((isDirectBlock || isLeafContainer) && node instanceof HTMLElement) {
      const targetEl = unwrapSingleTextWrapper(node, hasRealLayout);
      if (!seen.has(node) && !seen.has(targetEl)) {
        const rich = extractRichText(targetEl, {
          isIgnored: isIgnoredElement,
          isHidden: (child) => isElementHidden(child, hasRealLayout),
        });
        if (shouldTranslateText(rich.proseText, targetLang)) {
          seen.add(node);
          seen.add(targetEl);
          results.push({
            element: targetEl,
            text: rich.plainText,
            serializedText: rich.serializedText,
            slots: rich.slots,
          });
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
