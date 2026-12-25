export const prerender = false;

import type { APIRoute } from 'astro';
import { applyNotification, getDb, getPaymentByOrderId, getSettings } from '../../../lib/db';
import { mapStatus, midtransConfig, verifyNotification } from '../../../lib/midtrans';
// Backend ops dibangun paralel; kontrak nama fungsi ini yang disepakati.
import { ensureOps, recomputeInvoice } from '../../../lib/ops';

/**
 * Midtrans HTTP notification (webhook).
 *
 * Contract with Midtrans:
 * - Must return 2xx quickly, otherwise it retries (5× over ~4 hours).
 * - Retries mean this handler runs multiple times for the same event, so every
 *   write is an idempotent UPDATE keyed on `order_id`.
 * - A body that fails signature verification must NOT be trusted. Midtrans is
 *   explicit that merchants carry the loss if they fulfil without verifying.
 *
 * This route is in the middleware's PUBLIC_API allow-list because Midtrans calls
 * it unauthenticated — the signature IS the authentication.
 */
export const POST: APIRoute = async ({ request, locals }) => {
  const raw = await request.text();

  let db: D1Database;
  let serverKey: string;

  try {
    db = getDb(locals);
    const settings = await getSettings(db);
    const config = midtransConfig({
      midtrans_server_key: settings.midtrans_server_key,
      midtrans_client_key: settings.midtrans_client_key,
      midtrans_is_production: settings.midtrans_is_production,
    });
    serverKey = config.serverKey;
  } catch (err) {
    console.error('midtrans webhook: config unavailable', err);
    // 500 makes Midtrans retry later, which is what we want if the DB is down.
    return new Response('config unavailable', { status: 500 });
  }

  const verified = await verifyNotification(raw, serverKey);

  if (!verified.ok) {
    // 401 stops Midtrans from retrying a request we will never accept.
    console.warn('midtrans webhook rejected:', verified.reason);
    return new Response(JSON.stringify({ ok: false, reason: verified.reason }), {
      status: 401,
      headers: { 'content-type': 'application/json' },
    });
  }

  const notification = verified.data;

  try {
    const payment = await getPaymentByOrderId(db, notification.order_id);

    if (!payment) {
      // Unknown order. Return 200 so Midtrans stops retrying — there is nothing
      // to reconcile and a retry storm helps nobody.
      console.warn('midtrans webhook: unknown order', notification.order_id);
      return new Response(JSON.stringify({ ok: true, ignored: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }

    // Guard against a tampered amount even with a valid signature: the signature
    // covers gross_amount, but a mismatch with our stored value means the order
    // was created with a different price than we recorded.
    const notifiedAmount = Number.parseFloat(notification.gross_amount);
    if (Number.isFinite(notifiedAmount) && Math.round(notifiedAmount) !== payment.gross_amount) {
      console.error(
        'midtrans webhook: amount mismatch',
        notification.order_id,
        notifiedAmount,
        payment.gross_amount,
      );
      return new Response(JSON.stringify({ ok: false, reason: 'amount mismatch' }), {
        status: 409,
        headers: { 'content-type': 'application/json' },
      });
    }

    await applyNotification(db, {
      orderId: notification.order_id,
      status: mapStatus(notification),
      transactionStatus: notification.transaction_status,
      fraudStatus: notification.fraud_status ?? null,
      paymentType: notification.payment_type ?? null,
      raw,
    });

    // Invoice payments carry invoice_id (additive column from ops): refresh
    // paid_amount/remaining/status from the verified payment rows. A failure
    // here falls into the catch below → 500 → Midtrans retries, and both
    // applyNotification and the recompute are idempotent.
    const invoiceId = (payment as { invoice_id?: number | null }).invoice_id;
    if (invoiceId) {
      await ensureOps(db);
      await recomputeInvoice(db, invoiceId);
    }

    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  } catch (err) {
    console.error('midtrans webhook failed', err);
    // 500 → Midtrans retries, giving us another chance once the DB recovers.
    return new Response('error', { status: 500 });
  }
};

/**
 * Midtrans sometimes probes the URL with GET while the merchant is configuring
 * it in the dashboard. Answering 200 with a hint avoids a scary 404.
 */
export const GET: APIRoute = () =>
  new Response(JSON.stringify({ ok: true, message: 'Midtrans notification endpoint. Use POST.' }), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
