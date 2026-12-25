export const prerender = false;

import type { APIRoute } from 'astro';
import { createSessionToken, hashPassword, sessionCookie } from '../../../lib/auth';
import {
  OpsError,
  assertCsrf,
  audit,
  ensureOps,
  errorResponse,
  getOpsDb,
  json,
  normalizeRole,
  parseBody,
  sha256Hex,
  type OpsDb,
  type OpsUser,
} from '../../../lib/ops';

async function userCount(db: OpsDb): Promise<number> {
  const row = await db.prepare(`SELECT COUNT(*) AS n FROM users`).first<{ n: number }>();
  return row?.n ?? 0;
}

async function findInvite(db: OpsDb, token: string) {
  const tokenHash = await sha256Hex(token);
  return db
    .prepare(
      `SELECT id, email, role, expires_at, used_at, revoked_at
       FROM ops_invites WHERE token_hash = ? LIMIT 1`,
    )
    .bind(tokenHash)
    .first<{
      id: number;
      email: string;
      role: string;
      expires_at: string;
      used_at: string | null;
      revoked_at: string | null;
    }>();
}

function inviteState(invite: Awaited<ReturnType<typeof findInvite>>): string {
  if (!invite) return 'invalid';
  if (invite.used_at) return 'used';
  if (invite.revoked_at) return 'revoked';
  if (invite.expires_at < new Date().toISOString().replace('T', ' ').slice(0, 19)) return 'expired';
  return 'valid';
}

/**
 * GET /api/auth/first-setup[?token=]
 * { needsSetup } — true hanya bila tabel users benar-benar kosong.
 * Bila token undangan diberikan, sertakan info undangan (email/role/status).
 */
export const GET: APIRoute = async ({ url, locals }) => {
  try {
    const db = getOpsDb(locals);
    await ensureOps(db);
    const needsSetup = (await userCount(db)) === 0;
    const token = url.searchParams.get('token');
    if (token) {
      const invite = await findInvite(db, token);
      const state = inviteState(invite);
      return json({
        ok: true,
        needsSetup,
        invite:
          invite && state === 'valid'
            ? { email: invite.email, role: normalizeRole(invite.role), expires_at: invite.expires_at, status: state }
            : { status: state },
      });
    }
    return json({ ok: true, needsSetup });
  } catch (err) {
    return errorResponse(err);
  }
};

/**
 * POST /api/auth/first-setup { name, email, password } — buat owner PERTAMA,
 * hanya bila users benar-benar kosong (akun admin existing tidak pernah
 * ditimpa/diganti; admin existing dipromosikan owner oleh ensureOps).
 *
 * POST /api/auth/first-setup { token, name, password[, email] } — terima
 * undangan owner: buat akun dengan role dari undangan.
 * Keduanya langsung memasang session cookie.
 */
export const POST: APIRoute = async ({ request, locals, cookies, url }) => {
  try {
    assertCsrf(request);
    const db = getOpsDb(locals);
    await ensureOps(db);
    const body = await parseBody(request);

    const secret = locals.runtime?.env?.SESSION_SECRET;
    if (!secret) throw new OpsError(500, 'Konfigurasi session belum diset di server.');

    const name = String(body.name ?? '').trim().slice(0, 200);
    const password = String(body.password ?? '');
    if (password.length < 10) throw new OpsError(422, 'Kata sandi minimal 10 karakter.');
    if (password.length > 200) throw new OpsError(422, 'Kata sandi maksimal 200 karakter.');

    const token = typeof body.token === 'string' ? body.token.trim() : '';
    let email: string;
    let role: string;
    let inviteId: number | null = null;

    if (token) {
      const invite = await findInvite(db, token);
      const state = inviteState(invite);
      if (!invite || state !== 'valid') {
        throw new OpsError(422, 'Link undangan tidak valid, sudah dipakai, dicabut, atau kedaluwarsa.');
      }
      email = invite.email;
      if (body.email && String(body.email).trim().toLowerCase() !== email) {
        throw new OpsError(422, 'Email tidak cocok dengan undangan.');
      }
      role = normalizeRole(invite.role);
      inviteId = invite.id;
    } else {
      if ((await userCount(db)) > 0) {
        throw new OpsError(409, 'Akun admin sudah ada. Setup awal dinonaktifkan; gunakan login atau undangan owner.');
      }
      email = String(body.email ?? '').trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
        throw new OpsError(422, 'Email tidak valid.');
      }
      role = 'owner';
    }

    if (!name) throw new OpsError(422, 'Nama wajib diisi.');

    const existing = await db
      .prepare(`SELECT id FROM users WHERE email = ? LIMIT 1`)
      .bind(email)
      .first<{ id: number }>();
    if (existing) throw new OpsError(409, 'Email sudah terdaftar. Silakan login.');

    const passwordHash = await hashPassword(password);
    let userId: number;
    try {
      const res = await db
        .prepare(
          `INSERT INTO users (email, name, password_hash, role, active) VALUES (?, ?, ?, ?, 1)`,
        )
        .bind(email, name, passwordHash, role)
        .run();
      userId = res.meta.last_row_id ?? 0;
    } catch (err) {
      if (/unique|constraint/i.test(String(err))) {
        throw new OpsError(409, 'Email sudah terdaftar. Silakan login.');
      }
      throw err;
    }
    if (!userId) throw new OpsError(500, 'Gagal membuat akun.');

    if (inviteId) {
      await db
        .prepare(`UPDATE ops_invites SET used_at = datetime('now') WHERE id = ? AND used_at IS NULL`)
        .bind(inviteId)
        .run();
    }

    const actor: OpsUser = { id: userId, email, name, role: normalizeRole(role), active: 1 };
    await audit(db, actor, inviteId ? 'invite_accept' : 'first_setup', 'users', userId, {
      email,
      role,
    });

    const sessionToken = await createSessionToken(userId, secret);
    cookies.set(sessionCookie.name, sessionToken, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: url.protocol === 'https:',
      maxAge: 60 * 60 * 24 * 7,
    });

    return json(
      { ok: true, user: { id: userId, name, email, role } },
      201,
    );
  } catch (err) {
    return errorResponse(err);
  }
};
