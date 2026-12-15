import type { PageContext, TranslationTemplateId } from './llm/templates';
import type { ImageTranslateResult, TextBatchItem } from './llm/types';
import type { DisplayMode, ModelProfile } from './storage';

export const STREAM_PORT_NAME = 'kt-stream';

export type PortClientMessage =
  | {
      type: 'TRANSLATE_BATCH';
      requestId: string;
      items: TextBatchItem[];
      targetLanguage?: string;
      templateId?: TranslationTemplateId;
      pageContext?: PageContext;
    }
  | {
      type: 'ABORT';
      requestId: string;
    };

export type PortServerMessage =
  | {
      type: 'DELTA';
      requestId: string;
      index: number;
      text: string;
      done: boolean;
      fromCache?: boolean;
    }
  | {
      type: 'COMPLETE';
      requestId: string;
    }
  | {
      type: 'ERROR';
      requestId: string;
      error: string;
      code?: string;
    };

export type RuntimeRequest =
  | { type: 'TEST_CONNECTION'; profile: ModelProfile }
  | { type: 'FETCH_MODELS'; profile: ModelProfile }
  | { type: 'TRANSLATE_SELECTION'; text: string; pageContext?: PageContext }
  | {
      type: 'TRANSLATE_IMAGE';
      imageUrl?: string;
      inlineDataUrl?: string;
      width?: number;
      height?: number;
      bypassCache?: boolean;
    }
  | { type: 'CAPTURE_VISIBLE_TAB' }
  | { type: 'GET_CACHE_STATS' }
  | { type: 'CLEAR_CACHE' }
  | { type: 'OPEN_OPTIONS' };

export interface ImageTranslateResponse {
  ok: boolean;
  needsContentRasterize?: boolean;
  rawDataUrl?: string;
  processedDataUrl?: string;
  width?: number;
  height?: number;
  result?: ImageTranslateResult;
  error?: string;
  code?: string;
  fetchFailed?: boolean;
}

export interface CaptureVisibleTabResponse {
  ok: boolean;
  dataUrl?: string;
  error?: string;
}

export type TabCommand =
  | { type: 'TOGGLE_PAGE_TRANSLATION' }
  | { type: 'SET_DISPLAY_MODE'; mode: DisplayMode }
  | { type: 'TRIGGER_VISIBLE_IMAGES' }
  | { type: 'TRANSLATE_CONTEXT_IMAGE'; srcUrl?: string }
  | { type: 'TRANSLATE_CONTEXT_SELECTION'; text?: string }
  | { type: 'GET_TAB_STATE' };

export interface TabTranslationState {
  active: boolean;
  total: number;
  translated: number;
  loading: number;
  failed: number;
  displayMode: DisplayMode;
  visibleImageCount: number;
  hostname: string;
  effectiveTemplateId?: Exclude<TranslationTemplateId, 'auto'>;
}
