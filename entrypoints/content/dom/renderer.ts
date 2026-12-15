import type { DisplayMode, TranslationStyle } from '../../../src/lib/storage';

const STYLE_ELEMENT_ID = 'kt-page-styles';

const PAGE_CSS = `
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

/* 4 Translation Styles */
:root[data-kt-style="subtle"] kt-trans {
  opacity: 0.84;
}

:root[data-kt-style="underline"] kt-trans {
  border-bottom: 1.5px dashed rgba(99, 102, 241, 0.55);
  padding-bottom: 2px;
}

:root[data-kt-style="quote"] kt-trans {
  border-left: 3px solid #6366f1;
  padding-left: 0.65em;
  opacity: 0.92;
}

:root[data-kt-style="highlight"] kt-trans {
  background: rgba(99, 102, 241, 0.08);
  border-radius: 4px;
  padding: 0.25em 0.5em;
}

/* 3 Display Modes */
:root[data-kt-mode="original"] kt-trans {
  display: none !important;
}

:root[data-kt-mode="translated-only"] [data-kt-trans-ready="1"] {
  font-size: 0 !important;
  line-height: 0 !important;
}

:root[data-kt-mode="translated-only"] [data-kt-trans-ready="1"] > :not(kt-trans):not(svg):not(img) {
  display: none !important;
}

:root[data-kt-mode="translated-only"] [data-kt-trans-ready="1"] > kt-trans {
  margin-top: 0 !important;
  margin-bottom: 0 !important;
  margin-left: 0 !important;
  font-size: var(--kt-orig-font-size, 15px) !important;
  line-height: var(--kt-orig-line-height, 1.6) !important;
  font-weight: var(--kt-orig-font-weight, 400) !important;
  opacity: 1 !important;
}
`;

const BLOCK_WRAPPER_PARENT_RE =
  /^(H[1-6]|P|LI|BLOCKQUOTE|FIGCAPTION|TD|TH|DT|DD|SUMMARY|CAPTION|LEGEND)$/;

export function ensurePageStyles(): void {
  if (document.getElementById(STYLE_ELEMENT_ID)) return;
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
  document.documentElement.dataset.ktStyle = translationStyle;
}

export function createOrUpdateTranslationNode(
  target: HTMLElement,
  options: {
    state: 'loading' | 'streaming' | 'done' | 'error';
    text: string;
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
  node.textContent = options.text;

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

export function removeTranslationNode(target: HTMLElement): void {
  const node = target.querySelector(':scope > kt-trans');
  node?.remove();
  delete target.dataset.ktHasTrans;
  delete target.dataset.ktTransReady;
}

export function removeAllTranslations(): void {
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
