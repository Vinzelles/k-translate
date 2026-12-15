import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  buildChatEndpoint,
  buildModelsEndpoint,
  fetchModels,
  parseExtraBody,
  streamChatCompletion,
} from '../src/lib/llm/openai-client';
import { LlmError } from '../src/lib/llm/types';
import type { ModelProfile } from '../src/lib/storage';

const baseProfile: ModelProfile = {
  id: 'test',
  name: 'Test',
  baseUrl: 'https://api.example.com/v1',
  apiKey: 'sk-test-123',
  model: 'gpt-4o-mini',
  supportsVision: true,
  temperature: 0.2,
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

  it('streams SSE deltas and merges extraBody', async () => {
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
      { ...baseProfile, extraBodyJson: '{"enable_thinking": false}' },
      [{ role: 'user', content: 'Hello' }],
      { onDelta: (d) => deltas.push(d) },
    );

    expect(result).toBe('你好');
    expect(deltas).toEqual(['你', '好']);

    const reqInit = fetchMock.mock.calls[0]?.[1] as RequestInit;
    const sent = JSON.parse(String(reqInit.body));
    expect(sent.enable_thinking).toBe(false);
    expect(sent.stream).toBe(true);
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
