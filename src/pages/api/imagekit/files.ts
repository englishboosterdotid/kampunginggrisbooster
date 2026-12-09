export const prerender = false;

import type { APIRoute } from 'astro';
import { listImageKitFiles, deleteImageKitFile } from '../../../lib/imagekit';
import { resolveImageKit } from '../../../lib/integrations';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

export const GET: APIRoute = async ({ locals, url }) => {
  const cfg = await resolveImageKit(locals);
  if (!cfg.configured) return json({ error: 'ImageKit belum dikonfigurasi.', files: [] }, 503);

  const limit = Math.min(Number(url.searchParams.get('limit') ?? '40') || 40, 100);

  try {
    const files = await listImageKitFiles(cfg.privateKey, limit, cfg.folder);
    return json({ files, endpoint: cfg.urlEndpoint });
  } catch (err) {
    console.error('imagekit list failed', err);
    return json({ error: 'Gagal memuat media dari ImageKit.', files: [] }, 502);
  }
};

export const DELETE: APIRoute = async ({ locals, request }) => {
  const cfg = await resolveImageKit(locals);
  if (!cfg.configured) return json({ error: 'ImageKit belum dikonfigurasi.' }, 503);

  let body: { fileId?: string };
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Payload tidak valid.' }, 400);
  }

  if (!body.fileId) return json({ error: 'fileId wajib diisi.' }, 422);

  const ok = await deleteImageKitFile(cfg.privateKey, body.fileId);
  return ok ? json({ ok: true }) : json({ error: 'Gagal menghapus file.' }, 502);
};
