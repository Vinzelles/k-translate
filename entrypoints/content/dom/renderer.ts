import type { DisplayMode, TranslationStyle } from '../../../src/lib/storage';
import {
  buildRichNodes,
  stripInlineMarkup,
  type InlineSlot,
} from './inline-markup';

const STYLE_ELEMENT_ID = 'kt-page-styles';

export const PAGE_CSS = `
kt-trans {
  display: block;
  margin-top: 0.38em;
  margin-bottom: 0.15em;
  font-size: max(12px, calc(var(--kt-orig-font-size, 1em) * 0.94));
  line-height: var(--kt-orig-line-height, 1.6);
  font-weight: 400;
  letter-spacing: normal;
  word-break: break-word;
  white-space: pre-wrap;
  transition: opacity 0.16s ease;
}

kt-trans a {
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
}

kt-trans code,
kt-trans kbd,
kt-trans samp {
  font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
  font-size: 0.9em;
  padding: 0.1em 0.3em;
  border-radius: 3px;
  background: rgba(148, 163, 184, 0.18);
}

kt-trans[data-kt-inline="1"] {
  display: inline;
  margin-top: 0;
  margin-bottom: 0;
  margin-left: 0.35em;
  white-space: inherit;
}

kt-trans[data-kt-flex-break="1"] {
  flex-basis: 100%;
  width: 100%;
}

kt-trans[data-kt-grid-span="1"] {
  grid-column: 1 / -1;
}

kt-trans[data-kt-state="loading"] {
  opacity: 0.65;
  font-style: italic;
}

kt-trans[data-kt-state="error"] {
  color: #dc2626 !important;
  cursor: pointer;
  font-size: 12px;
  text-decoration: underline dotted;
}

/* 4 Bilingual Translation Styles (scoped strictly to bilingual mode) */
:root[data-kt-mode="bilingual"][data-kt-style="subtle"] kt-trans {
  opacity: 0.84;
}

:root[data-kt-mode="bilingual"][data-kt-style="underline"] kt-trans {
  border-bottom: 1.5px dashed rgba(99, 102, 241, 0.55);
  padding-bottom: 2px;
}

:root[data-kt-mode="bilingual"][data-kt-style="quote"] kt-trans {
  border-left: 3px solid #6366f1;
  padding-left: 0.65em;
  opacity: 0.92;
}

:root[data-kt-mode="bilingual"][data-kt-style="highlight"] kt-trans {
  background: rgba(99, 102, 241, 0.08);
  border-radius: 4px;
  padding: 0.25em 0.5em;
}

/* Display Modes */
:root[data-kt-mode="original"] kt-trans {
  display: none !important;
}

:root[data-kt-mode="translated-only"] kt-trans:not([data-kt-state="error"]) {
  display: none !important;
}
`;

const BLOCK_WRAPPER_PARENT_RE =
  /^(H[1-6]|P|LI|BLOCKQUOTE|FIGCAPTION|TD|TH|DT|DD|SUMMARY|CAPTION|LEGEND)$/;

type TranslationState = 'loading' | 'streaming' | 'done' | 'error';

type InPlaceSnapshot =
  | {
      kind: 'pure-text';
      textNodes: Array<{ node: Text; originalValue: string }>;
    }
  | {
      kind: 'rich';
      targetChildren: ChildNode[];
      wrapperChildren: Array<{ node: Element; children: ChildNode[] }>;
    };

interface RenderedRecord {
  state: TranslationState;
  translatedText: string;
  slots: InlineSlot[];
  onRetry?: () => void;
  inPlaceApplied: boolean;
  snapshot?: InPlaceSnapshot;
}

const renderedRecords = new Map<HTMLElement, RenderedRecord>();

export function ensurePageStyles(): void {
  const existing = document.getElementById(STYLE_ELEMENT_ID);
  if (existing) {
    if (existing.textContent !== PAGE_CSS) {
      existing.textContent = PAGE_CSS;
    }
    return;
  }
  const style = document.createElement('style');
  style.id = STYLE_ELEMENT_ID;
  style.textContent = PAGE_CSS;
  (document.head || document.documentElement).appendChild(style);
}

export function applyDisplaySettings(
  mode: DisplayMode,
  translationStyle: TranslationStyle,
): void {
  ensurePageStyles();
  document.documentElement.dataset.ktMode = mode;
  if (mode === 'bilingual') {
    document.documentElement.dataset.ktStyle = translationStyle;
  } else {
    delete document.documentElement.dataset.ktStyle;
  }
}

const EDGE_DECORATIVE_MEDIA_TAGS = new Set(['SVG', 'IMG', 'PICTURE']);

function isEdgeDecorativeNode(node: Node): boolean {
  if (node.nodeType !== 1) return false;
  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  if (EDGE_DECORATIVE_MEDIA_TAGS.has(tag)) return true;
  if (tag !== 'DIV' && tag !== 'SPAN') return false;
  if ((el.textContent ?? '').trim().length > 0) return false;
  let hasMedia = false;
  const check = (parent: Element): boolean => {
    for (let i = 0; i < parent.children.length; i++) {
      const c = parent.children[i]!;
      const cTag = c.tagName.toUpperCase();
      if (EDGE_DECORATIVE_MEDIA_TAGS.has(cTag)) {
        hasMedia = true;
        continue;
      }
      if (cTag === 'DIV' || cTag === 'SPAN') {
        if (!check(c)) return false;
        continue;
      }
      return false;
    }
    return true;
  };
  return check(el) && hasMedia;
}

function isPureTextTarget(target: HTMLElement, slots: InlineSlot[]): boolean {
  if (slots.length > 0) return false;
  let hasNonEmptyText = false;
  for (let i = 0; i < target.childNodes.length; i++) {
    const child = target.childNodes[i]!;
    if (child.nodeName === 'KT-TRANS') continue;
    if (isEdgeDecorativeNode(child)) {
      continue;
    }
    if (child.nodeType !== 3) return false;
    if ((child.nodeValue ?? '').trim().length > 0) {
      hasNonEmptyText = true;
    }
  }
  return hasNonEmptyText;
}

function applyInPlace(target: HTMLElement, record: RenderedRecord): void {
  if (isPureTextTarget(target, record.slots)) {
    if (!record.snapshot) {
      const textNodes: Array<{ node: Text; originalValue: string }> = [];
      for (let i = 0; i < target.childNodes.length; i++) {
        const child = target.childNodes[i]!;
        if (child.nodeType === 3) {
          textNodes.push({
            node: child as Text,
            originalValue: child.nodeValue ?? '',
          });
        }
      }
      record.snapshot = { kind: 'pure-text', textNodes };
    }

    if (record.snapshot.kind !== 'pure-text') return;
    const clean = stripInlineMarkup(record.translatedText).trim();
    let replacedFirst = false;
    for (const entry of record.snapshot.textNodes) {
      if (!replacedFirst && entry.originalValue.trim().length > 0) {
        const leading = entry.originalValue.match(/^\s*/)?.[0] ?? '';
        const trailing = entry.originalValue.match(/\s*$/)?.[0] ?? '';
        entry.node.nodeValue = `${leading}${clean}${trailing}`;
        replacedFirst = true;
      } else {
        entry.node.nodeValue = '';
      }
    }
    record.inPlaceApplied = true;
    return;
  }

  if (record.state !== 'done') return;

  if (!record.snapshot) {
    const targetChildren = Array.from(target.childNodes).filter(
      (n) => n.nodeName !== 'KT-TRANS',
    );
    const wrapperChildren = record.slots
      .filter((s) => s.kind === 'wrapper')
      .map((s) => ({
        node: s.node,
        children: Array.from(s.node.childNodes),
      }));
    record.snapshot = { kind: 'rich', targetChildren, wrapperChildren };
  }

  const nextNodes = buildRichNodes(record.translatedText, record.slots, 'live');
  const ktTrans = target.querySelector(':scope > kt-trans');

  const existing = Array.from(target.childNodes);
  for (const child of existing) {
    if (child !== ktTrans) {
      child.remove();
    }
  }

  for (const node of nextNodes) {
    if (ktTrans) {
      target.insertBefore(node, ktTrans);
    } else {
      target.appendChild(node);
    }
  }

  record.inPlaceApplied = true;
}

function restoreInPlace(target: HTMLElement, record: RenderedRecord): void {
  if (!record.inPlaceApplied || !record.snapshot) return;

  if (record.snapshot.kind === 'pure-text') {
    for (const entry of record.snapshot.textNodes) {
      entry.node.nodeValue = entry.originalValue;
    }
    record.inPlaceApplied = false;
    return;
  }

  for (const wrapper of record.snapshot.wrapperChildren) {
    while (wrapper.node.firstChild) {
      wrapper.node.firstChild.remove();
    }
    for (const child of wrapper.children) {
      wrapper.node.appendChild(child);
    }
  }

  const ktTrans = target.querySelector(':scope > kt-trans');
  const current = Array.from(target.childNodes);
  for (const child of current) {
    if (child !== ktTrans) {
      child.remove();
    }
  }

  for (const child of record.snapshot.targetChildren) {
    if (ktTrans) {
      target.insertBefore(child, ktTrans);
    } else {
      target.appendChild(child);
    }
  }

  record.inPlaceApplied = false;
}

export function createOrUpdateTranslationNode(
  target: HTMLElement,
  options: {
    state: TranslationState;
    text: string;
    richNodes?: Node[];
    onRetry?: () => void;
  },
): HTMLElement {
  ensurePageStyles();
  let node = target.querySelector(':scope > kt-trans') as HTMLElement | null;

  if (!node) {
    const computed = getComputedStyle(target);
    node = document.createElement('kt-trans');
    node.setAttribute('translate', 'no');
    node.style.setProperty('--kt-orig-font-size', computed.fontSize || '15px');
    node.style.setProperty(
      '--kt-orig-line-height',
      computed.lineHeight && computed.lineHeight !== 'normal'
        ? computed.lineHeight
        : '1.6',
    );
    node.style.setProperty(
      '--kt-orig-font-weight',
      computed.fontWeight || '400',
    );

    if (
      (computed.display === 'flex' || computed.display === 'inline-flex') &&
      computed.flexDirection.startsWith('row')
    ) {
      if (computed.flexWrap === 'nowrap') {
        node.dataset.ktInline = '1';
      } else {
        node.dataset.ktFlexBreak = '1';
      }
    } else if (
      computed.display === 'grid' ||
      computed.display === 'inline-grid'
    ) {
      node.dataset.ktGridSpan = '1';
    } else if (
      computed.whiteSpace === 'nowrap' ||
      ((computed.display === 'inline' || computed.display === 'inline-block') &&
        !(
          target.tagName === 'A' &&
          target.parentElement &&
          BLOCK_WRAPPER_PARENT_RE.test(target.parentElement.tagName)
        ))
    ) {
      node.dataset.ktInline = '1';
    }

    target.dataset.ktHasTrans = '1';
    target.appendChild(node);
  }

  node.dataset.ktState = options.state;
  if (options.richNodes && options.richNodes.length > 0) {
    while (node.firstChild) {
      node.firstChild.remove();
    }
    for (const child of options.richNodes) {
      node.appendChild(child);
    }
  } else {
    node.textContent = options.text;
  }

  if (
    (options.state === 'streaming' || options.state === 'done') &&
    options.text.trim().length > 0
  ) {
    target.dataset.ktTransReady = '1';
  } else {
    delete target.dataset.ktTransReady;
  }

  if (options.state === 'error' && options.onRetry) {
    node.onclick = (e) => {
      e.preventDefault();
      e.stopPropagation();
      options.onRetry?.();
    };
  } else {
    node.onclick = null;
  }

  return node;
}

function applyRecordToTarget(
  target: HTMLElement,
  record: RenderedRecord,
  mode: DisplayMode,
): void {
  if (mode === 'translated-only') {
    if (record.state === 'error') {
      restoreInPlace(target, record);
      createOrUpdateTranslationNode(target, {
        state: 'error',
        text: stripInlineMarkup(record.translatedText),
        onRetry: record.onRetry,
      });
      return;
    }

    const ktNode = target.querySelector(':scope > kt-trans');
    if (ktNode) {
      ktNode.remove();
      delete target.dataset.ktHasTrans;
      delete target.dataset.ktTransReady;
    }

    const clean = stripInlineMarkup(record.translatedText);
    const canStreamPure =
      record.state === 'streaming' &&
      isPureTextTarget(target, record.slots) &&
      clean.trim().length > 0;

    if (record.state === 'done' || canStreamPure) {
      applyInPlace(target, record);
    }
    // Loading or rich streaming: leave original DOM untouched
    return;
  }

  if (mode === 'original') {
    restoreInPlace(target, record);
    return;
  }

  // mode === 'bilingual'
  restoreInPlace(target, record);
  const clean = stripInlineMarkup(record.translatedText);
  const richNodes =
    record.state === 'done' && record.slots.length > 0
      ? buildRichNodes(record.translatedText, record.slots, 'clone')
      : undefined;

  createOrUpdateTranslationNode(target, {
    state: record.state,
    text: clean,
    richNodes,
    onRetry: record.onRetry,
  });
}

export function renderTranslation(
  target: HTMLElement,
  options: {
    mode: DisplayMode;
    state: TranslationState;
    text: string;
    slots?: InlineSlot[];
    onRetry?: () => void;
  },
): void {
  ensurePageStyles();
  const prev = renderedRecords.get(target);
  const record: RenderedRecord = prev ?? {
    state: options.state,
    translatedText: options.text,
    slots: options.slots ?? [],
    onRetry: options.onRetry,
    inPlaceApplied: false,
  };

  record.state = options.state;
  record.translatedText = options.text;
  if (options.slots !== undefined) {
    record.slots = options.slots;
  }
  record.onRetry = options.onRetry;
  renderedRecords.set(target, record);

  applyRecordToTarget(target, record, options.mode);
}

export function syncAllDisplayModes(
  mode: DisplayMode,
  translationStyle: TranslationStyle,
): void {
  applyDisplaySettings(mode, translationStyle);
  for (const [target, record] of renderedRecords) {
    if (!target.isConnected) {
      renderedRecords.delete(target);
      continue;
    }
    applyRecordToTarget(target, record, mode);
  }
}

export function removeTranslationNode(target: HTMLElement): void {
  const record = renderedRecords.get(target);
  if (record) {
    restoreInPlace(target, record);
    renderedRecords.delete(target);
  }
  const node = target.querySelector(':scope > kt-trans');
  node?.remove();
  delete target.dataset.ktHasTrans;
  delete target.dataset.ktTransReady;
}

export function removeAllTranslations(): void {
  for (const [target, record] of renderedRecords) {
    if (target.isConnected) {
      restoreInPlace(target, record);
    }
  }
  renderedRecords.clear();

  const nodes = document.querySelectorAll('kt-trans');
  nodes.forEach((n) => n.remove());
  const hosts = document.querySelectorAll(
    '[data-kt-has-trans], [data-kt-trans-ready]',
  );
  hosts.forEach((el) => {
    if (el instanceof HTMLElement) {
      delete el.dataset.ktHasTrans;
      delete el.dataset.ktTransReady;
    }
  });
  delete document.documentElement.dataset.ktMode;
  delete document.documentElement.dataset.ktStyle;
}
