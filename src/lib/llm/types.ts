export type ChatContentPart =
  | { type: 'text'; text: string }
  | { type: 'image_url'; image_url: { url: string; detail?: 'auto' | 'low' | 'high' } };

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string | ChatContentPart[];
}

export interface TextBatchItem {
  index: number;
  text: string;
}

export interface ImageTextBlock {
  /** Normalized [ymin, xmin, ymax, xmax] in 0..1000 range */
  bbox: [number, number, number, number];
  original: string;
  translated: string;
  bboxValid: boolean;
  orientation?: 'horizontal' | 'vertical';
}

export interface ImageTranslateResult {
  blocks: ImageTextBlock[];
  validOverlay: boolean;
  fallbackReason?: string;
  model: string;
  rawText?: string;
}

export type LlmErrorCode =
  | 'INVALID_CONFIG'
  | 'AUTH_ERROR'
  | 'RATE_LIMIT'
  | 'VISION_UNSUPPORTED'
  | 'NETWORK_ERROR'
  | 'ABORTED'
  | 'API_ERROR';

export class LlmError extends Error {
  readonly code: LlmErrorCode;
  readonly status?: number;
  readonly retryable: boolean;

  constructor(
    code: LlmErrorCode,
    message: string,
    options?: { status?: number; retryable?: boolean; cause?: unknown },
  ) {
    super(message, options?.cause ? { cause: options.cause } : undefined);
    this.name = 'LlmError';
    this.code = code;
    this.status = options?.status;
    this.retryable = Boolean(options?.retryable);
  }
}
