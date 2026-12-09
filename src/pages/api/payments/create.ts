export const prerender = false;

import type { APIRoute } from 'astro';
import { programs } from '../../../data/programs';
import { createPayment, getDb, getSettings, updatePaymentSnap } from '../../../lib/db';
import {
  createSnapTransaction,
  makeOrderId,
  midtransConfig,
  type SnapItem,
} from '../../../lib/midtrans';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

/** DP percentage comes from settings so the admin can change it without deploying. */
function dpPercent(raw: string | undefined): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0 || n > 100) return 30;
  return Math.round(n);
}

export const POST: APIRoute = async ({ request, locals, url }) => {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Payload tidak valid.' }, 400);
  }

  const name = str(body.name, 120);
  const email = str(body.email, 160);
  const phone = str(body.phone, 32);
  const programSlug = str(body.program, 80);
  const kind = body.kind === 'full' ? 'full' : 'dp';
  const leadId = typeof body.leadId === 'number' ? body.leadId : null;

  const errors: Record<string, string> = {};
  if (name.length < 2) errors.name = 'Nama minimal 2 karakter.';
  if (!/^[+()\d\s-]{8,20}$/.test(phone)) errors.phone = 'Nomor WhatsApp tidak valid.';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) errors.email = 'Format email tidak valid.';

  const program = programs.find((p) => p.slug === programSlug);
  if (!program) errors.program = 'Program tidak ditemukan.';

  if (Object.keys(errors).length > 0) {
    return json({ error: 'Periksa kembali data Anda.', fields: errors }, 422);
  }

  const db = getDb(locals);
  const settings = await getSettings(db);
  const config = midtransConfig({
    midtrans_server_key: settings.midtrans_server_key,
    midtrans_client_key: settings.midtrans_client_key,
    midtrans_is_production: settings.midtrans_is_production,
  });

  if (!config.configured) {
    return json(
      { error: 'Pembayaran online belum aktif. Hubungi admin via WhatsApp.', code: 'not_configured' },
      503,
    );
  }

  const percent = dpPercent(settings.midtrans_dp_percent);
  const baseAmount = (program as { priceAmount: number }).priceAmount;
  const grossAmount =
    kind === 'full' ? baseAmount : Math.round((baseAmount * percent) / 100);

  const orderId = makeOrderId();

  const items: SnapItem[] = [
    {
      id: `${program!.slug}-${kind}`,
      name: `${program!.name} — ${kind === 'full' ? 'pelunasan' : `DP ${percent}%`}`.slice(0, 50),
      price: grossAmount,
      quantity: 1,
    },
  ];

  const origin = url.origin;

  const result = await createSnapTransaction(config, {
    orderId,
    grossAmount,
    items,
    customer: { name, email: email || undefined, phone: phone || undefined },
    finishUrl: `${origin}/pembayaran/${orderId}`,
    notificationUrl: `${origin}/api/payments/notification`,
    expiryMinutes: 60 * 24,
  });

  if (!result.ok) {
    console.error('snap create failed', result.error);
    return json({ error: result.error, code: 'snap_failed' }, 502);
  }

  try {
    await createPayment(db, {
      orderId,
      leadId,
      programSlug: program!.slug,
      customerName: name,
      customerEmail: email || null,
      customerPhone: phone || null,
      grossAmount,
      kind,
    });

    await updatePaymentSnap(db, orderId, result.token, result.redirectUrl);
  } catch (err) {
    console.error('payment insert failed', err);
    // The Snap transaction already exists; the webhook can still reconcile it,
    // but the customer would land on a status page with no record. Fail loudly.
    return json({ error: 'Gagal menyimpan data pembayaran.' }, 500);
  }

  return json({
    ok: true,
    orderId,
    token: result.token,
    redirectUrl: result.redirectUrl,
    grossAmount,
    kind,
  });
};
