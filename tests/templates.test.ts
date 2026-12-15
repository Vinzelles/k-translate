import { describe, expect, it } from 'vitest';
import { buildTextCacheKey } from '../src/lib/cache';
import {
  buildBatchTranslationMessages,
  buildSelectionMessages,
} from '../src/lib/llm/prompts';
import {
  filterTranslationTemplates,
  resolveEffectiveTemplateId,
} from '../src/lib/llm/templates';
import {
  CURRENT_SETTINGS_VERSION,
  DEFAULT_PROFILES,
  DEFAULT_SETTINGS,
  computeEffectiveBatchLimits,
  mergeSettings,
} from '../src/lib/storage';

describe('translation templates', () => {
  it('auto-selects appropriate template from domain and path context', () => {
    expect(
      resolveEffectiveTemplateId('auto', {
        hostname: 'huggingface.co',
        pathname: '/MirkoCovizzi/Qwen3.8-27B-QUASAR-NVFP4-NInfer',
      }),
    ).toBe('tech');
    expect(
      resolveEffectiveTemplateId('auto', { hostname: 'github.com' }),
    ).toBe('tech');
    expect(
      resolveEffectiveTemplateId('auto', {
        hostname: 'arxiv.org',
        pathname: '/abs/2608.13966',
      }),
    ).toBe('academic');
    expect(
      resolveEffectiveTemplateId('auto', { hostname: 'www.nytimes.com' }),
    ).toBe('media');
    expect(
      resolveEffectiveTemplateId('auto', { hostname: 'finance.yahoo.com' }),
    ).toBe('finance');
    expect(
      resolveEffectiveTemplateId('auto', { hostname: 'archiveofourown.org' }),
    ).toBe('fiction');
    expect(
      resolveEffectiveTemplateId('auto', { hostname: 'example.com' }),
    ).toBe('general');
    expect(
      resolveEffectiveTemplateId('academic', { hostname: 'github.com' }),
    ).toBe('academic');
  });

  it('filters templates by Chinese and English search queries', () => {
    expect(filterTranslationTemplates('学术').map((t) => t.id)).toContain(
      'academic',
    );
    expect(filterTranslationTemplates('Fiction').map((t) => t.id)).toContain(
      'fiction',
    );
    expect(filterTranslationTemplates('Technology').map((t) => t.id)).toContain(
      'tech',
    );
    expect(filterTranslationTemplates('')).toHaveLength(10);
  });

  it('injects template guidance and webpage context into batch prompt', () => {
    const messages = buildBatchTranslationMessages(
      [{ index: 0, text: 'Speculative decoding accelerates inference.' }],
      'zh-CN',
      {
        templateId: 'auto',
        pageContext: {
          hostname: 'huggingface.co',
          pathname: '/models',
          title: 'Qwen3.8 Model Card',
        },
      },
    );
    const system = String(messages[0]?.content ?? '');
    expect(system).toContain('Technology Expert');
    expect(system).toContain('huggingface.co');
    expect(system).toContain('Qwen3.8 Model Card');
  });

  it('includes inline markup guidance in selection messages only when input contains tags', () => {
    const plain = buildSelectionMessages('Plain sentence.', 'zh-CN');
    expect(String(plain[0]?.content ?? '')).not.toContain('<t0>');

    const rich = buildSelectionMessages('Call <x0/> via <t1>CLI</t1>.', 'zh-CN');
    expect(String(rich[0]?.content ?? '')).toContain('<t0>...</t0>');
    expect(String(rich[0]?.content ?? '')).toContain('<x0/>');
  });
});

describe('settings migration & dynamic batch limits', () => {
  it('migrates legacy v1 defaults to v2 while preserving custom user values', () => {
    const migrated = mergeSettings({
      concurrency: 3,
      batchMaxChars: 1400,
      batchMaxItems: 10,
      profiles: [
        {
          id: 'p1',
          name: 'Legacy',
          baseUrl: 'https://api.openai.com/v1',
          apiKey: 'sk-123',
          model: 'gpt-4o-mini',
          supportsVision: true,
          extraBodyJson: '',
          temperature: 0.4,
        } as never,
      ],
    });

    expect(migrated.settingsVersion).toBe(CURRENT_SETTINGS_VERSION);
    expect(migrated.concurrency).toBe(1);
    expect(migrated.batchMaxChars).toBe(12000);
    expect(migrated.batchMaxItems).toBe(80);
    expect(migrated.translationTemplate).toBe('auto');
    expect(migrated.profiles[0]?.contextWindow).toBe(262144);
    expect(migrated.profiles[0]?.reasoningEffort).toBe('default');
    expect(
      (migrated.profiles[0] as unknown as Record<string, unknown>).temperature,
    ).toBeUndefined();

    const customPreserved = mergeSettings({
      concurrency: 4,
      batchMaxChars: 24000,
      batchMaxItems: 120,
    });
    expect(customPreserved.concurrency).toBe(4);
    expect(customPreserved.batchMaxChars).toBe(24000);
    expect(customPreserved.batchMaxItems).toBe(120);
  });

  it('scales effective batch limits cleanly for smaller and larger context windows', () => {
    const baseProfile = DEFAULT_PROFILES[0]!;
    const settings = { ...DEFAULT_SETTINGS, batchMaxChars: 48000, batchMaxItems: 100 };

    expect(
      computeEffectiveBatchLimits(settings, { ...baseProfile, contextWindow: 8192 })
        .maxChars,
    ).toBe(5120);
    expect(
      computeEffectiveBatchLimits(settings, { ...baseProfile, contextWindow: 16384 })
        .maxChars,
    ).toBe(10240);
    expect(
      computeEffectiveBatchLimits(settings, { ...baseProfile, contextWindow: 32768 })
        .maxChars,
    ).toBe(20480);
    expect(
      computeEffectiveBatchLimits(settings, { ...baseProfile, contextWindow: 262144 })
        .maxChars,
    ).toBe(48000);
    expect(
      computeEffectiveBatchLimits(settings, {
        ...baseProfile,
        contextWindow: 262144,
        maxOutputTokens: 4096,
      }).maxChars,
    ).toBe(9011);
  });

  it('produces distinct text cache keys for different templates and prompts', () => {
    const k1 = buildTextCacheKey('Hello world', 'zh-CN', 'gpt-5-mini', 'general|');
    const k2 = buildTextCacheKey('Hello world', 'zh-CN', 'gpt-5-mini', 'academic|');
    const k3 = buildTextCacheKey('Hello world', 'zh-CN', 'gpt-5-mini', 'general|abc');
    expect(k1).not.toBe(k2);
    expect(k1).not.toBe(k3);
  });
});
