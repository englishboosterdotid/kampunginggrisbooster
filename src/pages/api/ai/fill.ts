export const prerender = false;

import type { APIRoute } from 'astro';
import { getDb, getSettings } from '../../../lib/db';
import { generateDraft, type AiEnv } from '../../../lib/ai';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

/**
 * Batch-fills bodies for posts that were imported without content.
 *
 * Why a Worker route instead of a local script: the Workers AI binding only
 * exists inside the runtime. Calling the REST API from Node would need
 * `Workers AI: Read` on the Cloudflare token, which this project's token does
 * not have — and the binding needs no key at all.
 *
 * It is deliberately one-post-per-request and synchronous. Workers cap CPU and
 * wall time, so a request that generated 20 articles would be killed midway
 * with no record of which ones completed. The caller loops instead.
 *
 * Guarded by the session (middleware blocks unauthenticated non-GET /api), so
 * this cannot be used by the public to burn AI quota.
 */
export const GET: APIRoute = async ({ locals }) => {
  // Status only: how many posts still need a body. Handy for scripting the loop.
  const db = getDb(locals);
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM posts WHERE length(trim(content)) = 0`)
    .first<{ n: number }>();

  return json({ missing: row?.n ?? 0 });
};

export const POST: APIRoute = async ({ request, locals }) => {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Payload tidak valid.' }, 400);
  }

  const slug = typeof body.slug === 'string' ? body.slug.trim() : '';
  if (!slug) return json({ error: 'Slug wajib diisi.' }, 400);

  const length = body.length === 'short' || body.length === 'long' ? body.length : 'medium';
  const db = getDb(locals);

  const post = await db
    .prepare(`SELECT id, slug, title, category, excerpt, content FROM posts WHERE slug = ? LIMIT 1`)
    .bind(slug)
    .first<{
      id: number;
      slug: string;
      title: string;
      category: string;
      excerpt: string;
      content: string;
    }>();

  if (!post) return json({ error: 'Artikel tidak ditemukan.' }, 404);

  // Never overwrite an article that already has a body — that would destroy
  // hand-written content on a re-run. Use ?force to override.
  if (post.content.trim().length > 0 && body.force !== true) {
    return json({ ok: true, skipped: true, reason: 'sudah berisi', slug }, 200);
  }

  const runtimeEnv = (locals.runtime?.env ?? {}) as AiEnv & { AI?: unknown };
  const settings = await getSettings(db);
  const aiEnv: AiEnv = {
    AI: runtimeEnv.AI as AiEnv['AI'],
    GEMINI_API_KEY:
      settings.gemini_api_key || (runtimeEnv as { GEMINI_API_KEY?: string }).GEMINI_API_KEY,
  };

  try {
    const result = await generateDraft(aiEnv, {
      topic: post.title,
      category: post.category,
      tone: 'ramah dan praktis',
      audience: 'pelajar dan calon peserta kursus bahasa Inggris di Indonesia',
      length,
      language: 'id',
    });

    const draft = result.draft;

    // Keep the title and slug from the CSV: they are the client's original
    // titles, and changing them would break links and the import mapping.
    //
    // `updated_at` deliberately does NOT become "now" on a first fill. Filling an
    // empty body is that article's publication, so the honest timestamp is
    // `published_at` (resolved in SQL so it follows the row's own value). Writing
    // `now` made every bulk-generated article claim it was modified on import day,
    // which pushed 30+ identical `<lastmod>` values into the sitemap and the same
    // `dateModified` into every JSON-LD block — a pattern search engines read as
    // auto-generated churn, after which they discount the timestamp entirely.
    // A real edit (body already existed) still gets `now`.
    //
    // The decision is made in JS from `post.content` (read above, before the
    // UPDATE) rather than with a CASE on the row: SQLite evaluates SET
    // expressions against the original row, but relying on that is a subtlety
    // nobody should have to re-derive while reading this.
    const isFirstFill = post.content.trim().length === 0;
    const timestampSql = isFirstFill
      ? `COALESCE(published_at, created_at, datetime('now'))`
      : `datetime('now')`;

    await db
      .prepare(
        `UPDATE posts SET
           content = ?, excerpt = ?, tags = ?,
           seo_title = ?, seo_description = ?,
           updated_at = ${timestampSql}
         WHERE slug = ?`,
      )
      .bind(
        draft.content,
        draft.excerpt || post.excerpt || '',
        draft.tags || '',
        draft.seo_title || post.title,
        draft.seo_description || draft.excerpt || '',
        slug,
      )
      .run();

    return json({
      ok: true,
      slug,
      provider: result.provider,
      words: result.words,
      target: result.target,
      short: result.short,
    });
  } catch (err) {
    console.error('ai fill failed', slug, err);
    return json(
      { error: err instanceof Error ? err.message : 'Gagal membuat isi artikel.', slug },
      502,
    );
  }
};
