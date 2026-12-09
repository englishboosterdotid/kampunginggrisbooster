export const prerender = false;

import type { APIRoute } from 'astro';
import { createUploadAuth } from '../../../lib/imagekit';
import { resolveImageKit } from '../../../lib/integrations';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' },
  });

/**
 * Returns a short-lived signature so the browser can upload directly to
 * ImageKit. The private key is used here only to compute the HMAC and is
 * never sent to the client.
 */
export const GET: APIRoute = async ({ locals }) => {
  const cfg = await resolveImageKit(locals);

  if (!cfg.configured) {
    return json(
      {
        error: 'ImageKit belum dikonfigurasi.',
        hint: 'Set IMAGEKIT_PUBLIC_KEY, IMAGEKIT_PRIVATE_KEY, dan IMAGEKIT_URL_ENDPOINT.',
      },
      503,
    );
  }

  const auth = await createUploadAuth(cfg.privateKey, 60 * 30);

  return json({
    ...auth,
    publicKey: cfg.publicKey,
    urlEndpoint: cfg.urlEndpoint,
    folder: cfg.folder,
    uploadUrl: 'https://upload.imagekit.io/api/v1/files/upload',
  });
};
