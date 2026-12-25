export const prerender = false;

import type { APIRoute } from 'astro';
import {
  assertDocWrite, deleteDocument, DOC_MAX_BYTES, ensureDocuments, getDocument,
  parseMeta, updateDocument, validateUpload,
} from '../../../../lib/documents';
import { assertCsrf, errorResponse, json, OpsError, requireUser } from '../../../../lib/ops';

function docId(params: Record<string, string | undefined>): number {
  const id = Math.round(Number(params.id));
  if (!(id > 0)) throw new OpsError(404, 'Dokumen tidak ditemukan.');
  return id;
}

/** Ganti berkas dan/atau metadata dokumen — hanya owner/admin. */
export const PATCH: APIRoute = async ({ params, request, locals }) => {
  try {
    assertCsrf(request);
    const { db, user } = await requireUser(locals);
    assertDocWrite(user);
    const id = docId(params);
    const length = Number(request.headers.get('content-length') || 0);
    if (length > DOC_MAX_BYTES + 1024 * 1024) {
      throw new OpsError(422, 'Berkas terlalu besar. Maksimum 10 MB per dokumen.');
    }
    const form = await request.formData().catch(() => {
      throw new OpsError(400, 'Form tidak valid.');
    });
    await ensureDocuments(db);
    const existing = await getDocument(db, id);
    if (!existing) throw new OpsError(404, 'Dokumen tidak ditemukan.');
    const file = form.get('file');
    const validated = file instanceof File && file.size ? await validateUpload(file) : null;
    const meta = parseMeta(form, existing.title);
    const row = await updateDocument(db, user, id, meta, validated);
    return json({ ok: true, row });
  } catch (err) {
    return errorResponse(err, 'Gagal memperbarui dokumen.');
  }
};

/** Hapus dokumen beserta isinya — hanya owner/admin. */
export const DELETE: APIRoute = async ({ params, request, locals }) => {
  try {
    assertCsrf(request);
    const { db, user } = await requireUser(locals);
    assertDocWrite(user);
    const id = docId(params);
    await ensureDocuments(db);
    await deleteDocument(db, user, id);
    return json({ ok: true });
  } catch (err) {
    return errorResponse(err, 'Gagal menghapus dokumen.');
  }
};
