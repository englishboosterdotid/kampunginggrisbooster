export const prerender = false;

import type { APIRoute } from 'astro';
import {
  OpsError,
  ROLES,
  assertCsrf,
  audit,
  errorResponse,
  json,
  parseBody,
  randomCode,
  requireUser,
  sha256Hex,
} from '../../../lib/ops';

async function requireOwner(locals: App.Locals) {
  const ctx = await requireUser(locals);
  if (ctx.user.role !== 'owner') {
    throw new OpsError(403, 'Hanya owner yang bisa mengelola undangan.');
  }
  return ctx;
}

const inviteStatus = (row: Record<string, unknown>) => {
  if (row.used_at) return 'used';
  if (row.revoked_at) return 'revoked';
  if (String(row.expires_at) < new Date().toISOString().replace('T', ' ').slice(0, 19)) return 'expired';
  return 'pending';
};

/** GET /api/ops/invites — daftar undangan (owner only, token tidak ditampilkan). */
export const GET: APIRoute = async ({ locals }) => {
  try {
    const { db } = await requireOwner(locals);
    const { results } = await db
      .prepare(
        `SELECT id, email, role, expires_at, used_at, revoked_at, created_by, created_at
         FROM ops_invites ORDER BY created_at DESC, id DESC LIMIT 200`,
      )
      .all<Record<string, unknown>>();
    const items = (results ?? []).map((r) => ({ ...r, status: inviteStatus(r) }));
    return json({ ok: true, items, data: items, total: items.length, roles: ROLES });
  } catch (err) {
    return errorResponse(err);
  }
};

/**
 * POST /api/ops/invites { email, role }
 * Membuat undangan berlaku 7 hari. Token acak hanya disimpan sebagai
 * hash SHA-256; link /admin/setup?token=... dikembalikan SEKALI di respons ini.
 * POST { action: 'revoke', id } untuk mencabut undangan.
 */
export const POST: APIRoute = async ({ request, locals }) => {
  try {
    assertCsrf(request);
    const { db, user } = await requireOwner(locals);
    const body = await parseBody(request);

    if (body.action === 'revoke') {
      return revoke(db, user, Number(body.id));
    }

    const email = String(body.email ?? '').trim().toLowerCase();
    const role = String(body.role ?? 'viewer');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) {
      throw new OpsError(422, 'Email undangan tidak valid.');
    }
    if (!(ROLES as string[]).includes(role)) {
      throw new OpsError(422, `Role harus salah satu: ${ROLES.join(', ')}.`);
    }
    const existingUser = await db
      .prepare(`SELECT id FROM users WHERE email = ? LIMIT 1`)
      .bind(email)
      .first<{ id: number }>();
    if (existingUser) throw new OpsError(409, 'Email tersebut sudah punya akun.');

    // Cabut undangan pending lama untuk email yang sama agar hanya satu link aktif.
    await db
      .prepare(
        `UPDATE ops_invites SET revoked_at = datetime('now')
         WHERE email = ? AND used_at IS NULL AND revoked_at IS NULL`,
      )
      .bind(email)
      .run();

    const token = randomCode(48);
    const tokenHash = await sha256Hex(token);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
      .toISOString()
      .replace('T', ' ')
      .slice(0, 19);
    const res = await db
      .prepare(
        `INSERT INTO ops_invites (email, role, token_hash, expires_at, created_by)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .bind(email, role, tokenHash, expiresAt, user.id)
      .run();
    const id = res.meta.last_row_id ?? null;
    await audit(db, user, 'create', 'invites', id, { email, role, expires_at: expiresAt });

    const link = `/admin/setup?token=${token}`;
    return json(
      {
        ok: true,
        invite: { id, email, role, expires_at: expiresAt, status: 'pending', link, url: link, token },
        link,
        url: link,
        token,
        message: 'Link undangan hanya ditampilkan sekali. Kirimkan ke penerima dan jangan dibagikan ke pihak lain.',
      },
      201,
    );
  } catch (err) {
    return errorResponse(err);
  }
};

async function revoke(
  db: Awaited<ReturnType<typeof requireOwner>>['db'],
  user: Awaited<ReturnType<typeof requireOwner>>['user'],
  id: number,
) {
  if (!Number.isInteger(id) || id <= 0) throw new OpsError(400, 'ID undangan tidak valid.');
  const res = await db
    .prepare(
      `UPDATE ops_invites SET revoked_at = datetime('now')
       WHERE id = ? AND used_at IS NULL AND revoked_at IS NULL`,
    )
    .bind(id)
    .run();
  if (res.meta.changes === 0) throw new OpsError(404, 'Undangan tidak ditemukan atau sudah tidak aktif.');
  await audit(db, user, 'revoke', 'invites', id, {});
  return json({ ok: true, id, status: 'revoked' });
}

/** DELETE /api/ops/invites?id= — cabut undangan. */
export const DELETE: APIRoute = async ({ request, url, locals }) => {
  try {
    assertCsrf(request);
    const { db, user } = await requireOwner(locals);
    let id = Number(url.searchParams.get('id'));
    if (!id) {
      const body: Record<string, unknown> = await parseBody(request).catch(() => ({}));
      id = Number(body.id);
    }
    return revoke(db, user, id);
  } catch (err) {
    return errorResponse(err);
  }
};

/** PATCH /api/ops/invites { id, action: 'revoke' } */
export const PATCH: APIRoute = async ({ request, locals }) => {
  try {
    assertCsrf(request);
    const { db, user } = await requireOwner(locals);
    const body = await parseBody(request);
    if (body.action !== 'revoke') throw new OpsError(405, 'Tindakan tidak dikenal.');
    return revoke(db, user, Number(body.id));
  } catch (err) {
    return errorResponse(err);
  }
};
