export const prerender = false;

import type { APIRoute } from 'astro';
import {
  assertDocRead, documentFileResponse, ensureDocuments, getDocument,
  readDocumentBytes,
} from '../../../../../lib/documents';
import { errorResponse, json, OpsError, requireUser } from '../../../../../lib/ops';

/**
 * Isi berkas dokumen untuk pratinjau/unduh — wajib login (semua akses:
 * publik, terbatas, internal). Tanpa login selalu 401.
 */
export const GET: APIRoute = async ({ params, request, locals }) => {
  try {
    const { db, user } = await requireUser(locals);
    assertDocRead(user);
    const id = Math.round(Number(params.id));
    if (!(id > 0)) throw new OpsError(404, 'Dokumen tidak ditemukan.');
    await ensureDocuments(db);
    const doc = await getDocument(db, id);
    if (!doc) return json({ error: 'Dokumen tidak ditemukan.' }, 404);
    const bytes = await readDocumentBytes(db, id);
    if (!bytes) return json({ error: 'Isi dokumen tidak ditemukan.' }, 404);
    const download = new URL(request.url).searchParams.get('download') === '1';
    return documentFileResponse(doc, bytes, download, false);
  } catch (err) {
    return errorResponse(err, 'Gagal memuat berkas dokumen.');
  }
};
