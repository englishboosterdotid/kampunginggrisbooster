export const prerender = false;

import type { APIRoute } from 'astro';
import { findUserByEmail, verifyPassword, createSessionToken, sessionCookie } from '../../../lib/auth';
import { getDb } from '../../../lib/db';
import { recordAttempt, clearAttempts } from '../../../lib/throttle';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

export const POST: APIRoute = async ({ request, locals, cookies, url }) => {
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';

  let db: D1Database;
  try {
    db = getDb(locals);
  } catch (err) {
    console.error('login database unavailable', err);
    return json({ error: 'Gagal masuk. Periksa koneksi database.' }, 500);
  }

  try {
    if (await recordAttempt(db, ip)) {
      return json({ error: 'Terlalu banyak percobaan. Coba lagi dalam 10 menit.' }, 429);
    }
  } catch (err) {
    /* Fail open: a counting error must not lock the owner out of the admin.
     * The failure is logged so it does not go unnoticed. */
    console.error('login throttle unavailable', err);
  }

  let body: { email?: string; password?: string };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Permintaan tidak valid.' }, 400);
  }

  const email = (body.email ?? '').trim().toLowerCase();
  const password = body.password ?? '';

  if (!email || !password) {
    return json({ error: 'Email dan kata sandi wajib diisi.' }, 422);
  }

  const secret = locals.runtime?.env?.SESSION_SECRET;
  if (!secret) {
    return json(
      { error: 'SESSION_SECRET belum diset. Periksa konfigurasi environment.' },
      500,
    );
  }

  try {
    const user = await findUserByEmail(db, email);

    // Constant-ish response regardless of whether the user exists.
    if (!user || !(await verifyPassword(password, user.password_hash))) {
      return json({ error: 'Email atau kata sandi salah.' }, 401);
    }

    const token = await createSessionToken(user.id, secret);
    cookies.set(sessionCookie.name, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: url.protocol === 'https:',
      maxAge: 60 * 60 * 24 * 7,
    });

    await clearAttempts(db, ip).catch(() => {});
    return json({ ok: true, user: { name: user.name, email: user.email } });
  } catch (err) {
    console.error('login failed', err);
    return json({ error: 'Gagal masuk. Periksa koneksi database.' }, 500);
  }
};
