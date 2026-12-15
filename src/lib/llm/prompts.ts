import { getLanguageDisplayName } from '../storage';
import type { ChatMessage, TextBatchItem } from './types';

export function buildBatchTranslationMessages(
  items: TextBatchItem[],
  targetLangCode: string,
  customSystemPrompt?: string,
): ChatMessage[] {
  const targetLang = getLanguageDisplayName(targetLangCode);
  const extraInstruction = customSystemPrompt?.trim()
    ? `\nAdditional user preference: ${customSystemPrompt.trim()}`
    : '';

  const system = [
    `You are a professional website translator. Translate each numbered segment accurately and naturally into ${targetLang} (${targetLangCode}).`,
    'Strict output format rules:',
    '1. Preserve each segment marker EXACTLY on its own line in the form <<<index>>> (for example <<<0>>>).',
    '2. Output the translated text immediately following its <<<index>>> marker.',
    '3. Keep code identifiers, URLs, product/brand names, and numbers intact when appropriate.',
    '4. Do NOT output explanations, apologies, notes, or markdown code fences around the whole response.',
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
  customSystemPrompt?: string,
): ChatMessage[] {
  const targetLang = getLanguageDisplayName(targetLangCode);
  const extra = customSystemPrompt?.trim() ? `\n${customSystemPrompt.trim()}` : '';
  return [
    {
      role: 'system',
      content: `Translate the user's text cleanly and naturally into ${targetLang} (${targetLangCode}). Return ONLY the translation without extra commentary.${extra}`,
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
