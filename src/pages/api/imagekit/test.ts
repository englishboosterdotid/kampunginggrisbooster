export const prerender = false;

import type { APIRoute } from 'astro';
import { imageKitConfig, listImageKitFiles } from '../../../lib/imagekit';
import { resolveImageKit } from '../../../lib/integrations';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

/**
 * Verifies ImageKit credentials without saving them.
 * Accepts optional overrides so the admin can test before hitting "Simpan".
 */
export const POST: APIRoute = async ({ request, locals }) => {
  let body: {
    publicKey?: string;
    privateKey?: string;
    urlEndpoint?: string;
    folder?: string;
  } = {};

  try {
    body = await request.json();
  } catch {
    /* empty body is fine — fall back to stored config */
  }

  const stored = await resolveImageKit(locals);
  const cfg = imageKitConfig({
    IMAGEKIT_PUBLIC_KEY: body.publicKey?.trim() || stored.publicKey,
    IMAGEKIT_PRIVATE_KEY: body.privateKey?.trim() || stored.privateKey,
    IMAGEKIT_URL_ENDPOINT: body.urlEndpoint?.trim() || stored.urlEndpoint,
    IMAGEKIT_FOLDER: body.folder?.trim() || stored.folder,
  });

  if (!cfg.configured) {
    return json(
      {
        ok: false,
        error:
          'Kredensial belum lengkap. Isi Public key, Private key, dan URL endpoint terlebih dahulu.',
      },
      422,
    );
  }

  try {
    const files = await listImageKitFiles(cfg.privateKey, 1, cfg.folder);
    return json({
      ok: true,
      endpoint: cfg.urlEndpoint,
      folder: cfg.folder,
      filesFound: files.length,
    });
  } catch (err) {
    return json(
      { ok: false, error: err instanceof Error ? err.message : 'Gagal terhubung ke ImageKit.' },
      502,
    );
  }
};
