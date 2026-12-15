import {
  isLocalEndpoint,
  type ModelProfile,
  type ReasoningProtocol,
} from '../storage';
import { LlmError, type ChatMessage } from './types';

export function resolveReasoningProtocol(
  profile: ModelProfile,
): Exclude<ReasoningProtocol, 'auto'> {
  if (profile.reasoningProtocol && profile.reasoningProtocol !== 'auto') {
    return profile.reasoningProtocol;
  }
  const base = profile.baseUrl.toLowerCase();
  if (base.includes('openrouter.ai')) {
    return 'openrouter';
  }
  if (/dashscope\.aliyuncs\.com|siliconflow\.cn|bigmodel\.cn/i.test(base)) {
    return 'thinking-toggle';
  }
  return 'openai';
}

const THINKING_BUDGET_MAP: Record<
  'minimal' | 'low' | 'medium' | 'high',
  number
> = {
  minimal: 1024,
  low: 4096,
  medium: 12288,
  high: 24576,
};

export function buildModelExtraParams(
  profile: ModelProfile,
): Record<string, unknown> {
  const params: Record<string, unknown> = {};
  const effort = profile.reasoningEffort ?? 'default';

  if (effort !== 'default') {
    const protocol = resolveReasoningProtocol(profile);
    if (protocol === 'openai') {
      params.reasoning_effort = effort === 'off' ? 'none' : effort;
    } else if (protocol === 'openrouter') {
      params.reasoning =
        effort === 'off' ? { enabled: false } : { effort };
    } else if (protocol === 'thinking-toggle') {
      if (effort === 'off') {
        params.enable_thinking = false;
      } else {
        params.enable_thinking = true;
        params.thinking_budget = THINKING_BUDGET_MAP[effort];
      }
    }
  }

  if (profile.maxOutputTokens > 0) {
    const useCompletionTokens =
      /api\.openai\.com/i.test(profile.baseUrl) ||
      /^(o[134]|gpt-5)/i.test(profile.model.trim());
    if (useCompletionTokens) {
      params.max_completion_tokens = profile.maxOutputTokens;
    } else {
      params.max_tokens = profile.maxOutputTokens;
    }
  }

  return params;
}

export function buildChatEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new LlmError('INVALID_CONFIG', '请先配置模型 API Base URL');
  }
  if (/\/chat\/completions$/i.test(trimmed)) {
    return trimmed;
  }
  return `${trimmed}/chat/completions`;
}

export function buildModelsEndpoint(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (!trimmed) {
    throw new LlmError('INVALID_CONFIG', '请先配置模型 API Base URL');
  }
  const base = trimmed.replace(/\/chat\/completions$/i, '');
  if (/\/models$/i.test(base)) {
    return base;
  }
  return `${base}/models`;
}

export function parseExtraBody(extraBodyJson: string): Record<string, unknown> {
  const trimmed = extraBodyJson.trim();
  if (!trimmed) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new LlmError('INVALID_CONFIG', '额外请求参数 (extraBody) 不是合法的 JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new LlmError('INVALID_CONFIG', '额外请求参数 (extraBody) 必须是 JSON 对象');
  }
  const obj = { ...(parsed as Record<string, unknown>) };
  delete obj.messages;
  delete obj.stream;
  return obj;
}

function validateProfile(profile: ModelProfile): void {
  if (!profile.baseUrl.trim()) {
    throw new LlmError('INVALID_CONFIG', `模型「${profile.name}」未填写 Base URL`);
  }
  if (!profile.model.trim()) {
    throw new LlmError('INVALID_CONFIG', `模型「${profile.name}」未填写 Model ID`);
  }
  if (!isLocalEndpoint(profile.baseUrl) && !profile.apiKey.trim()) {
    throw new LlmError('INVALID_CONFIG', `模型「${profile.name}」未填写 API Key`);
  }
}

function buildHeaders(profile: ModelProfile): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (profile.apiKey.trim()) {
    headers.Authorization = `Bearer ${profile.apiKey.trim()}`;
  }
  return headers;
}

function classifyHttpError(status: number, bodyText: string, model: string): LlmError {
  let detail = bodyText;
  try {
    const parsed = JSON.parse(bodyText) as { error?: { message?: string }; message?: string };
    detail = parsed?.error?.message || parsed?.message || bodyText;
  } catch {
    // keep raw text
  }
  const snippet = detail.slice(0, 260);

  if (status === 401 || status === 403) {
    return new LlmError('AUTH_ERROR', `API 认证失败 (${status}): ${snippet}`, {
      status,
      retryable: false,
    });
  }
  if (status === 429) {
    return new LlmError('RATE_LIMIT', `请求触发限流 (429): ${snippet}`, {
      status,
      retryable: true,
    });
  }
  if (
    (status === 400 || status === 404 || status === 422) &&
    /vision|image_url|multimodal|does not support image|cannot read|image input/i.test(detail)
  ) {
    return new LlmError(
      'VISION_UNSUPPORTED',
      `当前图片模型 (${model}) 不支持图片输入，请在设置中选择支持视觉的多模态模型。原始报错: ${snippet}`,
      { status, retryable: false },
    );
  }
  return new LlmError('API_ERROR', `接口返回错误 (${status}): ${snippet}`, {
    status,
    retryable: status >= 500,
  });
}

function extractMessageText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part === 'object' && 'text' in part) {
          return String((part as { text?: unknown }).text ?? '');
        }
        return '';
      })
      .join('');
  }
  return '';
}

export interface StreamCompletionOptions {
  signal?: AbortSignal;
  onDelta?: (delta: string) => void;
}

export async function streamChatCompletion(
  profile: ModelProfile,
  messages: ChatMessage[],
  options: StreamCompletionOptions = {},
): Promise<string> {
  validateProfile(profile);
  const endpoint = buildChatEndpoint(profile.baseUrl);
  const modelParams = buildModelExtraParams(profile);
  const extraBody = parseExtraBody(profile.extraBodyJson);

  const payload = {
    ...modelParams,
    ...extraBody,
    model: profile.model.trim(),
    messages,
    stream: true,
  };

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: buildHeaders(profile),
      body: JSON.stringify(payload),
      signal: options.signal,
    });
  } catch (err) {
    if (options.signal?.aborted) {
      throw new LlmError('ABORTED', '翻译已取消', { cause: err });
    }
    throw new LlmError(
      'NETWORK_ERROR',
      `无法连接到 ${endpoint}：${err instanceof Error ? err.message : String(err)}`,
      { retryable: true, cause: err },
    );
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw classifyHttpError(response.status, errText, profile.model);
  }

  const contentType = response.headers.get('content-type') || '';

  // Handle providers that return non-streaming JSON even when stream=true
  if (contentType.includes('application/json') || !response.body) {
    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    const text = extractMessageText(data?.choices?.[0]?.message?.content);
    if (text) {
      options.onDelta?.(text);
    }
    return text;
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let sseBuffer = '';
  let fullText = '';

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      sseBuffer += decoder.decode(value, { stream: true });

      const lines = sseBuffer.split(/\r?\n/);
      sseBuffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || line.startsWith(':')) continue;
        if (!line.startsWith('data:')) continue;

        const dataStr = line.slice(5).trim();
        if (dataStr === '[DONE]') {
          return fullText;
        }

        try {
          const parsed = JSON.parse(dataStr) as {
            error?: { message?: string };
            choices?: Array<{
              delta?: { content?: unknown };
              message?: { content?: unknown };
            }>;
          };
          if (parsed.error?.message) {
            throw new LlmError('API_ERROR', parsed.error.message);
          }
          const choice = parsed.choices?.[0];
          const delta = extractMessageText(
            choice?.delta?.content ?? choice?.message?.content,
          );
          if (delta) {
            fullText += delta;
            options.onDelta?.(delta);
          }
        } catch (err) {
          if (err instanceof LlmError) throw err;
          // Ignore malformed keepalive chunk
        }
      }
    }
  } catch (err) {
    if (options.signal?.aborted) {
      throw new LlmError('ABORTED', '翻译已取消', { cause: err });
    }
    if (err instanceof LlmError) throw err;
    throw new LlmError(
      'NETWORK_ERROR',
      `流式读取中断：${err instanceof Error ? err.message : String(err)}`,
      { retryable: true, cause: err },
    );
  }

  // Handle remainder if server omitted trailing newline
  const tail = sseBuffer.trim();
  if (tail.startsWith('data:')) {
    const dataStr = tail.slice(5).trim();
    if (dataStr && dataStr !== '[DONE]') {
      try {
        const parsed = JSON.parse(dataStr) as {
          choices?: Array<{ delta?: { content?: unknown }; message?: { content?: unknown } }>;
        };
        const delta = extractMessageText(
          parsed.choices?.[0]?.delta?.content ?? parsed.choices?.[0]?.message?.content,
        );
        if (delta) {
          fullText += delta;
          options.onDelta?.(delta);
        }
      } catch {
        // ignore
      }
    }
  }

  return fullText;
}

export async function completeChat(
  profile: ModelProfile,
  messages: ChatMessage[],
  options: { signal?: AbortSignal } = {},
): Promise<string> {
  validateProfile(profile);
  const endpoint = buildChatEndpoint(profile.baseUrl);
  const modelParams = buildModelExtraParams(profile);
  const extraBody = parseExtraBody(profile.extraBodyJson);

  const payload = {
    ...modelParams,
    ...extraBody,
    model: profile.model.trim(),
    messages,
    stream: false,
  };

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: buildHeaders(profile),
      body: JSON.stringify(payload),
      signal: options.signal,
    });
  } catch (err) {
    if (options.signal?.aborted) {
      throw new LlmError('ABORTED', '请求已取消', { cause: err });
    }
    throw new LlmError(
      'NETWORK_ERROR',
      `无法连接到 ${endpoint}：${err instanceof Error ? err.message : String(err)}`,
      { retryable: true, cause: err },
    );
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw classifyHttpError(response.status, errText, profile.model);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: unknown } }>;
    error?: { message?: string };
  };
  if (data.error?.message) {
    throw new LlmError('API_ERROR', data.error.message);
  }

  return extractMessageText(data?.choices?.[0]?.message?.content);
}

export async function testConnection(
  profile: ModelProfile,
): Promise<{ ok: boolean; latencyMs: number; reply?: string; error?: string }> {
  const start = Date.now();
  try {
    const reply = await completeChat(profile, [
      { role: 'user', content: 'Reply with OK only.' },
    ]);
    return {
      ok: true,
      latencyMs: Date.now() - start,
      reply: reply.trim().slice(0, 80) || 'OK',
    };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Date.now() - start,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function fetchModels(profile: ModelProfile): Promise<string[]> {
  if (!profile.baseUrl.trim()) {
    throw new LlmError('INVALID_CONFIG', '请先填写 Base URL');
  }
  const endpoint = buildModelsEndpoint(profile.baseUrl);
  const headers: Record<string, string> = {};
  if (profile.apiKey.trim()) {
    headers.Authorization = `Bearer ${profile.apiKey.trim()}`;
  }

  let response: Response;
  try {
    response = await fetch(endpoint, { method: 'GET', headers });
  } catch (err) {
    throw new LlmError(
      'NETWORK_ERROR',
      `拉取模型列表失败：${err instanceof Error ? err.message : String(err)}`,
      { cause: err },
    );
  }

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    throw classifyHttpError(response.status, errText, profile.model);
  }

  const data = (await response.json()) as { data?: Array<{ id?: string }> };
  const ids = (data.data ?? [])
    .map((m) => String(m.id ?? '').trim())
    .filter(Boolean);
  return Array.from(new Set(ids)).sort((a, b) => a.localeCompare(b));
}
