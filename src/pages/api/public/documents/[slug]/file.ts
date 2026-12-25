export const prerender = false;

import type { APIRoute } from 'astro';
import { documentFileResponse, getPublicDocument, readDocumentBytes } from '../../../../../lib/documents';
import { getOpsDb, json } from '../../../../../lib/ops';

/**
 * Link publik dokumen: hanya dokumen berakses 'publik' yang disajikan.
 * Dokumen terbatas/internal selalu 404 di sini (wajib login lewat
 * /api/ops/documents/[id]/file), jadi slug internal tidak bisa ditebak.
 */
export const GET: APIRoute = async ({ params, request, locals }) => {
  try {
    const slug = String(params.slug || '').slice(0, 120);
    if (!slug) return json({ error: 'Dokumen tidak ditemukan.' }, 404);
    const db = getOpsDb(locals);
    const doc = await getPublicDocument(db, slug);
    if (!doc) return json({ error: 'Dokumen tidak ditemukan.' }, 404);
    const bytes = await readDocumentBytes(db, doc.id);
    if (!bytes) return json({ error: 'Dokumen tidak ditemukan.' }, 404);
    const download = new URL(request.url).searchParams.get('download') === '1';
    return documentFileResponse(doc, bytes, download, true);
  } catch (err) {
    console.error('public document failed', err);
    return json({ error: 'Dokumen tidak ditemukan.' }, 404);
  }
};
