export const prerender = false;

import type { APIRoute } from 'astro';
import {
  OpsError,
  assertCan,
  assertCsrf,
  convertLead,
  deleteEntity,
  entityDef,
  errorResponse,
  getEntity,
  json,
  parseBody,
  requireUser,
  updateEntity,
} from '../../../../lib/ops';

function parseId(raw: string | undefined): number {
  const id = Number(raw);
  if (!Number.isInteger(id) || id <= 0) throw new OpsError(400, 'ID tidak valid.');
  return id;
}

/** GET /api/ops/[entity]/[id] */
export const GET: APIRoute = async ({ params, locals }) => {
  try {
    const entity = String(params.entity ?? '');
    entityDef(entity);
    const id = parseId(params.id);
    const { db, user } = await requireUser(locals);
    assertCan(user.role, entity, 'read');
    const item = await getEntity(db, entity, id);
    if (!item) throw new OpsError(404, 'Data tidak ditemukan.');
    return json({ ok: true, entity, item, data: item });
  } catch (err) {
    return errorResponse(err);
  }
};

/**
 * POST /api/ops/leads/[id] { action: 'convert', ...override peserta }
 * Konversi lead menjadi peserta + status lead menjadi 'terdaftar'.
 */
export const POST: APIRoute = async ({ params, request, locals }) => {
  try {
    assertCsrf(request);
    const entity = String(params.entity ?? '');
    entityDef(entity);
    const id = parseId(params.id);
    const { db, user } = await requireUser(locals);
    const body = await parseBody(request);
    if (entity === 'leads' && body.action === 'convert') {
      const result = await convertLead(db, user, id, body);
      return json({
        ok: true,
        participant: result.participant,
        item: result.participant,
        lead: result.lead,
        alreadyConverted: result.alreadyConverted,
      });
    }
    throw new OpsError(405, 'Tindakan tidak dikenal untuk entitas ini.');
  } catch (err) {
    return errorResponse(err);
  }
};

/** PATCH/PUT /api/ops/[entity]/[id] — ubah data (termasuk verifikasi pembayaran manual). */
const update: APIRoute = async ({ params, request, locals }) => {
  try {
    assertCsrf(request);
    const entity = String(params.entity ?? '');
    entityDef(entity);
    const id = parseId(params.id);
    const { db, user } = await requireUser(locals);
    const body = await parseBody(request);
    const item = await updateEntity(db, user, entity, id, body);
    return json({ ok: true, entity, item, data: item });
  } catch (err) {
    return errorResponse(err);
  }
};
export const PATCH = update;
export const PUT = update;

/** DELETE /api/ops/[entity]/[id] */
export const DELETE: APIRoute = async ({ params, request, locals }) => {
  try {
    assertCsrf(request);
    const entity = String(params.entity ?? '');
    entityDef(entity);
    const id = parseId(params.id);
    const { db, user } = await requireUser(locals);
    const result = await deleteEntity(db, user, entity, id);
    return json({ ...result, entity });
  } catch (err) {
    return errorResponse(err);
  }
};
