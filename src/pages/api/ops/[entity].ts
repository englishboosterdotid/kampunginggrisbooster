export const prerender = false;

import type { APIRoute } from 'astro';
import {
  assertCan,
  assertCsrf,
  createEntity,
  entityDef,
  errorResponse,
  json,
  listEntity,
  parseBody,
  requireUser,
} from '../../../lib/ops';

/** GET /api/ops/[entity]?q=&brand=&status=&pic=&limit=&offset= */
export const GET: APIRoute = async ({ params, url, locals }) => {
  try {
    const entity = String(params.entity ?? '');
    entityDef(entity);
    const { db, user } = await requireUser(locals);
    assertCan(user.role, entity, 'read');
    const result = await listEntity(db, entity, url.searchParams);
    return json({ ok: true, entity, items: result.items, data: result.items, total: result.total, limit: result.limit, offset: result.offset });
  } catch (err) {
    return errorResponse(err);
  }
};

/** POST /api/ops/[entity] — buat data baru. */
export const POST: APIRoute = async ({ params, request, locals }) => {
  try {
    assertCsrf(request);
    const entity = String(params.entity ?? '');
    entityDef(entity);
    const { db, user } = await requireUser(locals);
    const body = await parseBody(request);
    const item = await createEntity(db, user, entity, body);
    return json({ ok: true, entity, item, data: item, id: item.id }, 201);
  } catch (err) {
    return errorResponse(err);
  }
};
