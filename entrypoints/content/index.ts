import React from 'react';
import ReactDOM from 'react-dom/client';
import '../../src/styles/tailwind.css';
import type { TabCommand, TabTranslationState } from '../../src/lib/messaging';
import {
  getSettings,
  isDomainInList,
  subscribeSettings,
  type Settings,
} from '../../src/lib/storage';
import { PageTranslationController } from './dom/scheduler';
import { ImageTranslationManager } from './image/manager';
import { ShadowApp } from './ui/ShadowApp';

export default defineContentScript({
  matches: ['<all_urls>'],
  cssInjectionMode: 'ui',
  async main(ctx) {
    let settings = await getSettings();
    const hostname = window.location.hostname.toLowerCase();
    if (isDomainInList(hostname, settings.disabledDomains)) {
      return;
    }

    const pageController = new PageTranslationController(settings);
    const imageManager = new ImageTranslationManager(settings);

    const settingsListeners = new Set<(s: Settings) => void>();
    const selectionListeners = new Set<
      (payload: { text: string; seq: number }) => void
    >();
    let selSeq = 0;

    const unsubStorage = subscribeSettings((next) => {
      settings = next;
      pageController.updateSettings(next);
      imageManager.updateSettings(next);
      for (const cb of settingsListeners) cb(next);
      if (isDomainInList(hostname, next.disabledDomains)) {
        pageController.stop();
      }
    });

    chrome.runtime.onMessage.addListener((raw: unknown, _sender, sendResponse) => {
      const cmd = raw as TabCommand;
      if (!cmd || typeof cmd !== 'object') return false;

      if (cmd.type === 'TOGGLE_PAGE_TRANSLATION') {
        const active = pageController.toggle();
        sendResponse({ ok: true, active });
        return false;
      }
      if (cmd.type === 'SET_DISPLAY_MODE') {
        pageController.setDisplayMode(cmd.mode);
        sendResponse({ ok: true });
        return false;
      }
      if (cmd.type === 'TRIGGER_VISIBLE_IMAGES') {
        void imageManager.translateVisibleImages().then((count) => {
          sendResponse({ ok: true, count });
        });
        return true;
      }
      if (cmd.type === 'TRANSLATE_CONTEXT_IMAGE') {
        void imageManager.translateByContextSrc(cmd.srcUrl).then(() => {
          sendResponse({ ok: true });
        });
        return true;
      }
      if (cmd.type === 'TRANSLATE_CONTEXT_SELECTION') {
        const text = cmd.text?.trim() || window.getSelection()?.toString().trim() || '';
        if (text) {
          const payload = { text, seq: ++selSeq };
          for (const cb of selectionListeners) cb(payload);
        }
        sendResponse({ ok: true });
        return false;
      }
      if (cmd.type === 'GET_TAB_STATE') {
        const prog = pageController.getProgress();
        const state: TabTranslationState = {
          active: prog.active,
          total: prog.total,
          translated: prog.translated,
          loading: prog.loading,
          failed: prog.failed,
          displayMode: prog.displayMode,
          visibleImageCount: imageManager.getVisibleTranslatableImages().length,
          hostname,
          effectiveTemplateId: pageController.getEffectiveTemplateId(),
        };
        sendResponse(state);
        return false;
      }
      return false;
    });

    const ui = await createShadowRootUi(ctx, {
      name: 'k-translate-ui',
      position: 'inline',
      anchor: 'body',
      onMount(container) {
        const wrapper = document.createElement('div');
        container.append(wrapper);
        const root = ReactDOM.createRoot(wrapper);
        root.render(
          React.createElement(ShadowApp, {
            initialSettings: settings,
            pageController,
            imageManager,
            onSettingsSubscribe: (cb: (s: Settings) => void) => {
              settingsListeners.add(cb);
              return () => settingsListeners.delete(cb);
            },
            onSelectionTriggerSubscribe: (
              cb: (payload: { text: string; seq: number }) => void,
            ) => {
              selectionListeners.add(cb);
              return () => selectionListeners.delete(cb);
            },
          }),
        );
        return root;
      },
      onRemove(root) {
        root?.unmount();
      },
    });

    ui.mount();

    if (isDomainInList(hostname, settings.autoTranslateDomains)) {
      pageController.start();
    }

    ctx.onInvalidated(() => {
      unsubStorage();
      pageController.stop();
      imageManager.dispose();
    });
  },
});
