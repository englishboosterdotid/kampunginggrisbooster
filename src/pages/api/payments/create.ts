export const prerender = false;

import type { APIRoute } from 'astro';
import { getDb } from '../../../lib/db';
import { canonicalOrigin, resolveMidtrans } from '../../../lib/integrations';
import { createRegistration, RegistrationError } from '../../../lib/registration';
import { recordAttempt } from '../../../lib/throttle';

/**
 * Endpoint kompatibilitas checkout program.
 * Sekarang memakai alur pendaftaran yang sama dengan /pendaftaran:
 * lead + peserta waiting + invoice dibuat sebelum Snap Midtrans.
 */
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });

const clean = (value: unknown, max: number) =>
  typeof value === 'string' ? value.trim().slice(0, max) : '';

export const POST: APIRoute = async ({ request, locals, url }) => {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Format permintaan tidak valid.' }, 400);
  }

  if (clean(body.website, 100)) return json({ ok: true, ignored: true });
  const consent = body.consent === true || body.consent === 'true' || body.consent === 'on';
  if (!consent) {
    return json({ error: 'Persetujuan Syarat & Ketentuan wajib dicentang.' }, 422);
  }

  const phone = clean(body.phone, 32);
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  try {
    const db = getDb(locals);
    if (await recordAttempt(db, `payments-create:${ip}:${phone.replace(/\D/g, '')}`)) {
      return json({ error: 'Terlalu banyak percobaan pembayaran. Coba lagi dalam 10 menit.' }, 429);
    }
    const config = await resolveMidtrans(locals);
    const result = await createRegistration(
      db,
      {
        name: clean(body.name, 120),
        phone,
        email: clean(body.email, 160),
        variantId: clean(body.variant ?? body.program, 100),
        paymentPlan: body.kind === 'dp' || body.paymentPlan === 'dp' ? 'dp' : 'full',
        paymentMethod: body.paymentMethod === 'manual' ? 'manual' : 'midtrans',
        startDate: clean(body.startDate ?? body.start, 20),
        domicile: clean(body.domicile, 160),
        level: clean(body.level, 120),
        target: clean(body.target, 240),
        notes: clean(body.notes ?? body.message, 1000),
        source: clean(body.source, 80) || 'checkout-program',
        idempotencyKey: clean(body.idempotencyKey, 80),
      },
      canonicalOrigin(locals, url.origin),
      config,
    );

    if (!result.orderId && result.warning) {
      return json(
        {
          ok: false,
          error: result.warning,
          code: config.configured ? 'snap_failed' : 'not_configured',
          invoiceNo: result.invoice.invoice_no,
          paymentUrl: result.paymentUrl,
          redirectUrl: result.paymentUrl,
        },
        config.configured ? 502 : 503,
      );
    }

    return json({
      ok: true,
      orderId: result.orderId,
      token: result.token,
      redirectUrl: result.redirectUrl,
      paymentUrl: result.paymentUrl,
      invoiceNo: result.invoice.invoice_no,
      amount: result.amountDueNow,
      total: result.invoice.total,
      remaining: Math.max(0, result.invoice.total - result.amountDueNow),
      dueDate: result.invoice.due_date,
      kind: result.invoice.payment_plan === 'dp' ? 'dp' : 'full',
    });
  } catch (err) {
    if (err instanceof RegistrationError) {
      return json({ error: err.message, fields: err.fields, code: err.code }, err.status);
    }
    console.error('payments/create failed', err);
    return json({ error: 'Pembayaran gagal diproses. Coba lagi.' }, 500);
  }
};
