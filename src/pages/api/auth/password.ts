export const prerender = false;

import type { APIRoute } from 'astro';
import {
  createSessionToken,
  hashPassword,
  sessionCookie,
  verifyPassword,
} from '../../../lib/auth';
import { getDb } from '../../../lib/db';
import { recordAttempt, clearAttempts } from '../../../lib/throttle';
import { validateNewPassword } from '../../../lib/password';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

export const POST: APIRoute = async ({ request, locals, cookies, url }) => {
  // The middleware already blocks unauthenticated non-GET /api calls, but the
  // route is defensive: it must never trust that alone.
  if (!locals.user) {
    return json({ error: 'Sesi tidak valid. Silakan masuk kembali.' }, 401);
  }

  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const throttleKey = `${ip}:${locals.user.id}`;
  let db: D1Database;
  try {
    db = getDb(locals);
    if (await recordAttempt(db, throttleKey)) {
      return json(
        { error: 'Terlalu banyak percobaan. Tunggu 10 menit sebelum mencoba lagi.' },
        429,
      );
    }
  } catch (err) {
    console.error('password throttle unavailable', err);
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Payload tidak valid.' }, 400);
  }

  const currentPassword = typeof body.currentPassword === 'string' ? body.currentPassword : '';
  const newPassword = typeof body.newPassword === 'string' ? body.newPassword : '';
  const confirmPassword = typeof body.confirmPassword === 'string' ? body.confirmPassword : '';

  if (!currentPassword) {
    return json(
      { error: 'Kata sandi saat ini wajib diisi.', fields: { currentPassword: 'Wajib diisi.' } },
      422,
    );
  }

  const check = validateNewPassword(newPassword, confirmPassword);
  if (!check.ok) {
    const fields: Record<string, string> = {};
    for (const issue of check.issues) fields[issue.field] = issue.message;
    return json({ error: check.issues[0].message, fields }, 422);
  }

  if (newPassword === currentPassword) {
    return json(
      {
        error: 'Kata sandi baru harus berbeda dari kata sandi saat ini.',
        fields: { newPassword: 'Sama dengan kata sandi saat ini.' },
      },
      422,
    );
  }

  try {
    const row = await db
      .prepare(`SELECT password_hash FROM users WHERE id = ? LIMIT 1`)
      .bind(locals.user.id)
      .first<{ password_hash: string }>();

    if (!row) {
      return json({ error: 'Akun tidak ditemukan.' }, 404);
    }

    if (!(await verifyPassword(currentPassword, row.password_hash))) {
      return json(
        {
          error: 'Kata sandi saat ini salah.',
          fields: { currentPassword: 'Kata sandi saat ini salah.' },
        },
        401,
      );
    }

    const hash = await hashPassword(newPassword);
    await db
      .prepare(`UPDATE users SET password_hash = ?, password_changed_at = datetime('now') WHERE id = ?`)
      .bind(hash, locals.user.id)
      .run();

    // Re-issue the session so the cookie does not outlive a credential change
    // with a stale signature. Sessions are stateless, so this is the only way
    // to guarantee the current device stays in sync.
    const secret = locals.runtime?.env?.SESSION_SECRET;
    if (secret) {
      const token = await createSessionToken(locals.user.id, secret);
      cookies.set(sessionCookie.name, token, {
        path: '/',
        httpOnly: true,
        sameSite: 'lax',
        secure: url.protocol === 'https:',
        maxAge: 60 * 60 * 24 * 7,
      });
    }

    await clearAttempts(db, throttleKey).catch(() => {});
    return json({ ok: true, message: 'Kata sandi berhasil diperbarui.' });
  } catch (err) {
    console.error('change password failed', err);
    return json({ error: 'Gagal memperbarui kata sandi. Coba lagi.' }, 500);
  }
};
