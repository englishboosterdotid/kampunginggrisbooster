export const prerender = false;

import type { APIRoute } from 'astro';
import { getDb, getPostById } from '../../../lib/db';
import { validatePostInput } from '../../../lib/postInput';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

export const GET: APIRoute = async ({ params, locals }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id)) return json({ error: 'ID tidak valid.' }, 400);

  try {
    const post = await getPostById(getDb(locals), id);
    if (!post) return json({ error: 'Artikel tidak ditemukan.' }, 404);
    return json({ post });
  } catch (err) {
    console.error('get post failed', err);
    return json({ error: 'Gagal memuat artikel.' }, 500);
  }
};

export const PUT: APIRoute = async ({ params, request, locals }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id)) return json({ error: 'ID tidak valid.' }, 400);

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
      .prepare(`SELECT id FROM posts WHERE slug = ? AND id != ? LIMIT 1`)
      .bind(p.slug, id)
      .first<{ id: number }>();
    if (clash) {
      return json({ error: 'Slug sudah digunakan artikel lain.', fields: { slug: 'Slug sudah dipakai.' } }, 409);
    }

    const res = await db
      .prepare(
        `UPDATE posts SET
           slug = ?, title = ?, excerpt = ?, content = ?, cover_url = ?, cover_alt = ?,
           category = ?, tags = ?, status = ?, author = ?, seo_title = ?, seo_description = ?,
           seo_keywords = ?, featured = ?, published_at = ?, scheduled_at = ?, noindex = ?, updated_at = datetime('now')
         WHERE id = ?`,
      )
      .bind(
        p.slug, p.title, p.excerpt, p.content, p.cover_url, p.cover_alt, p.category, p.tags,
        p.status, p.author, p.seo_title, p.seo_description, p.seo_keywords, p.featured, p.published_at, p.scheduled_at, p.noindex, id,
      )
      .run();

    if (res.meta.changes === 0) return json({ error: 'Artikel tidak ditemukan.' }, 404);
    return json({ ok: true, slug: p.slug });
  } catch (err) {
    console.error('update post failed', err);
    return json({ error: 'Gagal memperbarui artikel.' }, 500);
  }
};

export const DELETE: APIRoute = async ({ params, locals }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id)) return json({ error: 'ID tidak valid.' }, 400);

  try {
    const db = getDb(locals);
    const res = await db.prepare(`DELETE FROM posts WHERE id = ?`).bind(id).run();
    if (res.meta.changes === 0) return json({ error: 'Artikel tidak ditemukan.' }, 404);
    return json({ ok: true });
  } catch (err) {
    console.error('delete post failed', err);
    return json({ error: 'Gagal menghapus artikel.' }, 500);
  }
};
