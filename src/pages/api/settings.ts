export const prerender = false;

import type { APIRoute } from 'astro';
import { getDb, saveSetting } from '../../lib/db';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

/**
 * Only runtime integration settings are persisted here.
 *
 * Public contact/social data lives in `src/lib/site.ts` so marketing pages can
 * stay prerendered (static HTML). Saving it to D1 would silently have no effect
 * on the rendered site, so those keys are intentionally rejected.
 */
const ALLOWED = new Set([
  'imagekit_public_key',
  'imagekit_private_key',
  'imagekit_url_endpoint',
  'imagekit_folder',
  'gemini_api_key',
  'midtrans_server_key',
  'midtrans_client_key',
  'midtrans_is_production',
  'midtrans_dp_percent',
]);

/** Secret fields are never sent back to the browser; an empty value keeps the stored one. */
const SECRET = new Set(['imagekit_private_key', 'gemini_api_key', 'midtrans_server_key']);

export const POST: APIRoute = async ({ request, locals }) => {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Payload tidak valid.' }, 400);
  }

  try {
    const db = getDb(locals);
    let saved = 0;

    for (const [key, raw] of Object.entries(body)) {
      if (!ALLOWED.has(key)) continue;
      if (typeof raw !== 'string') continue;

      const value = raw.trim();
      if (SECRET.has(key) && value === '') continue;

      await saveSetting(db, key, value.slice(0, 1000));
      saved += 1;
    }

    return json({ ok: true, saved });
  } catch (err) {
    console.error('save settings failed', err);
    return json({ error: 'Gagal menyimpan pengaturan.' }, 500);
  }
};
