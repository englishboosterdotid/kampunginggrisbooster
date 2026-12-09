import MarkdownIt from 'markdown-it';

/** Turn a heading into a URL-friendly anchor. */
export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s-]/g, '')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .slice(0, 70) || 'section';
}

const md = new MarkdownIt({
  html: false, // never trust author-supplied HTML
  linkify: true,
  typographer: true,
  breaks: false,
});

// External links open in a new tab with a safe rel.
const defaultLinkOpen =
  md.renderer.rules.link_open ??
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));

md.renderer.rules.link_open = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  const href = token.attrGet('href') ?? '';
  if (/^https?:\/\//i.test(href)) {
    token.attrSet('target', '_blank');
    token.attrSet('rel', 'noopener noreferrer');
  }
  return defaultLinkOpen(tokens, idx, options, env, self);
};

// Lazy-load images + add decoding hints.
md.renderer.rules.image = (tokens, idx, options, _env, self) => {
  const token = tokens[idx];
  token.attrSet('loading', 'lazy');
  token.attrSet('decoding', 'async');
  return self.renderToken(tokens, idx, options);
};

export type TocItem = { id: string; text: string; level: number };

/**
 * Render Markdown to HTML and collect an H2/H3 table of contents.
 */
export function renderMarkdown(source: string): { html: string; toc: TocItem[] } {
  const env = {};
  const tokens = md.parse(source ?? '', env);
  const toc: TocItem[] = [];
  const used = new Map<string, number>();

  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.type !== 'heading_open') continue;
    const level = Number(token.tag.replace('h', ''));
    if (level !== 2 && level !== 3) continue;

    const inline = tokens[i + 1];
    const text = inline?.content?.trim() ?? '';
    if (!text) continue;

    let id = slugifyHeading(text);
    const seen = used.get(id) ?? 0;
    used.set(id, seen + 1);
    if (seen > 0) id = `${id}-${seen + 1}`;

    token.attrSet('id', id);
    toc.push({ id, text, level });
  }

  return { html: md.renderer.render(tokens, md.options, env), toc };
}

/** Approximate reading time in minutes (Indonesian: ~200 wpm). */
export function readingTime(source: string): number {
  const words = (source ?? '').trim().split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 200));
}

/** Plain-text excerpt derived from Markdown. */
export function excerptFrom(source: string, length = 160): string {
  const text = (source ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[#>*_`~-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return text.length > length ? `${text.slice(0, length).trimEnd()}…` : text;
}
