import { slugify } from './utils';
import { excerptFrom } from './markdown';

export type PostInput = {
  title: string;
  slug: string;
  excerpt: string;
  content: string;
  cover_url: string | null;
  cover_alt: string | null;
  category: string;
  tags: string;
  status: 'draft' | 'published' | 'scheduled';
  author: string;
  seo_title: string | null;
  seo_description: string | null;
  /** Editorial keyword list, comma separated. Stored but never emitted as a
   * `<meta name="keywords">` — Google has ignored that tag for years. */
  seo_keywords: string;
  featured: number;
  published_at: string | null;
};

export type ValidationResult =
  | { ok: true; value: PostInput }
  | { ok: false; errors: Record<string, string> };

const str = (v: unknown, max = 5000) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

const VALID_STATUS = new Set(['draft', 'published', 'scheduled']);

/**
 * Normalise + validate a post payload coming from the admin editor.
 * `existingId` is used to allow a post to keep its own slug.
 */
export function validatePostInput(
  raw: Record<string, unknown>,
  opts: { existingSlugOwnerId?: number | null } = {},
): ValidationResult {
  const errors: Record<string, string> = {};

  const title = str(raw.title, 200);
  if (title.length < 3) errors.title = 'Judul minimal 3 karakter.';

  let slug = str(raw.slug, 120);
  if (!slug) slug = slugify(title);
  slug = slugify(slug);
  if (!slug) errors.slug = 'Slug tidak valid.';
  if (slug.length > 90) slug = slug.slice(0, 90);

  const content = typeof raw.content === 'string' ? raw.content : '';
  const rawStatus = str(raw.status, 20);
  const status = (VALID_STATUS.has(rawStatus) ? rawStatus : 'draft') as PostInput['status'];

  if ((status === 'published' || status === 'scheduled') && content.trim().length < 30) {
    errors.content = 'Konten minimal 30 karakter sebelum dipublikasikan.';
  }

  const excerpt = str(raw.excerpt, 400) || excerptFrom(content, 180);

  const tagsRaw = raw.tags;
  const tags = Array.isArray(tagsRaw)
    ? tagsRaw.map((t) => str(t, 40)).filter(Boolean).join(', ')
    : str(tagsRaw, 300)
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean)
        .join(', ');

  const seoTitle = str(raw.seo_title, 120) || null;
  const seoDescription = str(raw.seo_description, 200) || null;

  /* Normalise like tags: split on commas, trim, drop empties, deduplicate.
   * Keeping this as a plain string matches the `tags` convention and avoids a
   * second serialisation format in the same form. */
  const seoKeywords = [...new Set(
    str(raw.seo_keywords, 300)
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean),
  )]
    .slice(0, 12)
    .join(', ');

  if (seoDescription && seoDescription.length > 160) {
    // Soft-trim rather than reject; Google truncates around 158 chars.
    errors.seo_description = 'Deskripsi SEO sebaiknya maksimal 160 karakter.';
  }

  let publishedAt: string | null = null;
  const rawPublished = str(raw.published_at, 40);
  if (rawPublished) {
    const d = new Date(rawPublished);
    if (!Number.isNaN(d.getTime())) publishedAt = d.toISOString().slice(0, 19).replace('T', ' ');
  }
  if (status === 'published' && !publishedAt) {
    publishedAt = new Date().toISOString().slice(0, 19).replace('T', ' ');
  }

  /*
   * A scheduled post needs a real future timestamp. Keeping `published_at` empty
   * is deliberate: it is set only when the editor actually publishes, so the
   * date audit never sees `updated_at < published_at` for a future-dated row.
   */
  let scheduledAt: string | null = null;
  if (status === 'scheduled') {
    /* Ignore any published_at the editor form may still carry. A scheduled article
     * owns its date in `scheduled_at` only; published_at is written by
     * settleScheduled() when the article actually goes live. */
    publishedAt = null;
    const rawScheduled = str(raw.scheduled_at, 40);
    const d = rawScheduled ? new Date(rawScheduled) : new Date(NaN);
    if (Number.isNaN(d.getTime())) {
      errors.scheduled_at = 'Tanggal dan jam penjadwalan wajib diisi.';
    } else if (d.getTime() <= Date.now()) {
      errors.scheduled_at = 'Tanggal penjadwalan harus di masa depan.';
    } else {
      /* datetime-local arrives in the browser's local timezone; D1 stores UTC text. */
      scheduledAt = d.toISOString().slice(0, 19).replace('T', ' ');
    }
  }

  if (Object.keys(errors).length > 0) return { ok: false, errors };

  return {
    ok: true,
    value: {
      title,
      slug,
      excerpt,
      content,
      cover_url: str(raw.cover_url, 600) || null,
      cover_alt: str(raw.cover_alt, 240) || null,
      category: str(raw.category, 80) || 'Tips Belajar',
      tags,
      status,
      author: str(raw.author, 120) || 'English Booster',
      seo_title: seoTitle,
      seo_description: seoDescription,
      seo_keywords: seoKeywords,
      featured: raw.featured ? 1 : 0,
      published_at: publishedAt,
      scheduled_at: scheduledAt,
      noindex: raw.noindex ? 1 : 0,
    },
  };
}

