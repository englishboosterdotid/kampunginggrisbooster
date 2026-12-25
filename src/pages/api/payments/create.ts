export const prerender = false;

import type { APIRoute } from 'astro';
import { variantById } from '../../../data/programs';
import { DP_PERCENT, DP_REMAINDER_DUE_ISO, dpAmount } from '../../../data/policy';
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

/** DP offline final: 30% dari biaya program, minimal Rp250.000 (lihat data/policy). */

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
  const variantId = str(body.variant, 80) || str(body.program, 80);
  const kind = body.kind === 'full' ? 'full' : 'dp';
  const leadId = typeof body.leadId === 'number' ? body.leadId : null;

  const errors: Record<string, string> = {};
  if (name.length < 2) errors.name = 'Nama minimal 2 karakter.';
  if (!/^[+()\d\s-]{8,20}$/.test(phone)) errors.phone = 'Nomor WhatsApp tidak valid.';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) errors.email = 'Format email tidak valid.';

  // Price always comes from the exact variant (mode + sessions). A bare
  // program slug is ambiguous now that online/offline packages differ, and
  // rombongan/proposal packages are not checkoutable at any price.
  const found = variantById(variantId);
  const program = found?.program;
  const variant = found?.variant;
  if (!found || !variant?.checkout || !(variant.price > 0)) {
    errors.program =
      variant && !variant.checkout && variant.camp && (variant.mainPerDay ?? 0) >= 3
        ? 'Full camp program ini masuk daftar tunggu untuk intake berikutnya. Intake 11 Januari 2027 pilih Main 1–2/hari, private, atau online, atau chat admin untuk masuk daftar tunggu.'
        : 'Pilih paket program (mode, durasi, dan intensitas) yang tersedia.';
  }
  // DP hanya untuk program offline; paket online dibayar lunas.
  if (kind === 'dp' && variant && variant.mode !== 'Offline') {
    errors.program = 'DP hanya tersedia untuk program offline. Paket online dibayar lunas.';
  }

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

  const percent = DP_PERCENT;
  const baseAmount = variant!.price;
  const grossAmount = kind === 'full' ? baseAmount : dpAmount(baseAmount, percent);
  const remainingAmount = Math.max(baseAmount - grossAmount, 0);
  // Sisa DP paling lambat 3 hari sebelum kelas mulai (intake 11 Jan 2027 → 8 Jan 2027).
  const dueDate = kind === 'dp' && remainingAmount > 0 ? DP_REMAINDER_DUE_ISO : null;

  const orderId = makeOrderId();

  const items: SnapItem[] = [
    {
      id: `${variant!.id}-${kind}`.slice(0, 50),
      name: `${program!.short} ${variant!.label} — ${kind === 'full' ? 'bayar lunas' : `DP ${percent}%`}`.slice(0, 50),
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
      // Stored in program_slug: the variant id encodes program+mode+sessions.
      programSlug: variant!.id,
      customerName: name,
      customerEmail: email || null,
      customerPhone: phone || null,
      grossAmount,
      totalAmount: baseAmount,
      remainingAmount,
      dueDate,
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
    totalAmount: baseAmount,
    remainingAmount,
    dueDate,
    kind,
  });
};
