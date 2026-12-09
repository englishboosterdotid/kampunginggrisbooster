export const prerender = false;

import type { APIRoute } from 'astro';
import { getDb } from '../../lib/db';
import { hashPassword, findUserByEmail } from '../../lib/auth';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

/**
 * One-time bootstrap endpoint.
 *
 *   curl -X POST https://your-domain/api/setup \
 *     -H "content-type: application/json" \
 *     -d '{"token":"<SETUP_TOKEN>","email":"admin@example.com","password":"...","name":"Admin"}'
 *
 * Disabled as soon as one user exists. Remove SETUP_TOKEN afterwards.
 */
export const POST: APIRoute = async ({ request, locals }) => {
  const env = locals.runtime?.env;
  const setupToken = env?.SETUP_TOKEN;

  if (!setupToken) {
    return json({ error: 'Setup sudah dinonaktifkan.' }, 403);
  }

  let body: { token?: string; email?: string; password?: string; name?: string };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Permintaan tidak valid.' }, 400);
  }

  if (body.token !== setupToken) {
    return json({ error: 'Token setup salah.' }, 401);
  }

  const email = (body.email ?? '').trim().toLowerCase();
  const password = body.password ?? '';
  const name = (body.name ?? 'Admin').trim() || 'Admin';

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
    return json({ error: 'Email tidak valid.' }, 422);
  }
  if (password.length < 10) {
    return json({ error: 'Kata sandi minimal 10 karakter.' }, 422);
  }

  try {
    const db = getDb(locals);
    const existing = await db.prepare(`SELECT COUNT(*) AS n FROM users`).first<{ n: number }>();
    if ((existing?.n ?? 0) > 0) {
      return json({ error: 'Admin sudah ada. Setup dinonaktifkan.' }, 409);
    }
    if (await findUserByEmail(db, email)) {
      return json({ error: 'Email sudah terdaftar.' }, 409);
    }

    const hash = await hashPassword(password);
    await db
      .prepare(`INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, 'admin')`)
      .bind(email, name, hash)
      .run();

    return json({ ok: true, message: 'Admin berhasil dibuat. Silakan login di /admin/login.' });
  } catch (err) {
    console.error('setup failed', err);
    return json({ error: 'Gagal membuat admin. Pastikan tabel sudah dibuat (npm run db:init).' }, 500);
  }
};
