import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildChatEndpoint,
  buildModelExtraParams,
  buildModelsEndpoint,
  completeChat,
  fetchModels,
  parseExtraBody,
  resolveReasoningProtocol,
  streamChatCompletion,
} from '../src/lib/llm/openai-client';
import { LlmError } from '../src/lib/llm/types';
import type { ModelProfile } from '../src/lib/storage';

const baseProfile: ModelProfile = {
  id: 'test',
  name: 'Test',
  baseUrl: 'https://api.example.com/v1',
  apiKey: 'sk-test-123',
  model: 'gpt-5-mini',
  supportsVision: true,
  contextWindow: 400000,
  maxOutputTokens: 0,
  reasoningEffort: 'default',
  reasoningProtocol: 'auto',
  extraBodyJson: '',
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('openai-client helpers', () => {
  it('normalizes chat and models endpoints', () => {
    expect(buildChatEndpoint('https://api.openai.com/v1/')).toBe(
      'https://api.openai.com/v1/chat/completions',
    );
    expect(buildChatEndpoint('https://custom.host/v1/chat/completions')).toBe(
      'https://custom.host/v1/chat/completions',
    );
    expect(buildModelsEndpoint('https://api.openai.com/v1/chat/completions')).toBe(
      'https://api.openai.com/v1/models',
    );
  });

  it('parses extraBody and strips protected keys', () => {
    expect(
      parseExtraBody('{"enable_thinking":false,"messages":[],"stream":false}'),
    ).toEqual({ enable_thinking: false });
    expect(() => parseExtraBody('[1,2]')).toThrow(LlmError);
    expect(() => parseExtraBody('{bad')).toThrow(LlmError);
  });

  it('resolves reasoning protocols and builds model extra params across providers', () => {
    expect(resolveReasoningProtocol(baseProfile)).toBe('openai');
    expect(
      resolveReasoningProtocol({
        ...baseProfile,
        baseUrl: 'https://openrouter.ai/api/v1',
      }),
    ).toBe('openrouter');
    expect(
      resolveReasoningProtocol({
        ...baseProfile,
        baseUrl: 'https://api.siliconflow.cn/v1',
      }),
    ).toBe('thinking-toggle');
    expect(
      resolveReasoningProtocol({
        ...baseProfile,
        baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      }),
    ).toBe('thinking-toggle');

    expect(
      buildModelExtraParams({
        ...baseProfile,
        reasoningEffort: 'off',
        reasoningProtocol: 'openai',
      }),
    ).toEqual({ reasoning_effort: 'none' });

    expect(
      buildModelExtraParams({
        ...baseProfile,
        reasoningEffort: 'minimal',
        reasoningProtocol: 'openai',
        maxOutputTokens: 8192,
      }),
    ).toEqual({
      reasoning_effort: 'minimal',
      max_completion_tokens: 8192,
    });

    expect(
      buildModelExtraParams({
        ...baseProfile,
        baseUrl: 'https://openrouter.ai/api/v1',
        model: 'google/gemini-2.5-flash',
        reasoningEffort: 'off',
        maxOutputTokens: 16384,
      }),
    ).toEqual({
      reasoning: { enabled: false },
      max_tokens: 16384,
    });

    expect(
      buildModelExtraParams({
        ...baseProfile,
        baseUrl: 'https://api.siliconflow.cn/v1',
        model: 'Qwen/Qwen3-32B',
        reasoningEffort: 'low',
      }),
    ).toEqual({
      enable_thinking: true,
      thinking_budget: 4096,
    });

    expect(
      buildModelExtraParams({
        ...baseProfile,
        baseUrl: 'https://api.siliconflow.cn/v1',
        model: 'Qwen/Qwen3-32B',
        reasoningEffort: 'off',
      }),
    ).toEqual({
      enable_thinking: false,
    });
  });

  it('streams SSE deltas, omits temperature, and lets extraBody override auto params', async () => {
    const encoder = new TextEncoder();
    const sseBody = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(
          encoder.encode('data: {"choices":[{"delta":{"content":"你"}}]}\n\n'),
        );
        controller.enqueue(
          encoder.encode('data: {"choices":[{"delta":{"content":"好"}}]}\n\ndata: [DONE]\n'),
        );
        controller.close();
      },
    });

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(sseBody, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const deltas: string[] = [];
    const result = await streamChatCompletion(
      {
        ...baseProfile,
        reasoningEffort: 'minimal',
        maxOutputTokens: 4096,
        extraBodyJson: '{"reasoning_effort": "low"}',
      },
      [{ role: 'user', content: 'Hello' }],
      { onDelta: (d) => deltas.push(d) },
    );

    expect(result).toBe('你好');
    expect(deltas).toEqual(['你', '好']);

    const reqInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const sent = JSON.parse(String(reqInit.body));
    expect(sent.temperature).toBeUndefined();
    expect(sent.reasoning_effort).toBe('low');
    expect(sent.max_completion_tokens).toBe(4096);
    expect(sent.stream).toBe(true);
  });

  it('omits temperature in completeChat as well', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ choices: [{ message: { content: 'OK' } }] }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const reply = await completeChat(
      { ...baseProfile, model: 'deepseek-chat', maxOutputTokens: 8192 },
      [{ role: 'user', content: 'hi' }],
    );
    expect(reply).toBe('OK');

    const reqInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const sent = JSON.parse(String(reqInit.body));
    expect(sent.temperature).toBeUndefined();
    expect(sent.max_tokens).toBe(8192);
    expect(sent.stream).toBe(false);
  });

  it('classifies vision unsupported error cleanly', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ error: { message: 'This model does not support image_url input' } }),
          { status: 400 },
        ),
      ),
    );

    await expect(
      streamChatCompletion(baseProfile, [{ role: 'user', content: 'hi' }]),
    ).rejects.toMatchObject({
      code: 'VISION_UNSUPPORTED',
    });
  });

  it('fetches and sorts model list', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({ data: [{ id: 'z-model' }, { id: 'a-model' }, { id: 'a-model' }] }),
          { status: 200 },
        ),
      ),
    );

    const models = await fetchModels(baseProfile);
    expect(models).toEqual(['a-model', 'z-model']);
  });
});
