export const prerender = false;

import type { APIRoute } from 'astro';
import { getDb, getAllPosts } from '../../lib/db';
import { validatePostInput } from '../../lib/postInput';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

export const GET: APIRoute = async ({ url, locals }) => {
  try {
    const db = getDb(locals);
    const result = await getAllPosts(db, {
      status: url.searchParams.get('status') ?? 'all',
      q: url.searchParams.get('q') ?? undefined,
      // Without this the endpoint silently stops honouring `?page=`, and a
      // client that pages through results gets the same first 25 rows forever.
      page: Number(url.searchParams.get('page') ?? '1') || 1,
      perPage: url.searchParams.get('perPage') ? Number(url.searchParams.get('perPage')) : undefined,
    });
    return json({
      posts: result.posts,
      // Echoed so clients can render "51–75 dari 193" without a second call.
      meta: {
        total: result.total,
        page: result.page,
        perPage: result.perPage,
        totalPages: result.totalPages,
      },
    });
  } catch (err) {
    console.error('list posts failed', err);
    return json({ error: 'Gagal memuat artikel.' }, 500);
  }
};

export const POST: APIRoute = async ({ request, locals }) => {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Payload tidak valid.' }, 400);
  }

  const result = validatePostInput(body);
  if (!result.ok) return json({ error: 'Validasi gagal.', fields: result.errors }, 422);

  const p = result.value;

  try {
    const db = getDb(locals);
    const clash = await db
      .prepare(`SELECT id FROM posts WHERE slug = ? LIMIT 1`)
      .bind(p.slug)
      .first<{ id: number }>();
    if (clash) {
      return json({ error: 'Slug sudah digunakan artikel lain.', fields: { slug: 'Slug sudah dipakai.' } }, 409);
    }

    const res = await db
      .prepare(
        `INSERT INTO posts
          (slug, title, excerpt, content, cover_url, cover_alt, category, tags, status, author,
           seo_title, seo_description, seo_keywords, featured, published_at, scheduled_at, noindex)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        p.slug, p.title, p.excerpt, p.content, p.cover_url, p.cover_alt, p.category, p.tags,
        p.status, p.author, p.seo_title, p.seo_description, p.seo_keywords, p.featured, p.published_at, p.scheduled_at, p.noindex,
      )
      .run();

    return json({ ok: true, id: res.meta.last_row_id, slug: p.slug }, 201);
  } catch (err) {
    console.error('create post failed', err);
    return json({ error: 'Gagal menyimpan artikel.' }, 500);
  }
};
