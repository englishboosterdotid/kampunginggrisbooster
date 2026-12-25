export const prerender = false;

import type { APIRoute } from 'astro';
import {
  assertDocRead, assertDocWrite, createDocument, DOC_ACCEPT, DOC_BRANDS,
  DOC_CATEGORIES, DOC_MAX_BYTES, ensureDocuments, listDocuments, parseMeta,
  validateUpload,
} from '../../../lib/documents';
import { assertCsrf, errorResponse, json, OpsError, requireUser } from '../../../lib/ops';

/** Daftar dokumen (metadata saja) — wajib login, role tim. */
export const GET: APIRoute = async ({ locals }) => {
  try {
    const { db, user } = await requireUser(locals);
    assertDocRead(user);
    await ensureDocuments(db);
    const rows = await listDocuments(db);
    return json({
      ok: true,
      rows,
      total: rows.length,
      brands: DOC_BRANDS,
      categories: DOC_CATEGORIES,
      accept: DOC_ACCEPT,
      max_bytes: DOC_MAX_BYTES,
      can_write: user.role === 'owner' || user.role === 'admin',
    });
  } catch (err) {
    return errorResponse(err, 'Gagal memuat dokumen.');
  }
};

/** Upload dokumen baru (multipart) — hanya owner/admin. */
export const POST: APIRoute = async ({ request, locals }) => {
  try {
    assertCsrf(request);
    const { db, user } = await requireUser(locals);
    assertDocWrite(user);
    const length = Number(request.headers.get('content-length') || 0);
    if (length > DOC_MAX_BYTES + 1024 * 1024) {
      throw new OpsError(422, 'Berkas terlalu besar. Maksimum 10 MB per dokumen.');
    }
    const form = await request.formData().catch(() => {
      throw new OpsError(400, 'Form upload tidak valid.');
    });
    const file = form.get('file');
    if (!(file instanceof File) || !file.size) throw new OpsError(422, 'Pilih berkas yang akan diunggah.');
    const validated = await validateUpload(file);
    const meta = parseMeta(form, validated.filename.replace(/\.[^.]+$/, ''));
    await ensureDocuments(db);
    const row = await createDocument(db, user, meta, validated);
    return json({ ok: true, row }, 201);
  } catch (err) {
    return errorResponse(err, 'Gagal mengunggah dokumen.');
  }
};
