export const prerender = false;

import type { APIRoute } from 'astro';
import {
  OpsError,
  audit,
  can,
  entityDef,
  errorResponse,
  requireUser,
  todayWib,
} from '../../../lib/ops';

function csvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const s = typeof value === 'object' ? JSON.stringify(value) : String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * GET /api/ops/export?entity=leads&format=csv[&brand=&status=&pic=&q=]
 * Hanya owner/admin/finance (finance terbatas entitas yang boleh dibacanya).
 * proof_data tidak pernah ikut diekspor. Setiap ekspor tercatat di audit.
 */
export const GET: APIRoute = async ({ url, locals }) => {
  try {
    const { db, user } = await requireUser(locals);
    if (!['owner', 'admin', 'finance'].includes(user.role)) {
      throw new OpsError(403, 'Role Anda tidak boleh mengekspor data.');
    }
    const entity = url.searchParams.get('entity') ?? '';
    const format = (url.searchParams.get('format') ?? 'csv').toLowerCase();
    if (format !== 'csv') throw new OpsError(422, 'Format ekspor hanya csv.');
    const def = entityDef(entity);
    if (!can(user.role, entity, 'read')) {
      throw new OpsError(403, 'Role Anda tidak punya akses ke entitas ini.');
    }

    const columns = [
      'id',
      ...Object.keys(def.fields).filter((f) => f !== 'proof_data'),
      'created_at',
      ...(def.hasUpdatedAt ? ['updated_at'] : []),
    ];

    const where: string[] = [];
    const binds: unknown[] = [];
    for (const field of ['brand', 'status', 'pic', 'mode', 'tutor', 'assignee', 'type']) {
      const raw = url.searchParams.get(field);
      if (raw && field in def.fields) {
        where.push(`${field} = ?`);
        binds.push(raw);
      }
    }
    const q = url.searchParams.get('q')?.trim().slice(0, 40); // D1 menolak pola LIKE panjang
    if (q && def.search.length) {
      const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
      where.push(`(${def.search.map((f) => `${f} LIKE ? ESCAPE '\\'`).join(' OR ')})`);
      for (let i = 0; i < def.search.length; i++) binds.push(like);
    }
    if (entity === 'leads' && !url.searchParams.has('archived')) {
      where.push('COALESCE(archived, 0) = 0');
    }
    const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';

    const { results } = await db
      .prepare(
        `SELECT ${columns.join(', ')} FROM ${def.table} ${clause}
         ORDER BY created_at DESC, id DESC LIMIT 5000`,
      )
      .bind(...binds)
      .all<Record<string, unknown>>();
    const rows = results ?? [];

    await audit(db, user, 'export', entity, null, { format, rows: rows.length });

    const csv = [
      columns.join(','),
      ...rows.map((row) => columns.map((c) => csvCell(row[c])).join(',')),
    ].join('\r\n');

    return new Response(`\uFEFF${csv}\r\n`, {
      status: 200,
      headers: {
        'content-type': 'text/csv; charset=utf-8',
        'content-disposition': `attachment; filename="${entity}-${todayWib()}.csv"`,
        'cache-control': 'private, no-store',
      },
    });
  } catch (err) {
    return errorResponse(err);
  }
};
