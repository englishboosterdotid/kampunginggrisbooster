export const prerender = false;

import type { APIRoute } from 'astro';
import { getDb, getSettings } from '../../../lib/db';
import { midtransConfig } from '../../../lib/midtrans';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

/**
 * Verifies Midtrans credentials without saving them.
 *
 * There is no dedicated "who am I" endpoint in Snap, so the cheapest reliable
 * probe is a transaction request with a deliberately invalid payload: correct
 * credentials produce a 4xx *parameter* error, while wrong credentials produce
 * 401 "Access denied, please check client or server key".
 */
export const POST: APIRoute = async ({ request, locals }) => {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Payload tidak valid.' }, 400);
  }

  const stored = await getSettings(getDb(locals));

  const pick = (key: string) => {
    const v = body[key];
    return typeof v === 'string' && v.trim() ? v.trim() : (stored[key] ?? '');
  };

  const config = midtransConfig({
    midtrans_server_key: pick('midtrans_server_key'),
    midtrans_client_key: pick('midtrans_client_key'),
    midtrans_is_production: pick('midtrans_is_production') || '0',
  });

  if (!config.configured) {
    return json({ error: 'Server key dan Client key wajib diisi.' }, 422);
  }

  const auth = btoa(`${config.serverKey}:`);

  try {
    const res = await fetch(`${config.apiBase}/transactions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Basic ${auth}`,
      },
      // Intentionally incomplete: we only care whether auth passes.
      body: JSON.stringify({}),
    });

    if (res.status === 401 || res.status === 403) {
      return json(
        {
          ok: false,
          error:
            'Server key ditolak Midtrans. Periksa apakah key cocok dengan lingkungan (sandbox/production).',
        },
        401,
      );
    }

    return json({
      ok: true,
      environment: config.isProduction ? 'production' : 'sandbox',
      clientKey: config.clientKey,
      message: config.isProduction
        ? 'Kredensial production diterima.'
        : 'Kredensial sandbox diterima.',
    });
  } catch (err) {
    return json(
      { error: err instanceof Error ? err.message : 'Gagal menghubungi Midtrans.' },
      502,
    );
  }
};
