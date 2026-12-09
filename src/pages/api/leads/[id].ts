export const prerender = false;

import type { APIRoute } from 'astro';
import { getDb } from '../../../lib/db';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

const VALID = new Set(['new', 'contacted', 'enrolled', 'archived']);

export const PATCH: APIRoute = async ({ params, request, locals }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id)) return json({ error: 'ID tidak valid.' }, 400);

  let body: { status?: string };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Payload tidak valid.' }, 400);
  }

  if (!body.status || !VALID.has(body.status)) {
    return json({ error: 'Status tidak valid.' }, 422);
  }

  try {
    const db = getDb(locals);
    const res = await db
      .prepare(`UPDATE leads SET status = ? WHERE id = ?`)
      .bind(body.status, id)
      .run();
    if (res.meta.changes === 0) return json({ error: 'Lead tidak ditemukan.' }, 404);
    return json({ ok: true });
  } catch (err) {
    console.error('update lead failed', err);
    return json({ error: 'Gagal memperbarui status.' }, 500);
  }
};

export const DELETE: APIRoute = async ({ params, locals }) => {
  const id = Number(params.id);
  if (!Number.isInteger(id)) return json({ error: 'ID tidak valid.' }, 400);

  try {
    const db = getDb(locals);
    await db.prepare(`DELETE FROM leads WHERE id = ?`).bind(id).run();
    return json({ ok: true });
  } catch (err) {
    console.error('delete lead failed', err);
    return json({ error: 'Gagal menghapus lead.' }, 500);
  }
};
