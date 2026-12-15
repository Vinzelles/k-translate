import {
  resolveEffectiveTemplateId,
  type PageContext,
  type TranslationTemplateId,
} from '../../../src/lib/llm/templates';
import {
  STREAM_PORT_NAME,
  type PortClientMessage,
  type PortServerMessage,
} from '../../../src/lib/messaging';
import {
  computeEffectiveBatchLimits,
  getActiveTextProfile,
  type DisplayMode,
  type Settings,
} from '../../../src/lib/storage';
import { extractTranslatableElements } from './extractor';
import { stripInlineMarkup, type InlineSlot } from './inline-markup';
import {
  applyDisplaySettings,
  removeAllTranslations,
  removeTranslationNode,
  renderTranslation,
  syncAllDisplayModes,
} from './renderer';

export interface TranslationProgress {
  active: boolean;
  total: number;
  translated: number;
  loading: number;
  failed: number;
  displayMode: DisplayMode;
}

interface TrackedItem {
  element: HTMLElement;
  text: string;
  serializedText: string;
  slots: InlineSlot[];
  state: 'queued' | 'pending' | 'streaming' | 'done' | 'error';
  translatedText?: string;
}

type ProgressListener = (progress: TranslationProgress) => void;

function normalizeForComparison(text: string): string {
  return text.replace(/\s+/g, ' ').trim().toLowerCase();
}

export class PageTranslationController {
  private settings: Settings;
  private active = false;
  private tracked = new Map<HTMLElement, TrackedItem>();
  private pendingQueue: TrackedItem[] = [];
  private inFlightBatches = 0;
  private activeRequestIds = new Set<string>();
  private port: chrome.runtime.Port | null = null;
  private intersectionObserver: IntersectionObserver | null = null;
  private mutationObserver: MutationObserver | null = null;
  private mutationTimer: ReturnType<typeof setTimeout> | null = null;
  private interactionTimer: ReturnType<typeof setTimeout> | null = null;
  private batchTimer: ReturnType<typeof setTimeout> | null = null;
  private handleToggleReveal: (() => void) | null = null;
  private handleClickReveal: ((e: MouseEvent) => void) | null = null;
  private listeners = new Set<ProgressListener>();
  private requestSeq = 0;
  private batchCallbacks = new Map<
    string,
    {
      itemsByIndex: Map<number, TrackedItem>;
      onFinish: () => void;
    }
  >();

  constructor(initialSettings: Settings) {
    this.settings = initialSettings;
  }

  getPageContext(): PageContext {
    return {
      hostname: window.location.hostname,
      pathname: window.location.pathname,
      title: document.title,
    };
  }

  getEffectiveTemplateId(): Exclude<TranslationTemplateId, 'auto'> {
    return resolveEffectiveTemplateId(
      this.settings.translationTemplate,
      this.getPageContext(),
    );
  }

  private withMutedObserver(fn: () => void): void {
    try {
      fn();
    } finally {
      this.mutationObserver?.takeRecords();
    }
  }

  private isInsideTrackedElement(node: Node): boolean {
    let cur: Node | null = node;
    while (cur) {
      if (cur instanceof HTMLElement && this.tracked.has(cur)) {
        return true;
      }
      cur = cur.parentNode;
    }
    return false;
  }

  updateSettings(next: Settings): void {
    const prev = this.settings;
    const needsRetranslate =
      this.active &&
      (prev.targetLanguage !== next.targetLanguage ||
        prev.translationTemplate !== next.translationTemplate ||
        prev.customSystemPrompt !== next.customSystemPrompt ||
        prev.textProfileId !== next.textProfileId);

    if (needsRetranslate) {
      this.stop();
      this.settings = next;
      this.start();
      return;
    }

    this.settings = next;
    if (this.active) {
      this.withMutedObserver(() => {
        syncAllDisplayModes(
          this.settings.displayMode,
          this.settings.translationStyle,
        );
      });
    }
    this.emitProgress();
  }

  subscribe(listener: ProgressListener): () => void {
    this.listeners.add(listener);
    listener(this.getProgress());
    return () => this.listeners.delete(listener);
  }

  getProgress(): TranslationProgress {
    let translated = 0;
    let loading = 0;
    let failed = 0;
    for (const item of this.tracked.values()) {
      if (item.state === 'done') translated++;
      else if (item.state === 'streaming' || item.state === 'queued') loading++;
      else if (item.state === 'error') failed++;
    }
    return {
      active: this.active,
      total: this.tracked.size,
      translated,
      loading,
      failed,
      displayMode: this.settings.displayMode,
    };
  }

  private emitProgress(): void {
    const snapshot = this.getProgress();
    for (const listener of this.listeners) {
      listener(snapshot);
    }
  }

  setDisplayMode(mode: DisplayMode): void {
    this.settings = { ...this.settings, displayMode: mode };
    if (this.active) {
      this.withMutedObserver(() => {
        syncAllDisplayModes(mode, this.settings.translationStyle);
      });
    } else if (mode !== 'original') {
      this.start();
      return;
    }
    this.emitProgress();
  }

  toggle(): boolean {
    if (this.active) {
      this.stop();
      return false;
    }
    this.start();
    return true;
  }

  start(): void {
    if (this.active) return;
    this.active = true;
    applyDisplaySettings(this.settings.displayMode, this.settings.translationStyle);
    this.ensurePort();
    this.setupObservers();
    this.scanRoot(document.body);
    this.emitProgress();
  }

  stop(): void {
    if (!this.active) return;
    this.active = false;

    for (const reqId of this.activeRequestIds) {
      this.postToPort({ type: 'ABORT', requestId: reqId });
    }
    this.activeRequestIds.clear();
    this.batchCallbacks.clear();
    this.inFlightBatches = 0;
    this.pendingQueue = [];

    if (this.batchTimer) {
      clearTimeout(this.batchTimer);
      this.batchTimer = null;
    }
    if (this.mutationTimer) {
      clearTimeout(this.mutationTimer);
      this.mutationTimer = null;
    }
    if (this.interactionTimer) {
      clearTimeout(this.interactionTimer);
      this.interactionTimer = null;
    }
    if (this.handleToggleReveal) {
      document.removeEventListener('toggle', this.handleToggleReveal, true);
      this.handleToggleReveal = null;
    }
    if (this.handleClickReveal) {
      document.removeEventListener('click', this.handleClickReveal, true);
      this.handleClickReveal = null;
    }

    this.intersectionObserver?.disconnect();
    this.intersectionObserver = null;
    this.withMutedObserver(() => {
      removeAllTranslations();
    });
    this.mutationObserver?.disconnect();
    this.mutationObserver = null;
    this.port?.disconnect();
    this.port = null;

    this.tracked.clear();
    this.emitProgress();
  }

  private ensurePort(): chrome.runtime.Port {
    if (this.port) return this.port;
    const port = chrome.runtime.connect({ name: STREAM_PORT_NAME });
    port.onMessage.addListener((raw: unknown) => {
      this.handlePortMessage(raw as PortServerMessage);
    });
    port.onDisconnect.addListener(() => {
      this.port = null;
      if (this.active) {
        // Recover in-flight items back into queue if SW slept
        for (const req of this.batchCallbacks.values()) {
          for (const item of req.itemsByIndex.values()) {
            if (item.state === 'streaming') {
              item.state = 'queued';
              this.pendingQueue.push(item);
            }
          }
        }
        this.batchCallbacks.clear();
        this.activeRequestIds.clear();
        this.inFlightBatches = 0;
        this.scheduleFlush();
      }
    });
    this.port = port;
    return port;
  }

  private postToPort(msg: PortClientMessage): void {
    try {
      this.ensurePort().postMessage(msg);
    } catch {
      // ignore if disconnected
    }
  }

  private setupObservers(): void {
    this.intersectionObserver = new IntersectionObserver(
      (entries) => {
        if (!this.active) return;
        let added = false;
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const el = entry.target as HTMLElement;
          const item = this.tracked.get(el);
          if (item && item.state === 'pending') {
            item.state = 'queued';
            this.pendingQueue.push(item);
            this.intersectionObserver?.unobserve(el);
            added = true;
          }
        }
        if (added) {
          this.scheduleFlush();
          this.emitProgress();
        }
      },
      { rootMargin: '1800px 0px' },
    );

    this.mutationObserver = new MutationObserver((mutations) => {
      if (!this.active) return;
      const hasExternalAdd = mutations.some(
        (m) =>
          !this.isInsideTrackedElement(m.target) &&
          Array.from(m.addedNodes).some(
            (n) =>
              n instanceof HTMLElement &&
              n.tagName !== 'KT-TRANS' &&
              !n.closest('kt-trans'),
          ),
      );
      if (!hasExternalAdd) return;

      if (this.mutationTimer) clearTimeout(this.mutationTimer);
      this.mutationTimer = setTimeout(() => {
        if (!this.active) return;
        this.scanRoot(document.body);
      }, 380);
    });

    this.mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
    });

    const scheduleInteractionRescan = () => {
      if (!this.active) return;
      if (this.interactionTimer) clearTimeout(this.interactionTimer);
      this.interactionTimer = setTimeout(() => {
        if (!this.active) return;
        this.scanRoot(document.body);
      }, 450);
    };

    this.handleToggleReveal = () => {
      scheduleInteractionRescan();
    };
    this.handleClickReveal = (e: MouseEvent) => {
      const target = e.target;
      if (
        target instanceof Element &&
        (target.closest('k-translate-ui') || target.closest('kt-trans'))
      ) {
        return;
      }
      scheduleInteractionRescan();
    };
    document.addEventListener('toggle', this.handleToggleReveal, true);
    document.addEventListener('click', this.handleClickReveal, true);
  }

  private pruneDisconnected(): void {
    for (const [el] of this.tracked) {
      if (!el.isConnected) {
        this.intersectionObserver?.unobserve(el);
        this.tracked.delete(el);
      }
    }
    this.pendingQueue = this.pendingQueue.filter((item) => item.element.isConnected);
  }

  private scanRoot(root: ParentNode): void {
    if (!this.active || !root) return;
    this.pruneDisconnected();

    const candidates = extractTranslatableElements(root, this.settings.targetLanguage);
    const nearItems: Array<{ item: TrackedItem; top: number }> = [];
    const belowItems: TrackedItem[] = [];
    const aboveItems: TrackedItem[] = [];
    const vh = window.innerHeight || 900;

    for (const { element, text, serializedText, slots } of candidates) {
      if (this.tracked.has(element)) continue;
      const item: TrackedItem = {
        element,
        text,
        serializedText,
        slots,
        state: 'pending',
      };
      this.tracked.set(element, item);

      const rect = element.getBoundingClientRect();
      if (
        (rect.width > 0 || rect.height > 0) &&
        rect.bottom >= -400 &&
        rect.top <= vh + 400
      ) {
        nearItems.push({ item, top: rect.top });
      } else if (rect.top > vh + 400) {
        belowItems.push(item);
      } else {
        aboveItems.push(item);
      }
    }

    nearItems.sort((a, b) => a.top - b.top);
    const ordered: Array<{ item: TrackedItem; isNear: boolean }> = [
      ...nearItems.map(({ item }) => ({ item, isNear: true })),
      ...belowItems.map((item) => ({ item, isNear: false })),
      ...aboveItems.map((item) => ({ item, isNear: false })),
    ];

    const limits = computeEffectiveBatchLimits(
      this.settings,
      getActiveTextProfile(this.settings),
    );
    let queuedChars = this.pendingQueue.reduce(
      (acc, it) => acc + it.serializedText.length,
      0,
    );
    let queuedCount = this.pendingQueue.length;

    for (const { item, isNear } of ordered) {
      if (
        isNear ||
        (queuedChars < limits.maxChars && queuedCount < limits.maxItems)
      ) {
        item.state = 'queued';
        this.pendingQueue.push(item);
        queuedChars += item.serializedText.length;
        queuedCount++;
      } else {
        this.intersectionObserver?.observe(item.element);
      }
    }

    if (this.pendingQueue.length > 0) {
      this.scheduleFlush();
    }
    this.emitProgress();
  }

  private scheduleFlush(): void {
    if (this.batchTimer) return;
    this.batchTimer = setTimeout(() => {
      this.batchTimer = null;
      this.flushQueue();
    }, 120);
  }

  private flushQueue(): void {
    if (!this.active) return;
    const limits = computeEffectiveBatchLimits(
      this.settings,
      getActiveTextProfile(this.settings),
    );

    while (
      this.inFlightBatches < this.settings.concurrency &&
      this.pendingQueue.length > 0
    ) {
      const batch: TrackedItem[] = [];
      let totalChars = 0;

      while (this.pendingQueue.length > 0) {
        const next = this.pendingQueue[0]!;
        const nextLen = next.serializedText.length;
        if (
          batch.length > 0 &&
          (batch.length >= limits.maxItems ||
            totalChars + nextLen > limits.maxChars)
        ) {
          break;
        }
        this.pendingQueue.shift();
        batch.push(next);
        totalChars += nextLen;
      }

      if (batch.length > 0) {
        this.dispatchBatch(batch);
      }
    }
  }

  private dispatchBatch(batch: TrackedItem[]): void {
    const requestId = `req-${++this.requestSeq}`;
    const itemsByIndex = new Map<number, TrackedItem>();

    const payloadItems = batch.map((item, idx) => {
      item.state = 'streaming';
      itemsByIndex.set(idx, item);
      this.withMutedObserver(() => {
        renderTranslation(item.element, {
          mode: this.settings.displayMode,
          state: 'loading',
          text: '翻译中…',
          slots: item.slots,
        });
      });
      return { index: idx, text: item.serializedText };
    });

    this.inFlightBatches++;
    this.activeRequestIds.add(requestId);
    this.batchCallbacks.set(requestId, {
      itemsByIndex,
      onFinish: () => {
        this.inFlightBatches = Math.max(0, this.inFlightBatches - 1);
        this.activeRequestIds.delete(requestId);
        this.batchCallbacks.delete(requestId);
        this.emitProgress();
        this.flushQueue();
      },
    });

    this.postToPort({
      type: 'TRANSLATE_BATCH',
      requestId,
      items: payloadItems,
      targetLanguage: this.settings.targetLanguage,
      templateId: this.settings.translationTemplate,
      pageContext: this.getPageContext(),
    });
    this.emitProgress();
  }

  private retrySingleItem(item: TrackedItem): void {
    if (!this.active) return;
    item.state = 'queued';
    this.pendingQueue.unshift(item);
    this.flushQueue();
  }

  private handlePortMessage(msg: PortServerMessage): void {
    const entry = this.batchCallbacks.get(msg.requestId);
    if (!entry) return;

    if (msg.type === 'DELTA') {
      const item = entry.itemsByIndex.get(msg.index);
      if (!item) return;
      item.translatedText = msg.text;

      if (msg.done) {
        item.state = 'done';
        if (
          normalizeForComparison(stripInlineMarkup(msg.text)) ===
          normalizeForComparison(item.text)
        ) {
          this.withMutedObserver(() => {
            removeTranslationNode(item.element);
          });
          this.emitProgress();
          return;
        }
      }

      this.withMutedObserver(() => {
        renderTranslation(item.element, {
          mode: this.settings.displayMode,
          state: msg.done ? 'done' : 'streaming',
          text: msg.text,
          slots: item.slots,
        });
      });
      if (msg.done) {
        this.emitProgress();
      }
      return;
    }

    if (msg.type === 'COMPLETE') {
      this.withMutedObserver(() => {
        for (const item of entry.itemsByIndex.values()) {
          if (item.state === 'streaming') {
            if (item.translatedText?.trim()) {
              const finalText = item.translatedText.trim();
              item.state = 'done';
              if (
                normalizeForComparison(stripInlineMarkup(finalText)) ===
                normalizeForComparison(item.text)
              ) {
                removeTranslationNode(item.element);
              } else {
                renderTranslation(item.element, {
                  mode: this.settings.displayMode,
                  state: 'done',
                  text: finalText,
                  slots: item.slots,
                });
              }
            } else {
              item.state = 'error';
              renderTranslation(item.element, {
                mode: this.settings.displayMode,
                state: 'error',
                text: '译文为空，点击重试',
                slots: item.slots,
                onRetry: () => this.retrySingleItem(item),
              });
            }
          }
        }
      });
      entry.onFinish();
      return;
    }

    if (msg.type === 'ERROR') {
      this.withMutedObserver(() => {
        for (const item of entry.itemsByIndex.values()) {
          if (item.state !== 'done') {
            item.state = 'error';
            renderTranslation(item.element, {
              mode: this.settings.displayMode,
              state: 'error',
              text: `翻译失败（点击重试）：${msg.error}`,
              slots: item.slots,
              onRetry: () => this.retrySingleItem(item),
            });
          }
        }
      });
      entry.onFinish();
    }
  }
}
