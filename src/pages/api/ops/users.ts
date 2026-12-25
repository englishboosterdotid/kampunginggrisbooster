export const prerender = false;

import type { APIRoute } from 'astro';
import {
  OpsError,
  ROLES,
  assertCsrf,
  audit,
  errorResponse,
  json,
  normalizeRole,
  parseBody,
  requireUser,
  type Role,
} from '../../../lib/ops';

async function requireOwner(locals: App.Locals) {
  const ctx = await requireUser(locals);
  if (ctx.user.role !== 'owner') {
    throw new OpsError(403, 'Hanya owner yang bisa mengelola pengguna.');
  }
  return ctx;
}

/** GET /api/ops/users — daftar pengguna (owner only, tanpa password_hash). */
export const GET: APIRoute = async ({ locals }) => {
  try {
    const { db } = await requireOwner(locals);
    const { results } = await db
      .prepare(
        `SELECT id, email, name, role, COALESCE(active, 1) AS active, created_at
         FROM users ORDER BY created_at ASC, id ASC`,
      )
      .all<Record<string, unknown>>();
    const items = (results ?? []).map((r) => ({ ...r, role: normalizeRole(String(r.role)) }));
    return json({ ok: true, items, data: items, total: items.length, roles: ROLES });
  } catch (err) {
    return errorResponse(err);
  }
};

/**
 * PATCH/POST /api/ops/users { id, role?, active?, name? }
 * Owner only. Tidak bisa menurunkan/menonaktifkan owner terakhir atau diri sendiri.
 */
const update: APIRoute = async ({ request, locals }) => {
  try {
    assertCsrf(request);
    const { db, user } = await requireOwner(locals);
    const body = await parseBody(request);
    const id = Number(body.id);
    if (!Number.isInteger(id) || id <= 0) throw new OpsError(400, 'ID pengguna tidak valid.');

    const target = await db
      .prepare(`SELECT id, email, name, role, COALESCE(active, 1) AS active FROM users WHERE id = ? LIMIT 1`)
      .bind(id)
      .first<{ id: number; email: string; name: string; role: string; active: number }>();
    if (!target) throw new OpsError(404, 'Pengguna tidak ditemukan.');

    const sets: string[] = [];
    const binds: unknown[] = [];
    const changed: string[] = [];

    let nextRole: Role | null = null;
    if (body.role !== undefined) {
      if (!(ROLES as string[]).includes(String(body.role))) {
        throw new OpsError(422, `Role harus salah satu: ${ROLES.join(', ')}.`);
      }
      nextRole = body.role as Role;
    }
    let nextActive: number | null = null;
    if (body.active !== undefined) {
      nextActive = body.active === true || body.active === 1 || body.active === '1' || body.active === 'true' ? 1 : 0;
    }

    const demotingSelf =
      id === user.id &&
      ((nextRole !== null && nextRole !== 'owner') || nextActive === 0);
    if (demotingSelf) {
      throw new OpsError(422, 'Anda tidak bisa menurunkan role atau menonaktifkan akun sendiri.');
    }

    if (normalizeRole(target.role) === 'owner' && ((nextRole !== null && nextRole !== 'owner') || nextActive === 0)) {
      const owners = await db
        .prepare(`SELECT COUNT(*) AS n FROM users WHERE role = 'owner' AND COALESCE(active, 1) = 1`)
        .first<{ n: number }>();
      if ((owners?.n ?? 0) <= 1) {
        throw new OpsError(422, 'Tidak bisa menurunkan/menonaktifkan owner terakhir.');
      }
    }

    if (nextRole !== null) {
      sets.push('role = ?');
      binds.push(nextRole);
      changed.push('role');
    }
    if (nextActive !== null) {
      sets.push('active = ?');
      binds.push(nextActive);
      changed.push('active');
    }
    if (typeof body.name === 'string' && body.name.trim()) {
      sets.push('name = ?');
      binds.push(body.name.trim().slice(0, 200));
      changed.push('name');
    }
    if (!sets.length) throw new OpsError(422, 'Tidak ada perubahan (role/active/name).');

    await db.prepare(`UPDATE users SET ${sets.join(', ')} WHERE id = ?`).bind(...binds, id).run();
    const fresh = await db
      .prepare(`SELECT id, email, name, role, COALESCE(active, 1) AS active, created_at FROM users WHERE id = ? LIMIT 1`)
      .bind(id)
      .first<Record<string, unknown>>();
    await audit(db, user, 'update', 'users', id, {
      email: target.email,
      changed,
      role: fresh?.role,
      active: fresh?.active,
    });
    const item = fresh ? { ...fresh, role: normalizeRole(String(fresh.role)) } : null;
    return json({ ok: true, item, data: item });
  } catch (err) {
    return errorResponse(err);
  }
};
export const PATCH = update;
export const POST = update;
export const PUT = update;
