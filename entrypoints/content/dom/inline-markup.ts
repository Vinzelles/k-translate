export interface InlineSlot {
  id: number;
  kind: 'placeholder' | 'wrapper';
  node: Element;
  originalChildren?: ChildNode[];
}

export interface RichTextExtraction {
  plainText: string;
  proseText: string;
  serializedText: string;
  slots: InlineSlot[];
}

export interface ExtractRichTextOptions {
  isIgnored: (node: Element) => boolean;
  isHidden: (node: Element) => boolean;
}

const MAX_INLINE_SLOTS = 12;

const DECORATIVE_MEDIA_TAGS = new Set(['SVG', 'IMG', 'PICTURE']);

const PLACEHOLDER_TAGS = new Set([
  'CODE',
  'KBD',
  'SAMP',
  'VAR',
  'SVG',
  'IMG',
  'PICTURE',
  'MATH',
  'BR',
  'WBR',
]);

const TEXT_CARRYING_PLACEHOLDERS = new Set([
  'CODE',
  'KBD',
  'SAMP',
  'VAR',
]);

const WRAPPER_TAGS = new Set([
  'A',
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
  'DFN',
]);

function isStyledSpan(el: Element): boolean {
  if (el.tagName !== 'SPAN') return false;
  if (el.hasAttribute('class') || el.hasAttribute('style')) return true;
  for (let i = 0; i < el.attributes.length; i++) {
    if (el.attributes[i]!.name.startsWith('data-')) return true;
  }
  return false;
}

function isMediaOnlyElement(el: Element): boolean {
  const tag = el.tagName.toUpperCase();
  if (DECORATIVE_MEDIA_TAGS.has(tag)) return true;
  if (tag !== 'DIV' && tag !== 'SPAN') return false;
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

function isPlaceholderElement(el: Element): boolean {
  const tag = el.tagName.toUpperCase();
  if (PLACEHOLDER_TAGS.has(tag)) return true;
  if (isMediaOnlyElement(el)) return true;
  if (el.getAttribute('translate') === 'no') return true;
  if (el.classList.contains('notranslate')) return true;
  return false;
}

function isWrapperElement(el: Element): boolean {
  return WRAPPER_TAGS.has(el.tagName.toUpperCase()) || isStyledSpan(el);
}

function hasOnlyEdgeDecorativeMedia(
  el: Element,
  options: ExtractRichTextOptions,
): boolean {
  let hasMedia = false;
  let seenText = false;
  let seenMediaAfterText = false;

  for (let i = 0; i < el.childNodes.length; i++) {
    const node = el.childNodes[i]!;
    if (node.nodeType === 3) {
      if ((node.nodeValue ?? '').trim().length > 0) {
        if (seenMediaAfterText) return false;
        seenText = true;
      }
      continue;
    }
    if (node.nodeType !== 1) continue;
    const child = node as Element;
    const tag = child.tagName.toUpperCase();
    if (tag === 'KT-TRANS') continue;
    if (options.isHidden(child)) continue;
    if (!isMediaOnlyElement(child)) return false;
    hasMedia = true;
    if (seenText) {
      seenMediaAfterText = true;
    }
  }

  return hasMedia;
}

export function extractRichText(
  el: Element,
  options: ExtractRichTextOptions,
): RichTextExtraction {
  if (hasOnlyEdgeDecorativeMedia(el, options)) {
    const textParts: string[] = [];
    for (let i = 0; i < el.childNodes.length; i++) {
      const node = el.childNodes[i]!;
      if (node.nodeType === 3) {
        textParts.push(node.nodeValue ?? '');
      }
    }
    const clean = textParts.join('').replace(/\s+/g, ' ').trim();
    return {
      plainText: clean,
      proseText: clean,
      serializedText: clean,
      slots: [],
    };
  }

  const plainParts: string[] = [];
  const proseParts: string[] = [];
  const serializedParts: string[] = [];
  const slots: InlineSlot[] = [];

  const walkChildren = (parent: Node) => {
    for (let i = 0; i < parent.childNodes.length; i++) {
      const node = parent.childNodes[i]!;
      if (node.nodeType === 3) {
        const val = node.nodeValue ?? '';
        plainParts.push(val);
        proseParts.push(val);
        serializedParts.push(val);
        continue;
      }
      if (node.nodeType !== 1) continue;
      const child = node as Element;
      if (child.tagName === 'KT-TRANS') continue;
      if (options.isHidden(child)) continue;

      if (child.tagName === 'BR') {
        plainParts.push(' ');
        proseParts.push(' ');
        if (slots.length < MAX_INLINE_SLOTS) {
          const id = slots.length;
          slots.push({ id, kind: 'placeholder', node: child });
          serializedParts.push(`<x${id}/>`);
        } else {
          serializedParts.push(' ');
        }
        continue;
      }

      if (isPlaceholderElement(child)) {
        const carryText =
          TEXT_CARRYING_PLACEHOLDERS.has(child.tagName) ||
          child.getAttribute('translate') === 'no' ||
          child.classList.contains('notranslate');
        if (carryText) {
          plainParts.push(child.textContent ?? '');
        }
        if (slots.length < MAX_INLINE_SLOTS) {
          const id = slots.length;
          slots.push({ id, kind: 'placeholder', node: child });
          serializedParts.push(`<x${id}/>`);
        }
        continue;
      }

      if (options.isIgnored(child)) continue;

      if (isWrapperElement(child) && slots.length < MAX_INLINE_SLOTS) {
        const id = slots.length;
        slots.push({ id, kind: 'wrapper', node: child });
        serializedParts.push(`<t${id}>`);
        walkChildren(child);
        serializedParts.push(`</t${id}>`);
        continue;
      }

      walkChildren(child);
    }
  };

  walkChildren(el);

  const normalize = (parts: string[]) =>
    parts.join('').replace(/\s+/g, ' ').trim();

  const plainText = normalize(plainParts);
  const proseText = normalize(proseParts);
  const serializedText =
    slots.length === 0 ? plainText : normalize(serializedParts);

  return {
    plainText,
    proseText,
    serializedText,
    slots,
  };
}

export function stripInlineMarkup(text: string): string {
  return text
    .replace(/<\/?t\d+>/gi, '')
    .replace(/<x\d+\s*\/?>/gi, '');
}

type MarkupNode =
  | { type: 'text'; text: string }
  | { type: 'placeholder'; id: number }
  | { type: 'wrapper'; id: number; children: MarkupNode[] };

const MARKUP_TAG_RE = /<\/?t\d+>|<x\d+\s*\/?>/gi;

export function parseTranslatedMarkup(
  translated: string,
  slotMap: Map<number, InlineSlot>,
): MarkupNode[] {
  const root: MarkupNode[] = [];
  const stack: Array<{ id: number; children: MarkupNode[] }> = [];

  const currentChildren = () =>
    stack.length > 0 ? stack[stack.length - 1]!.children : root;

  let lastIndex = 0;
  MARKUP_TAG_RE.lastIndex = 0;

  let match: RegExpExecArray | null;
  while ((match = MARKUP_TAG_RE.exec(translated)) !== null) {
    if (match.index > lastIndex) {
      currentChildren().push({
        type: 'text',
        text: translated.slice(lastIndex, match.index),
      });
    }
    lastIndex = match.index + match[0].length;
    const tag = match[0];

    const phMatch = tag.match(/^<x(\d+)\s*\/?>$/i);
    if (phMatch) {
      const id = Number.parseInt(phMatch[1]!, 10);
      const slot = slotMap.get(id);
      if (slot && slot.kind === 'placeholder') {
        currentChildren().push({ type: 'placeholder', id });
      }
      continue;
    }

    const openMatch = tag.match(/^<t(\d+)>$/i);
    if (openMatch) {
      const id = Number.parseInt(openMatch[1]!, 10);
      const slot = slotMap.get(id);
      if (slot && slot.kind === 'wrapper') {
        stack.push({ id, children: [] });
      }
      continue;
    }

    const closeMatch = tag.match(/^<\/t(\d+)>$/i);
    if (closeMatch) {
      const id = Number.parseInt(closeMatch[1]!, 10);
      const foundIdx = stack.findLastIndex((frame) => frame.id === id);
      if (foundIdx !== -1) {
        while (stack.length > foundIdx) {
          const popped = stack.pop()!;
          currentChildren().push({
            type: 'wrapper',
            id: popped.id,
            children: popped.children,
          });
        }
      }
    }
  }

  if (lastIndex < translated.length) {
    currentChildren().push({
      type: 'text',
      text: translated.slice(lastIndex),
    });
  }

  while (stack.length > 0) {
    const popped = stack.pop()!;
    currentChildren().push({
      type: 'wrapper',
      id: popped.id,
      children: popped.children,
    });
  }

  return root;
}

function stripIdsOnClone(el: Element): void {
  el.removeAttribute('id');
  const withId = el.querySelectorAll('[id]');
  for (let i = 0; i < withId.length; i++) {
    withId[i]!.removeAttribute('id');
  }
}

export function buildRichNodes(
  translated: string,
  slots: InlineSlot[],
  mode: 'clone' | 'live',
): Node[] {
  if (slots.length === 0) {
    const clean = stripInlineMarkup(translated);
    return clean ? [document.createTextNode(clean)] : [];
  }

  const slotMap = new Map<number, InlineSlot>(slots.map((s) => [s.id, s]));
  const parsedTree = parseTranslatedMarkup(translated, slotMap);
  const usedPlaceholders = new Set<number>();
  const usedWrappers = new Set<number>();

  const renderNodeList = (nodes: MarkupNode[]): Node[] => {
    const out: Node[] = [];
    for (const item of nodes) {
      if (item.type === 'text') {
        if (item.text) {
          out.push(document.createTextNode(item.text));
        }
        continue;
      }

      if (item.type === 'placeholder') {
        const slot = slotMap.get(item.id);
        if (!slot || slot.kind !== 'placeholder') continue;
        if (mode === 'live') {
          if (usedPlaceholders.has(item.id)) continue;
          usedPlaceholders.add(item.id);
          out.push(slot.node);
        } else {
          usedPlaceholders.add(item.id);
          const cloned = slot.node.cloneNode(
            slot.node.tagName !== 'BR',
          ) as Element;
          stripIdsOnClone(cloned);
          out.push(cloned);
        }
        continue;
      }

      const slot = slotMap.get(item.id);
      const childDomNodes = renderNodeList(item.children);
      if (
        !slot ||
        slot.kind !== 'wrapper' ||
        (mode === 'live' && usedWrappers.has(item.id))
      ) {
        out.push(...childDomNodes);
        continue;
      }

      usedWrappers.add(item.id);
      const wrapperEl =
        mode === 'live'
          ? slot.node
          : (() => {
              const cloned = slot.node.cloneNode(false) as Element;
              cloned.removeAttribute('id');
              return cloned;
            })();

      if (mode === 'live') {
        while (wrapperEl.firstChild) {
          wrapperEl.firstChild.remove();
        }
      }
      for (const child of childDomNodes) {
        wrapperEl.appendChild(child);
      }
      out.push(wrapperEl);
    }
    return out;
  };

  const result = renderNodeList(parsedTree);

  // Preserve any non-<br> placeholder (e.g. <code>, <svg>, <img>) omitted by weaker LLMs
  if (mode === 'live') {
    for (const slot of slots) {
      if (
        slot.kind === 'placeholder' &&
        slot.node.tagName !== 'BR' &&
        !usedPlaceholders.has(slot.id)
      ) {
        const last = result[result.length - 1];
        if (
          last &&
          last.nodeType === 3 &&
          last.nodeValue &&
          !/\s$/.test(last.nodeValue)
        ) {
          result.push(document.createTextNode(' '));
        }
        result.push(slot.node);
        usedPlaceholders.add(slot.id);
      }
    }
  }

  return result;
}
