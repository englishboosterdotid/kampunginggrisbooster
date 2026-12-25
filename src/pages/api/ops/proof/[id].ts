export const prerender = false;

import type { APIRoute } from 'astro';
import { getDb } from '../../../../lib/db';
// Backend ops dibangun paralel; kontrak nama fungsi ini yang disepakati.
import { ensureOps, OpsError, requireUser } from '../../../../lib/ops';

/**
 * Bukti pembayaran manual (base64 di D1) hanya untuk owner/finance.
 * Admin operasional tidak perlu melihat bukti transfer peserta.
 */

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });

const ALLOWED_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);

export const GET: APIRoute = async ({ params, locals }) => {
  let user;
  try {
    ({ user } = await requireUser(locals));
  } catch (err) {
    if (err instanceof OpsError) return json({ error: err.message }, err.status);
    throw err;
  }
  if (!['owner', 'finance'].includes(user.role)) {
    return json({ error: 'Tidak punya akses untuk tindakan ini.' }, 403);
  }

  const id = Math.round(Number(params.id));
  if (!(id > 0)) return json({ error: 'Bukti tidak ditemukan.' }, 404);

  try {
    const db = getDb(locals);
    await ensureOps(db);

    const row = await db
      .prepare(
        `SELECT proof_name, proof_data
           FROM ops_manual_payments WHERE id = ? LIMIT 1`,
      )
      .bind(id)
      .first<{ proof_name: string | null; proof_data: string | null }>();

    if (!row?.proof_data) return json({ error: 'Bukti tidak ditemukan.' }, 404);

    // proof_data disimpan sebagai dataURL base64 (konvensi backend ops);
    // toleransi base64 polos, tipenya ditebak dari magic bytes di bawah.
    const dataUrl = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,(.*)$/is.exec(row.proof_data);
    const declaredType = dataUrl?.[1]?.toLowerCase() ?? null;
    const base64 = dataUrl ? dataUrl[2] : row.proof_data;

    let bytes: Uint8Array;
    try {
      const bin = atob(base64.replace(/\s/g, ''));
      bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    } catch {
      return json({ error: 'Data bukti rusak.' }, 500);
    }

    const sniffed =
      bytes[0] === 0xff && bytes[1] === 0xd8
        ? 'image/jpeg'
        : bytes[0] === 0x89 && bytes[1] === 0x50
          ? 'image/png'
          : String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF'
            ? 'image/webp'
            : String.fromCharCode(...bytes.slice(0, 4)) === '%PDF'
              ? 'application/pdf'
              : null;
    const type =
      declaredType && ALLOWED_TYPES.has(declaredType)
        ? declaredType
        : (sniffed ?? 'application/octet-stream');
    const filename = (row.proof_name || `bukti-${id}`).replace(/[^\w.\- ]+/g, '_').slice(0, 160);

    return new Response(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, {
      status: 200,
      headers: {
        'content-type': type,
        'content-disposition': `inline; filename="${filename}"`,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  } catch (err) {
    console.error('proof fetch failed', err);
    return json({ error: 'Gagal memuat bukti pembayaran.' }, 500);
  }
};
