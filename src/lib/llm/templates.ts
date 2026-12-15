export type TranslationTemplateId =
  | 'auto'
  | 'general'
  | 'paraphrase'
  | 'tech'
  | 'media'
  | 'fiction'
  | 'ebook'
  | 'academic'
  | 'plain'
  | 'finance';

export interface PageContext {
  hostname?: string;
  pathname?: string;
  title?: string;
}

export interface TranslationTemplate {
  id: TranslationTemplateId;
  name: string;
  enName: string;
  description: string;
  promptGuidance: string;
  keywords: string[];
}

export const TRANSLATION_TEMPLATES: TranslationTemplate[] = [
  {
    id: 'general',
    name: '通用翻译',
    enName: 'General',
    description: '兼顾准确度与自然流畅，适合绝大多数日常网页',
    promptGuidance:
      'Translate accurately, clearly, and naturally for general web readers while preserving original meaning, tone, and formatting.',
    keywords: ['general', 'default', '通用', '日常', '标准', '网页'],
  },
  {
    id: 'auto',
    name: '智能适配',
    enName: 'Auto-Select',
    description: '根据当前站点域名、路径与标题自动匹配最佳专家模板',
    promptGuidance:
      'Adapt translation style and terminology to match the webpage domain and subject matter naturally.',
    keywords: ['auto', 'auto-select', 'smart', '智能', '自动', '适配'],
  },
  {
    id: 'paraphrase',
    name: '意译润色专家',
    enName: 'Paraphrase Expert',
    description: '摆脱直译腔，注重目标语言地道表达与行文流畅度',
    promptGuidance:
      'Prioritize idiomatic, fluent expression in the target language over literal word-for-word rendering, rephrasing awkward source syntax smoothly while preserving exact meaning.',
    keywords: ['paraphrase', 'polish', 'fluent', '意译', '润色', '地道', '自然'],
  },
  {
    id: 'tech',
    name: '技术与编程专家',
    enName: 'Technology Expert',
    description: '适配开发文档、GitHub、Hugging Face 与工程博客，保留专有术语',
    promptGuidance:
      'Use precise software engineering and AI/ML terminology. Keep code symbols, APIs, CLI flags, model identifiers, repo slugs, and established acronyms intact; only translate surrounding prose and UI labels.',
    keywords: ['tech', 'technology', 'coding', 'dev', 'ai', 'ml', '技术', '编程', '开发', '文档'],
  },
  {
    id: 'media',
    name: '新闻与社媒专家',
    enName: 'Media Expert',
    description: '适配新闻报道、博客专栏与社交动态，保持紧凑语气与信息密度',
    promptGuidance:
      'Adopt crisp journalistic or conversational social-media phrasing appropriate to the source tone. Preserve headlines, quotes, hashtags, and named entities accurately.',
    keywords: ['media', 'news', 'social', 'x', 'twitter', 'reddit', '新闻', '媒体', '社媒', '资讯'],
  },
  {
    id: 'fiction',
    name: '小说文学专家',
    enName: 'Fiction Translation Expert',
    description: '注重叙事节奏、人物对话口吻、修辞意境与文学色彩',
    promptGuidance:
      'Preserve narrative voice, character dialogue nuance, emotional pacing, and literary imagery. Keep character names and recurring world-building terms consistent.',
    keywords: ['fiction', 'novel', 'story', 'literature', '小说', '文学', '故事', '网文'],
  },
  {
    id: 'ebook',
    name: '电子书与长文专家',
    enName: 'eBook Translation Expert',
    description: '适合长篇书籍、深度随笔与系统性读物，保持上下文术语统一',
    promptGuidance:
      'Maintain cohesive long-form prose rhythm, consistent terminology across sections, and clear paragraph transitions suitable for sustained book reading.',
    keywords: ['ebook', 'book', 'longform', 'essay', '电子书', '长文', '书籍'],
  },
  {
    id: 'academic',
    name: '学术论文专家',
    enName: 'Academic Paper Translation Expert',
    description: '严谨规范的学术表达，保留公式变量、引文标记与专业概念',
    promptGuidance:
      'Use formal, objective academic prose. Preserve mathematical notation, citations, dataset/benchmark names, and standard disciplinary terms accurately.',
    keywords: ['academic', 'paper', 'research', 'arxiv', 'science', '学术', '论文', '科研'],
  },
  {
    id: 'plain',
    name: '通俗易懂专家',
    enName: 'Plain English Expert',
    description: '将复杂晦涩句式拆解为清晰直白的日常语言，降低阅读门槛',
    promptGuidance:
      'Simplify dense or convoluted phrasing into clear, plain, everyday language in the target language without omitting key facts.',
    keywords: ['plain', 'simple', 'easy', '通俗', '易懂', '白话', '简明'],
  },
  {
    id: 'finance',
    name: '财经与商业专家',
    enName: 'Finance & Business Expert',
    description: '精准处理财报指标、宏观经济、市场分析与商业管理术语',
    promptGuidance:
      'Use standard financial, economic, and corporate terminology. Preserve ticker symbols, currencies, percentages, and fiscal periods accurately with a professional analytical tone.',
    keywords: ['finance', 'business', 'market', 'economy', '财经', '金融', '商业', '财报'],
  },
];

const TEMPLATE_MAP = new Map<TranslationTemplateId, TranslationTemplate>(
  TRANSLATION_TEMPLATES.map((t) => [t.id, t]),
);

const ACADEMIC_HOSTS = [
  'arxiv.org',
  'scholar.google.',
  'semanticscholar.org',
  'ieee.org',
  'acm.org',
  'nature.com',
  'science.org',
  'springer.com',
  'sciencedirect.com',
  'pubmed.ncbi.nlm.nih.gov',
  'openreview.net',
  'biorxiv.org',
  'medrxiv.org',
  'aclanthology.org',
  'paperswithcode.com',
];

const TECH_HOSTS = [
  'github.com',
  'gitlab.com',
  'huggingface.co',
  'stackoverflow.com',
  'stackexchange.com',
  'developer.mozilla.org',
  'npmjs.com',
  'pypi.org',
  'crates.io',
  'kubernetes.io',
  'docker.com',
  'aws.amazon.com',
  'cloud.google.com',
  'learn.microsoft.com',
  'vercel.com',
  'cloudflare.com',
  'rust-lang.org',
  'python.org',
  'typescriptlang.org',
  'react.dev',
  'vuejs.org',
  'news.ycombinator.com',
  'lobste.rs',
  'dev.to',
  'kaggle.com',
  'openai.com',
  'anthropic.com',
  'deepmind.google',
];

const MEDIA_HOSTS = [
  'x.com',
  'twitter.com',
  'reddit.com',
  'threads.net',
  'bsky.app',
  'youtube.com',
  'nytimes.com',
  'theguardian.com',
  'bbc.com',
  'bbc.co.uk',
  'reuters.com',
  'bloomberg.com',
  'theverge.com',
  'techcrunch.com',
  'wired.com',
  'arstechnica.com',
  'substack.com',
  'medium.com',
  'cnn.com',
  'washingtonpost.com',
  'wsj.com',
  'economist.com',
];

const FINANCE_HOSTS = [
  'finance.yahoo.com',
  'seekingalpha.com',
  'investopedia.com',
  'coindesk.com',
  'cointelegraph.com',
  'binance.com',
  'tradingview.com',
  'sec.gov',
  'ft.com',
  'marketwatch.com',
  'cnbc.com',
];

const FICTION_HOSTS = [
  'archiveofourown.org',
  'fanfiction.net',
  'royalroad.com',
  'wattpad.com',
  'webnovel.com',
  'novelupdates.com',
  'syosetu.com',
  'kakuyomu.jp',
  'gutenberg.org',
];

function matchesHostList(hostname: string, list: string[]): boolean {
  return list.some((pattern) => {
    if (pattern.endsWith('.')) {
      return hostname.startsWith(pattern) || hostname.includes('.' + pattern);
    }
    return hostname === pattern || hostname.endsWith('.' + pattern);
  });
}

export function isValidTemplateId(val: unknown): val is TranslationTemplateId {
  return typeof val === 'string' && TEMPLATE_MAP.has(val as TranslationTemplateId);
}

export function getTranslationTemplate(id: TranslationTemplateId): TranslationTemplate {
  return TEMPLATE_MAP.get(id) ?? TRANSLATION_TEMPLATES[0]!;
}

export function resolveEffectiveTemplateId(
  selected: TranslationTemplateId,
  pageContext?: PageContext,
): Exclude<TranslationTemplateId, 'auto'> {
  if (selected !== 'auto') {
    return selected;
  }

  const host = (pageContext?.hostname ?? '').trim().toLowerCase();
  const path = (pageContext?.pathname ?? '').trim().toLowerCase();
  const title = (pageContext?.title ?? '').trim().toLowerCase();

  if (
    matchesHostList(host, ACADEMIC_HOSTS) ||
    ((path.startsWith('/abs/') || path.startsWith('/pdf/')) &&
      (host.includes('arxiv') || /paper|abstract|proceedings|journal|doi/.test(title)))
  ) {
    return 'academic';
  }

  if (
    matchesHostList(host, TECH_HOSTS) ||
    /^(docs|dev|developer)\./.test(host) ||
    /\/(docs|api|reference|guide)(\/|$)/.test(path)
  ) {
    return 'tech';
  }

  if (matchesHostList(host, FINANCE_HOSTS)) {
    return 'finance';
  }

  if (matchesHostList(host, MEDIA_HOSTS)) {
    return 'media';
  }

  if (matchesHostList(host, FICTION_HOSTS)) {
    return 'fiction';
  }

  return 'general';
}

export function filterTranslationTemplates(query: string): TranslationTemplate[] {
  const q = query.trim().toLowerCase();
  if (!q) return TRANSLATION_TEMPLATES;
  return TRANSLATION_TEMPLATES.filter((t) => {
    if (t.name.toLowerCase().includes(q)) return true;
    if (t.enName.toLowerCase().includes(q)) return true;
    if (t.description.toLowerCase().includes(q)) return true;
    return t.keywords.some((kw) => kw.toLowerCase().includes(q));
  });
}
