import { getLanguageDisplayName } from '../storage';
import {
  getTranslationTemplate,
  resolveEffectiveTemplateId,
  type PageContext,
  type TranslationTemplateId,
} from './templates';
import type { ChatMessage, TextBatchItem } from './types';

export interface TranslationPromptOptions {
  templateId?: TranslationTemplateId;
  pageContext?: PageContext;
  customSystemPrompt?: string;
}

function normalizePromptOptions(
  options?: TranslationPromptOptions | string,
): TranslationPromptOptions {
  if (typeof options === 'string') {
    return { customSystemPrompt: options };
  }
  return options ?? {};
}

function formatPageContextLine(pageContext?: PageContext): string {
  const title = pageContext?.title?.trim();
  const host = pageContext?.hostname?.trim();
  if (title && host) {
    return `Webpage context: ${title.slice(0, 120)} (${host})`;
  }
  if (host) {
    return `Webpage context: ${host}`;
  }
  if (title) {
    return `Webpage context: ${title.slice(0, 120)}`;
  }
  return '';
}

export function buildBatchTranslationMessages(
  items: TextBatchItem[],
  targetLangCode: string,
  options?: TranslationPromptOptions | string,
): ChatMessage[] {
  const opts = normalizePromptOptions(options);
  const targetLang = getLanguageDisplayName(targetLangCode);
  const effectiveId = resolveEffectiveTemplateId(
    opts.templateId ?? 'general',
    opts.pageContext,
  );
  const template = getTranslationTemplate(effectiveId);
  const contextLine = formatPageContextLine(opts.pageContext);
  const extraInstruction = opts.customSystemPrompt?.trim()
    ? `Additional user preference: ${opts.customSystemPrompt.trim()}`
    : '';

  const system = [
    `You are a professional website translator (${template.enName}). Translate every numbered segment accurately and naturally into ${targetLang} (${targetLangCode}).`,
    `Style & domain guidance: ${template.promptGuidance}`,
    contextLine,
    'Strict output format rules:',
    '1. Translate EVERY segment in order from the input without skipping, merging, or renumbering any index.',
    '2. Preserve each segment marker EXACTLY on its own line in the form <<<index>>> (for example <<<0>>>).',
    '3. Output the translated text immediately following its <<<index>>> marker.',
    '4. Keep code identifiers, URLs, product/brand names, and numbers intact when appropriate.',
    '5. Do NOT output explanations, apologies, notes, or markdown code fences around the whole response.',
    extraInstruction,
  ]
    .filter(Boolean)
    .join('\n');

  const user = items.map((item) => `<<<${item.index}>>>\n${item.text}`).join('\n\n');

  return [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];
}

export function buildSelectionMessages(
  text: string,
  targetLangCode: string,
  options?: TranslationPromptOptions | string,
): ChatMessage[] {
  const opts = normalizePromptOptions(options);
  const targetLang = getLanguageDisplayName(targetLangCode);
  const effectiveId = resolveEffectiveTemplateId(
    opts.templateId ?? 'general',
    opts.pageContext,
  );
  const template = getTranslationTemplate(effectiveId);
  const extra = opts.customSystemPrompt?.trim()
    ? `\nAdditional user preference: ${opts.customSystemPrompt.trim()}`
    : '';

  return [
    {
      role: 'system',
      content: `Translate the user's text cleanly and naturally into ${targetLang} (${targetLangCode}) following the ${template.enName} profile: ${template.promptGuidance} Return ONLY the translation without extra commentary.${extra}`,
    },
    {
      role: 'user',
      content: text,
    },
  ];
}

export function buildImageTranslationMessages(
  imageDataUrl: string,
  targetLangCode: string,
): ChatMessage[] {
  const targetLang = getLanguageDisplayName(targetLangCode);
  const system = [
    `You are an OCR and image translation engine. Detect every readable text region in the image and translate it into ${targetLang} (${targetLangCode}).`,
    'Return ONLY a single valid JSON object with no markdown fences and no surrounding prose:',
    '{"blocks":[{"bbox":[ymin,xmin,ymax,xmax],"original":"...","translated":"..."}]}',
    'Rules:',
    '1. bbox must use integer coordinates normalized to 0..1000 relative to the full image (top=0, left=0, bottom=1000, right=1000).',
    '2. Group closely related lines that form one paragraph, label, or speech bubble into one block.',
    '3. If the image contains no readable text, return {"blocks":[]}.',
    '4. Translate naturally and concisely so the text fits cleanly in the original region.',
  ].join('\n');

  return [
    { role: 'system', content: system },
    {
      role: 'user',
      content: [
        {
          type: 'text',
          text: `Detect all text in this image and translate to ${targetLang}. Output JSON only.`,
        },
        {
          type: 'image_url',
          image_url: { url: imageDataUrl, detail: 'high' },
        },
      ],
    },
  ];
}
