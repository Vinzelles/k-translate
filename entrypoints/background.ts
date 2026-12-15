import {
  clearCache,
  getCacheStats,
  getCachedImage,
  getCachedText,
  hashKey,
  setCachedImage,
  setCachedText,
} from '../src/lib/cache';
import {
  completeChat,
  fetchModels,
  streamChatCompletion,
  testConnection,
} from '../src/lib/llm/openai-client';
import {
  StreamingBatchParser,
  parseImageTranslationResponse,
  stripThinkTags,
} from '../src/lib/llm/parser';
import {
  buildBatchTranslationMessages,
  buildImageTranslationMessages,
  buildSelectionMessages,
} from '../src/lib/llm/prompts';
import {
  resolveEffectiveTemplateId,
  type PageContext,
  type TranslationTemplateId,
} from '../src/lib/llm/templates';
import { LlmError, type TextBatchItem } from '../src/lib/llm/types';
import {
  STREAM_PORT_NAME,
  type CaptureVisibleTabResponse,
  type ImageTranslateResponse,
  type PortClientMessage,
  type PortServerMessage,
  type RuntimeRequest,
  type TabCommand,
} from '../src/lib/messaging';
import {
  getActiveImageProfile,
  getActiveTextProfile,
  getSettings,
  type ModelProfile,
} from '../src/lib/storage';

const MENU_TOGGLE_PAGE = 'kt-toggle-page';
const MENU_TRANSLATE_IMAGE = 'kt-translate-image';
const MENU_TRANSLATE_SELECTION = 'kt-translate-selection';

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function withRetry<T>(
  fn: () => Promise<T>,
  signal: AbortSignal,
  maxRetries = 2,
): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (signal.aborted) throw err;
      const isRetryable = err instanceof LlmError && err.retryable;
      if (!isRetryable || attempt >= maxRetries) {
        throw err;
      }
      attempt++;
      await sleep(450 * 2 ** (attempt - 1));
    }
  }
}

function buildPromptFingerprint(
  effectiveTemplateId: Exclude<TranslationTemplateId, 'auto'>,
  customSystemPrompt: string,
): string {
  const custom = customSystemPrompt.trim();
  return `${effectiveTemplateId}|${custom ? hashKey(custom) : ''}`;
}

async function runStreamingBatchAttempt(
  profile: ModelProfile,
  items: TextBatchItem[],
  targetLang: string,
  promptOptions: {
    templateId: Exclude<TranslationTemplateId, 'auto'>;
    pageContext?: PageContext;
    customSystemPrompt?: string;
  },
  promptFingerprint: string,
  requestId: string,
  controller: AbortController,
  safePost: (payload: PortServerMessage) => void,
): Promise<number[]> {
  const expectedIndices = items.map((i) => i.index);
  const messages = buildBatchTranslationMessages(items, targetLang, promptOptions);

  const parser = await withRetry(async () => {
    const attemptParser = new StreamingBatchParser(expectedIndices);
    await streamChatCompletion(profile, messages, {
      signal: controller.signal,
      onDelta: (delta) => {
        const events = attemptParser.push(delta);
        for (const ev of events) {
          safePost({
            type: 'DELTA',
            requestId,
            index: ev.index,
            text: ev.text,
            done: ev.done,
          });
        }
      },
    });
    return attemptParser;
  }, controller.signal);

  const finished = parser.finish();
  for (const ev of finished.events) {
    safePost({
      type: 'DELTA',
      requestId,
      index: ev.index,
      text: ev.text,
      done: ev.done,
    });
  }

  const itemByIndex = new Map(items.map((i) => [i.index, i]));
  for (const [idx, translated] of finished.results) {
    const src = itemByIndex.get(idx);
    if (src) {
      await setCachedText(
        src.text,
        targetLang,
        profile.model,
        translated,
        promptFingerprint,
      );
    }
  }

  return finished.missingIndices;
}

async function handleBatchStream(
  port: chrome.runtime.Port,
  msg: Extract<PortClientMessage, { type: 'TRANSLATE_BATCH' }>,
  controllers: Map<string, AbortController>,
  isDisconnected: () => boolean,
): Promise<void> {
  const controller = new AbortController();
  controllers.set(msg.requestId, controller);

  const safePost = (payload: PortServerMessage) => {
    if (isDisconnected() || controller.signal.aborted) return;
    try {
      port.postMessage(payload);
    } catch {
      // Port closed
    }
  };

  try {
    const settings = await getSettings();
    const profile = getActiveTextProfile(settings);
    const targetLang = msg.targetLanguage || settings.targetLanguage;
    const effectiveTemplateId = resolveEffectiveTemplateId(
      msg.templateId ?? settings.translationTemplate,
      msg.pageContext,
    );
    const promptFingerprint = buildPromptFingerprint(
      effectiveTemplateId,
      settings.customSystemPrompt,
    );
    const promptOptions = {
      templateId: effectiveTemplateId,
      pageContext: msg.pageContext,
      customSystemPrompt: settings.customSystemPrompt,
    };

    const uncached: TextBatchItem[] = [];
    for (const item of msg.items) {
      const cached = await getCachedText(
        item.text,
        targetLang,
        profile.model,
        promptFingerprint,
      );
      if (cached) {
        safePost({
          type: 'DELTA',
          requestId: msg.requestId,
          index: item.index,
          text: cached,
          done: true,
          fromCache: true,
        });
      } else {
        uncached.push(item);
      }
    }

    if (uncached.length === 0) {
      safePost({ type: 'COMPLETE', requestId: msg.requestId });
      return;
    }

    const itemByIndex = new Map(uncached.map((i) => [i.index, i]));
    let missingIndices = await runStreamingBatchAttempt(
      profile,
      uncached,
      targetLang,
      promptOptions,
      promptFingerprint,
      msg.requestId,
      controller,
      safePost,
    );

    // Retry missing items in smaller chunked batches once before single-item fallback
    if (missingIndices.length > 1 && !controller.signal.aborted) {
      const missingItems = missingIndices
        .map((idx) => itemByIndex.get(idx))
        .filter((item): item is TextBatchItem => Boolean(item));
      const chunkSize = Math.min(25, Math.max(1, Math.ceil(missingItems.length / 2)));
      const stillMissing: number[] = [];

      for (let i = 0; i < missingItems.length; i += chunkSize) {
        if (controller.signal.aborted) break;
        const chunk = missingItems.slice(i, i + chunkSize);
        const chunkMissing = await runStreamingBatchAttempt(
          profile,
          chunk,
          targetLang,
          promptOptions,
          promptFingerprint,
          msg.requestId,
          controller,
          safePost,
        );
        stillMissing.push(...chunkMissing);
      }
      missingIndices = stillMissing;
    }

    // Individual fallback for any segment still omitted/corrupted
    for (const missingIdx of missingIndices) {
      if (controller.signal.aborted) break;
      const src = itemByIndex.get(missingIdx);
      if (!src) continue;
      const singleText = await completeChat(
        profile,
        buildSelectionMessages(src.text, targetLang, promptOptions),
        { signal: controller.signal },
      );
      const cleaned = stripThinkTags(singleText).trim();
      if (cleaned) {
        await setCachedText(
          src.text,
          targetLang,
          profile.model,
          cleaned,
          promptFingerprint,
        );
        safePost({
          type: 'DELTA',
          requestId: msg.requestId,
          index: missingIdx,
          text: cleaned,
          done: true,
        });
      }
    }

    safePost({ type: 'COMPLETE', requestId: msg.requestId });
  } catch (err) {
    if (controller.signal.aborted || isDisconnected()) return;
    const message = err instanceof Error ? err.message : String(err);
    const code = err instanceof LlmError ? err.code : undefined;
    safePost({
      type: 'ERROR',
      requestId: msg.requestId,
      error: message,
      code,
    });
  } finally {
    controllers.delete(msg.requestId);
  }
}

async function fetchImageBlob(url: string): Promise<Blob> {
  if (url.startsWith('data:') || url.startsWith('blob:')) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`读取图片数据失败 (${res.status})`);
    return res.blob();
  }
  let lastStatus: number | undefined;
  try {
    const res = await fetch(url, {
      credentials: 'include',
      cache: 'force-cache',
    });
    if (res.ok) return await res.blob();
    lastStatus = res.status;
  } catch {
    // Fallback to anonymous fetch
  }
  const res = await fetch(url, { credentials: 'omit' });
  if (!res.ok) {
    throw new Error(`拉取图片失败 (${res.status || lastStatus || '请求异常'})`);
  }
  return res.blob();
}

async function handleCaptureVisibleTab(
  sender: chrome.runtime.MessageSender,
): Promise<CaptureVisibleTabResponse> {
  try {
    const windowId = sender.tab?.windowId;
    const dataUrl =
      typeof windowId === 'number'
        ? await chrome.tabs.captureVisibleTab(windowId, { format: 'png' })
        : await chrome.tabs.captureVisibleTab({ format: 'png' });
    return { ok: true, dataUrl };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(String(reader.result ?? ''));
    reader.onerror = () => reject(new Error('图片编码失败'));
    reader.readAsDataURL(blob);
  });
}

async function compressBlobToJpegDataUrl(
  blob: Blob,
  maxDimension: number,
): Promise<{ dataUrl: string; width: number; height: number } | { needsContentRasterize: true; rawDataUrl: string }> {
  const mime = blob.type.toLowerCase();
  if (mime.includes('svg')) {
    const rawDataUrl = await blobToDataUrl(blob);
    return { needsContentRasterize: true, rawDataUrl };
  }

  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') {
    const rawDataUrl = await blobToDataUrl(blob);
    return { needsContentRasterize: true, rawDataUrl };
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob);
  } catch {
    const rawDataUrl = await blobToDataUrl(blob);
    return { needsContentRasterize: true, rawDataUrl };
  }

  try {
    const srcW = bitmap.width;
    const srcH = bitmap.height;
    if (srcW <= 0 || srcH <= 0) {
      throw new Error('图片尺寸无效');
    }
    const scale = Math.min(1, maxDimension / Math.max(srcW, srcH));
    const width = Math.max(1, Math.round(srcW * scale));
    const height = Math.max(1, Math.round(srcH * scale));

    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('无法初始化图像画布');
    }
    // Paint white background so transparent PNG/WebP becomes clean opaque JPEG
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);

    const outBlob = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.86 });
    const dataUrl = await blobToDataUrl(outBlob);
    return { dataUrl, width, height };
  } finally {
    bitmap.close();
  }
}

async function handleImageTranslate(
  req: Extract<RuntimeRequest, { type: 'TRANSLATE_IMAGE' }>,
): Promise<ImageTranslateResponse> {
  try {
    const settings = await getSettings();
    const profile: ModelProfile = getActiveImageProfile(settings);

    let processedDataUrl = req.inlineDataUrl || '';
    let width = req.width ?? 0;
    let height = req.height ?? 0;

    if (!processedDataUrl) {
      if (!req.imageUrl) {
        return { ok: false, error: '未提供图片地址' };
      }
      let blob: Blob;
      try {
        blob = await fetchImageBlob(req.imageUrl);
      } catch (fetchErr) {
        return {
          ok: false,
          fetchFailed: true,
          error: fetchErr instanceof Error ? fetchErr.message : String(fetchErr),
        };
      }
      const converted = await compressBlobToJpegDataUrl(blob, settings.imageMaxDimension);
      if ('needsContentRasterize' in converted) {
        return {
          ok: true,
          needsContentRasterize: true,
          rawDataUrl: converted.rawDataUrl,
        };
      }
      processedDataUrl = converted.dataUrl;
      width = converted.width;
      height = converted.height;
    }

    const fingerprint = req.imageUrl
      ? `${req.imageUrl}|${hashKey(processedDataUrl.slice(0, 2048))}`
      : hashKey(processedDataUrl);

    if (!req.bypassCache) {
      const cached = await getCachedImage(
        fingerprint,
        settings.targetLanguage,
        profile.model,
      );
      if (cached) {
        return {
          ok: true,
          processedDataUrl,
          width,
          height,
          result: cached,
        };
      }
    }

    const messages = buildImageTranslationMessages(
      processedDataUrl,
      settings.targetLanguage,
      { imageWidth: width, imageHeight: height },
    );
    const raw = await completeChat(profile, messages);
    const result = parseImageTranslationResponse(raw, profile.model, {
      imageWidth: width,
      imageHeight: height,
    });
    await setCachedImage(fingerprint, settings.targetLanguage, profile.model, result);

    return {
      ok: true,
      processedDataUrl,
      width,
      height,
      result,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    const code = err instanceof LlmError ? err.code : undefined;
    return { ok: false, error: message, code };
  }
}

async function sendTabCommand(tabId: number, command: TabCommand): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, command);
  } catch {
    // Ignore tabs without content script (chrome://, extensions gallery, etc.)
  }
}

function registerContextMenus(): void {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: MENU_TOGGLE_PAGE,
      title: '翻译 / 恢复当前网页',
      contexts: ['page'],
    });
    chrome.contextMenus.create({
      id: MENU_TRANSLATE_IMAGE,
      title: '翻译此图片',
      contexts: ['image'],
    });
    chrome.contextMenus.create({
      id: MENU_TRANSLATE_SELECTION,
      title: '翻译选中文本',
      contexts: ['selection'],
    });
  });
}

export default defineBackground(() => {
  chrome.runtime.onInstalled.addListener(() => {
    registerContextMenus();
  });

  chrome.runtime.onStartup.addListener(() => {
    registerContextMenus();
  });

  chrome.contextMenus.onClicked.addListener((info, tab) => {
    if (!tab?.id) return;
    if (info.menuItemId === MENU_TOGGLE_PAGE) {
      void sendTabCommand(tab.id, { type: 'TOGGLE_PAGE_TRANSLATION' });
    } else if (info.menuItemId === MENU_TRANSLATE_IMAGE) {
      void sendTabCommand(tab.id, {
        type: 'TRANSLATE_CONTEXT_IMAGE',
        srcUrl: info.srcUrl,
      });
    } else if (info.menuItemId === MENU_TRANSLATE_SELECTION) {
      void sendTabCommand(tab.id, {
        type: 'TRANSLATE_CONTEXT_SELECTION',
        text: info.selectionText,
      });
    }
  });

  chrome.commands.onCommand.addListener(async (command) => {
    if (command !== 'toggle-translation') return;
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab?.id) {
      void sendTabCommand(tab.id, { type: 'TOGGLE_PAGE_TRANSLATION' });
    }
  });

  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== STREAM_PORT_NAME) return;
    const controllers = new Map<string, AbortController>();
    let disconnected = false;

    port.onDisconnect.addListener(() => {
      disconnected = true;
      for (const ctrl of controllers.values()) {
        ctrl.abort();
      }
      controllers.clear();
    });

    port.onMessage.addListener((raw: unknown) => {
      const msg = raw as PortClientMessage;
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'ABORT') {
        const ctrl = controllers.get(msg.requestId);
        ctrl?.abort();
        controllers.delete(msg.requestId);
      } else if (msg.type === 'TRANSLATE_BATCH') {
        void handleBatchStream(port, msg, controllers, () => disconnected);
      }
    });
  });

  chrome.runtime.onMessage.addListener((raw: unknown, sender, sendResponse) => {
    const req = raw as RuntimeRequest;
    if (!req || typeof req !== 'object') return false;

    if (req.type === 'TEST_CONNECTION') {
      void testConnection(req.profile).then(sendResponse);
      return true;
    }

    if (req.type === 'FETCH_MODELS') {
      void fetchModels(req.profile)
        .then((models) => sendResponse({ ok: true, models }))
        .catch((err) =>
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          }),
        );
      return true;
    }

    if (req.type === 'TRANSLATE_SELECTION') {
      void (async () => {
        try {
          const settings = await getSettings();
          const profile = getActiveTextProfile(settings);
          const trimmed = req.text.trim();
          if (!trimmed) {
            sendResponse({ ok: false, error: '选中文本为空' });
            return;
          }
          const effectiveTemplateId = resolveEffectiveTemplateId(
            settings.translationTemplate,
            req.pageContext,
          );
          const promptFingerprint = buildPromptFingerprint(
            effectiveTemplateId,
            settings.customSystemPrompt,
          );
          const cached = await getCachedText(
            trimmed,
            settings.targetLanguage,
            profile.model,
            promptFingerprint,
          );
          if (cached) {
            sendResponse({ ok: true, translated: cached, fromCache: true });
            return;
          }
          const rawReply = await completeChat(
            profile,
            buildSelectionMessages(trimmed, settings.targetLanguage, {
              templateId: effectiveTemplateId,
              pageContext: req.pageContext,
              customSystemPrompt: settings.customSystemPrompt,
            }),
          );
          const translated = stripThinkTags(rawReply).trim();
          await setCachedText(
            trimmed,
            settings.targetLanguage,
            profile.model,
            translated,
            promptFingerprint,
          );
          sendResponse({ ok: true, translated });
        } catch (err) {
          sendResponse({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      })();
      return true;
    }

    if (req.type === 'TRANSLATE_IMAGE') {
      void handleImageTranslate(req).then(sendResponse);
      return true;
    }

    if (req.type === 'CAPTURE_VISIBLE_TAB') {
      void handleCaptureVisibleTab(sender).then(sendResponse);
      return true;
    }

    if (req.type === 'GET_CACHE_STATS') {
      void getCacheStats().then((stats) => sendResponse({ ok: true, stats }));
      return true;
    }

    if (req.type === 'CLEAR_CACHE') {
      void clearCache().then(() => sendResponse({ ok: true }));
      return true;
    }

    if (req.type === 'OPEN_OPTIONS') {
      void chrome.runtime.openOptionsPage().then(() => sendResponse({ ok: true }));
      return true;
    }

    return false;
  });
});
