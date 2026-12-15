import React, { useEffect, useState } from 'react';
import {
  updateSettings,
  type DisplayMode,
  type Settings,
  type TranslationTemplateId,
} from '../../../src/lib/storage';
import type { RuntimeRequest } from '../../../src/lib/messaging';
import type {
  PageTranslationController,
  TranslationProgress,
} from '../dom/scheduler';
import { ImageOverlayRoot } from '../image/ImageOverlayRoot';
import type { ImageTranslationManager } from '../image/manager';
import { FloatingBall } from './FloatingBall';
import { SelectionPopup } from './SelectionPopup';

interface ShadowAppProps {
  initialSettings: Settings;
  pageController: PageTranslationController;
  imageManager: ImageTranslationManager;
  onSettingsSubscribe: (cb: (s: Settings) => void) => () => void;
  onSelectionTriggerSubscribe: (
    cb: (payload: { text: string; seq: number }) => void,
  ) => () => void;
}

export const ShadowApp: React.FC<ShadowAppProps> = ({
  initialSettings,
  pageController,
  imageManager,
  onSettingsSubscribe,
  onSelectionTriggerSubscribe,
}) => {
  const [settings, setSettings] = useState<Settings>(initialSettings);
  const [progress, setProgress] = useState<TranslationProgress>(() =>
    pageController.getProgress(),
  );
  const [selectionTrigger, setSelectionTrigger] = useState<{
    text: string;
    seq: number;
  } | null>(null);

  useEffect(() => {
    const unsubSettings = onSettingsSubscribe(setSettings);
    const unsubProgress = pageController.subscribe(setProgress);
    const unsubSel = onSelectionTriggerSubscribe(setSelectionTrigger);
    return () => {
      unsubSettings();
      unsubProgress();
      unsubSel();
    };
  }, [
    onSettingsSubscribe,
    pageController,
    onSelectionTriggerSubscribe,
  ]);

  const handleModeChange = (mode: DisplayMode) => {
    pageController.setDisplayMode(mode);
    void updateSettings((prev) => ({ ...prev, displayMode: mode }));
  };

  const handleTemplateChange = (translationTemplate: TranslationTemplateId) => {
    const next = { ...settings, translationTemplate };
    setSettings(next);
    pageController.updateSettings(next);
    void updateSettings((prev) => ({ ...prev, translationTemplate }));
  };

  const handleDisableSite = () => {
    const host = window.location.hostname.toLowerCase();
    if (!host) return;
    pageController.stop();
    void updateSettings((prev) => ({
      ...prev,
      disabledDomains: prev.disabledDomains.includes(host)
        ? prev.disabledDomains
        : [...prev.disabledDomains, host],
    }));
  };

  return (
    <>
      <ImageOverlayRoot manager={imageManager} />
      <FloatingBall
        progress={progress}
        visible={settings.showFloatingBall}
        templateId={settings.translationTemplate}
        effectiveTemplateId={pageController.getEffectiveTemplateId()}
        onTogglePage={() => pageController.toggle()}
        onChangeMode={handleModeChange}
        onChangeTemplate={handleTemplateChange}
        onTranslateImages={() => void imageManager.translateVisibleImages()}
        onOpenOptions={() =>
          void chrome.runtime.sendMessage({
            type: 'OPEN_OPTIONS',
          } satisfies RuntimeRequest)
        }
        onDisableSite={handleDisableSite}
      />
      <SelectionPopup
        enabled={settings.enableSelectionTranslate}
        externalTrigger={selectionTrigger}
      />
    </>
  );
};
