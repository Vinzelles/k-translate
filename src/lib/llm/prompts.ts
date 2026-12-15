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
    '4. When the input contains inline markup tags (<t0>...</t0>) or self-closing placeholders (<x0/>), preserve those exact tags and placeholders in their natural target-language positions without renaming or dropping them.',
    '5. Keep code identifiers, URLs, product/brand names, and numbers intact when appropriate.',
    '6. Do NOT output explanations, apologies, notes, or markdown code fences around the whole response.',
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

  const hasInlineTags = /<\/?t\d+>|<x\d+\s*\/?>/i.test(text);
  const markupRule = hasInlineTags
    ? ' Preserve any inline markup tags (<t0>...</t0>) and self-closing placeholders (<x0/>) in their natural target-language positions.'
    : '';

  return [
    {
      role: 'system',
      content: `Translate the user's text cleanly and naturally into ${targetLang} (${targetLangCode}) following the ${template.enName} profile: ${template.promptGuidance}${markupRule} Return ONLY the translation without extra commentary.${extra}`,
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
  options?: { imageWidth?: number; imageHeight?: number },
): ChatMessage[] {
  const targetLang = getLanguageDisplayName(targetLangCode);
  const dimHint =
    options?.imageWidth && options?.imageHeight
      ? `The input image is ${options.imageWidth}px wide by ${options.imageHeight}px tall.`
      : '';
  const system = [
    `You are an OCR and image translation engine. Detect every readable text region in the image and translate it into ${targetLang} (${targetLangCode}).`,
    dimHint,
    'Return ONLY a single valid JSON object with no markdown fences and no surrounding prose:',
    '{"blocks":[{"xmin":0,"ymin":0,"xmax":1000,"ymax":1000,"orientation":"horizontal","original":"...","translated":"..."}]}',
    'Rules:',
    '1. Use explicit integer coordinates normalized to 0..1000 relative to the full image: xmin=left (0..1000), ymin=top (0..1000), xmax=right (0..1000), ymax=bottom (0..1000), with xmin < xmax and ymin < ymax.',
    '2. Set orientation to "vertical" ONLY for vertical top-to-bottom text columns (such as vertical Japanese or Chinese captions), otherwise set "horizontal".',
    '3. Group closely related lines that form one headline, subtitle banner, paragraph, label, or speech bubble into one block (do not split a single continuous line into tiny fragments).',
    '4. Skip tiny unreadable watermarks, bare timestamps (like "2:56"), or pure logos with no meaningful text.',
    '5. If the image contains no readable text, return {"blocks":[]}.',
    '6. Translate naturally and concisely so the translation fits cleanly inside the original bounding box.',
  ]
    .filter(Boolean)
    .join('\n');

  return [
    { role: 'system', content: system },
    {
      role: 'user',
      content: [
        {
          type: 'text',
          text: `Detect all text in this image and translate to ${targetLang}. Output JSON only using xmin, ymin, xmax, ymax (0..1000).`,
        },
        {
          type: 'image_url',
          image_url: { url: imageDataUrl, detail: 'high' },
        },
      ],
    },
  ];
}
