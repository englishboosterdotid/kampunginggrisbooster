export const prerender = false;

import type { APIRoute } from 'astro';
import { createSessionToken, hashPassword, sessionCookie } from '../../../../lib/auth';
import { getDb } from '../../../../lib/db';
// Backend ops dibangun paralel; kontrak nama fungsi ini yang disepakati.
import { ensureOps } from '../../../../lib/ops';
import { validateNewPassword } from '../../../../lib/password';
import { recordAttempt } from '../../../../lib/throttle';

/**
 * Terima undangan tim: POST {token, name, password} (+ email bila undangan
 * tidak menyimpannya). Token dicocokkan lewat hash SHA-256 di ops_invites.
 *
 * Undangan HANYA menambah pengguna baru: bila email sudah terdaftar
 * (termasuk akun admin existing), permintaan ditolak — akun lama tidak
 * ditimpa, role-nya tidak diubah, kata sandinya tidak diganti.
 */

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function parseDbDate(value: unknown): number | null {
  if (typeof value === 'number') return value > 1e12 ? value : value * 1000;
  if (typeof value !== 'string' || !value) return null;
  const parsed = Date.parse(value.includes('T') ? value : `${value.replace(' ', 'T')}Z`);
  return Number.isNaN(parsed) ? null : parsed;
}

export const POST: APIRoute = async ({ request, locals, cookies, url }) => {
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Payload tidak valid.' }, 400);
  }

  const token = str(body.token, 512);
  const name = str(body.name, 120);
  const password = typeof body.password === 'string' ? body.password : '';
  const confirm =
    typeof body.confirm_password === 'string'
      ? body.confirm_password
      : typeof body.password_confirmation === 'string'
        ? body.password_confirmation
        : password;
  const bodyEmail = str(body.email, 160).toLowerCase();

  if (!token) return json({ error: 'Token undangan wajib diisi.' }, 422);
  if (name.length < 2) return json({ error: 'Nama minimal 2 karakter.' }, 422);
  const passwordCheck = validateNewPassword(password, confirm);
  if (!passwordCheck.ok) {
    return json(
      { error: passwordCheck.issues[0]?.message ?? 'Kata sandi tidak valid.', fields: passwordCheck.issues },
      422,
    );
  }

  const secret = locals.runtime?.env?.SESSION_SECRET;
  if (!secret) return json({ error: 'Konfigurasi sesi belum lengkap. Hubungi admin.' }, 500);

  try {
    const db = getDb(locals);
    await ensureOps(db);

    try {
      if (await recordAttempt(db, `invite-accept:${ip}`)) {
        return json({ error: 'Terlalu banyak percobaan. Coba lagi dalam 10 menit.' }, 429);
      }
    } catch (err) {
      console.error('invite throttle unavailable', err);
    }

    // Kolom ops_invites mengikuti backend paralel; baca skemanya supaya
    // variasi nama kolom (token_hash/used_at/expires_at) tetap tertangani.
    const { results: columns } = await db
      .prepare(`PRAGMA table_info(ops_invites)`)
      .all<{ name: string }>();
    const cols = new Set((columns ?? []).map((c: { name: string }) => c.name));
    if (cols.size === 0) return json({ error: 'Undangan tidak ditemukan.' }, 404);

    const tokenColumn = cols.has('token_hash') ? 'token_hash' : cols.has('token') ? 'token' : null;
    if (!tokenColumn) return json({ error: 'Undangan tidak ditemukan.' }, 404);

    const tokenHash = await sha256Hex(token);
    const invite = await db
      .prepare(`SELECT * FROM ops_invites WHERE ${tokenColumn} = ? LIMIT 1`)
      .bind(tokenHash)
      .first<Record<string, unknown>>();

    // Pesan sama untuk tidak ada/sudah dipakai/kedaluwarsa: jangan beri
    // petunjuk mana token yang pernah valid.
    const invalid = () =>
      json({ error: 'Undangan tidak valid, sudah dipakai, atau kedaluwarsa. Minta undangan baru ke admin.' }, 410);

    if (!invite) return invalid();

    const usedAt = invite.used_at ?? invite.accepted_at ?? invite.used ?? null;
    if (usedAt || invite.revoked_at) return invalid();

    const expiresAt = parseDbDate(invite.expires_at ?? invite.expired_at ?? invite.expiry_at);
    if (expiresAt !== null && expiresAt < Date.now()) return invalid();

    const email = str(invite.email, 160).toLowerCase() || bodyEmail;
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      return json({ error: 'Email undangan tidak valid. Hubungi admin.' }, 422);
    }

    const role = str(invite.role, 32) || 'admin';

    // Pengguna baru saja — akun existing (admin lama) tidak pernah ditimpa.
    const existing = await db
      .prepare(`SELECT id FROM users WHERE email = ? LIMIT 1`)
      .bind(email)
      .first<{ id: number }>();
    if (existing) {
      return json(
        { error: 'Email ini sudah terdaftar. Silakan login, atau hubungi admin bila lupa kata sandi.' },
        409,
      );
    }

    const passwordHash = await hashPassword(password);
    const inserted = await db
      .prepare(`INSERT INTO users (email, name, password_hash, role) VALUES (?, ?, ?, ?)`)
      .bind(email, name, passwordHash, role)
      .run();
    const userId = Number(inserted.meta?.last_row_id);
    if (!(userId > 0)) return json({ error: 'Gagal membuat akun. Coba lagi.' }, 500);

    // Tandai undangan terpakai (kolom yang tersedia saja; aditif).
    const marks: string[] = [];
    const markBinds: unknown[] = [];
    if (cols.has('used_at')) marks.push(`used_at = datetime('now')`);
    if (cols.has('accepted_at')) marks.push(`accepted_at = datetime('now')`);
    if (cols.has('used')) marks.push(`used = 1`);
    if (cols.has('used_by')) {
      marks.push(`used_by = ?`);
      markBinds.push(userId);
    }
    if (cols.has('accepted_by')) {
      marks.push(`accepted_by = ?`);
      markBinds.push(userId);
    }
    if (cols.has('status')) marks.push(`status = 'accepted'`);
    if (marks.length > 0 && invite.id !== undefined) {
      await db
        .prepare(`UPDATE ops_invites SET ${marks.join(', ')} WHERE id = ?`)
        .bind(...markBinds, invite.id)
        .run()
        .catch((err: unknown) => console.error('invite mark used failed', err));
    }

    const sessionToken = await createSessionToken(userId, secret);
    cookies.set(sessionCookie.name, sessionToken, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: url.protocol === 'https:',
      maxAge: 60 * 60 * 24 * 7,
    });

    return json(
      { ok: true, user: { id: userId, name, email, role }, redirect: '/admin' },
      201,
    );
  } catch (err) {
    console.error('invite accept failed', err);
    return json({ error: 'Gagal menerima undangan. Coba lagi atau hubungi admin.' }, 500);
  }
};
