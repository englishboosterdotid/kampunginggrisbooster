export const prerender = false;

import type { APIRoute } from 'astro';
import { getDb } from '../../lib/db';
import { canonicalOrigin, resolveMidtrans } from '../../lib/integrations';
import { createRegistration, RegistrationError } from '../../lib/registration';
import { recordAttempt } from '../../lib/throttle';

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

  // Honeypot + waktu isi minimum: bot tidak diberi sinyal field mana yang salah.
  if (clean(body.website, 100)) return json({ ok: true, ignored: true });
  const elapsed = Number(body.elapsed);
  if (!Number.isFinite(elapsed) || elapsed < 2000) {
    return json(
      { error: 'Formulir terkirim terlalu cepat. Periksa data lalu coba lagi.' },
      422,
    );
  }

  const consent = body.consent === true || body.consent === 'true' || body.consent === 'on';
  if (!consent) {
    return json(
      {
        error: 'Persetujuan Syarat & Ketentuan wajib dicentang.',
        fields: { consent: 'Centang persetujuan Syarat & Ketentuan dulu.' },
      },
      422,
    );
  }

  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
  const phone = clean(body.phone, 32);
  try {
    const db = getDb(locals);
    if (await recordAttempt(db, `registration:${ip}:${phone.replace(/\D/g, '')}`)) {
      return json({ error: 'Terlalu banyak percobaan pendaftaran. Coba lagi dalam 10 menit.' }, 429);
    }

    const utmParts = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'fbclid', 'ttclid']
      .map((key) => [key, clean(body[key], 120)] as const)
      .filter(([, value]) => value)
      .map(([key, value]) => `${key}=${value}`);
    const tracking = [
      utmParts.length ? `[UTM] ${utmParts.join(' ')}` : '',
      clean(body.landing_path, 160) ? `Halaman asal: ${clean(body.landing_path, 160)}` : '',
      clean(body.referrer, 300) ? `Referrer: ${clean(body.referrer, 300)}` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const config = await resolveMidtrans(locals);
    const result = await createRegistration(
      db,
      {
        name: clean(body.name, 120),
        phone,
        email: clean(body.email, 160),
        variantId: clean(body.variant ?? body.program, 100),
        paymentPlan: body.paymentPlan === 'dp' || body.kind === 'dp' ? 'dp' : 'full',
        paymentMethod: body.paymentMethod === 'manual' ? 'manual' : 'midtrans',
        startDate: clean(body.startDate ?? body.start, 20),
        domicile: clean(body.domicile, 160),
        level: clean(body.level, 120),
        target: clean(body.target, 240),
        notes: clean(body.notes ?? body.message, 1000),
        source: clean(body.source, 80) || 'pendaftaran-online',
        tracking,
        idempotencyKey: clean(body.idempotencyKey, 80),
      },
      canonicalOrigin(locals, url.origin),
      config,
    );

    return json(
      {
        ok: true,
        leadId: result.leadId,
        participantId: result.participantId,
        invoiceNo: result.invoice.invoice_no,
        invoiceCode: result.invoice.public_code,
        amountDueNow: result.amountDueNow,
        total: result.invoice.total,
        paymentPlan: result.invoice.payment_plan,
        dpAmount: result.invoice.dp_amount,
        dueDate: result.invoice.due_date,
        paymentUrl: result.paymentUrl,
        redirectUrl: result.redirectUrl,
        orderId: result.orderId,
        token: result.token,
        midtransConfigured: result.midtransConfigured,
        warning: result.warning,
        duplicate: result.duplicate ?? false,
      },
      result.duplicate ? 200 : 201,
    );
  } catch (err) {
    if (err instanceof RegistrationError) {
      return json({ error: err.message, fields: err.fields, code: err.code }, err.status);
    }
    console.error('registration failed', err);
    return json({ error: 'Pendaftaran gagal diproses. Coba lagi atau hubungi admin.' }, 500);
  }
};
