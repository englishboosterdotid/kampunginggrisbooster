export const prerender = false;

import type { APIRoute } from 'astro';
import { getDb, getSettings } from '../../../lib/db';
import { createInvoiceSnap } from '../../../lib/invoice-payment';
import { canonicalOrigin, resolveMidtransFromSettings } from '../../../lib/integrations';
// Backend ops dibangun paralel; kontrak nama fungsi ini yang disepakati.
import { audit, assertCsrf, ensureOps, OpsError, requireUser } from '../../../lib/ops';

/**
 * Admin membuat Snap Midtrans untuk sisa tagihan invoice.
 * Webhook existing (/api/payments/notification) yang menandai lunas dan
 * menghitung ulang invoice lewat payments.invoice_id.
 */

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });

const str = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

type InvoiceRow = {
  id: number;
  invoice_no: string;
  public_code: string;
  brand: string;
  customer_name: string;
  customer_phone: string | null;
  customer_email: string | null;
  total: number;
  paid_amount: number;
  remaining: number;
  due_date: string | null;
  payment_plan: string | null;
  dp_amount: number | null;
  status: string;
};

const CANCELLED = new Set(['batal', 'dibatalkan', 'cancelled', 'canceled', 'void', 'refund', 'draft']);
const PAID = new Set(['lunas', 'paid', 'settled']);

export const POST: APIRoute = async ({ request, locals, url }) => {
  let user;
  try {
    assertCsrf(request);
    ({ user } = await requireUser(locals));
  } catch (err) {
    if (err instanceof OpsError) return json({ error: err.message }, err.status);
    throw err;
  }
  if (!['owner', 'admin', 'finance'].includes(user.role)) {
    return json({ error: 'Tidak punya akses untuk tindakan ini.' }, 403);
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Payload tidak valid.' }, 400);
  }

  const invoiceId = Math.round(Number(body.invoice_id ?? body.invoiceId ?? body.id));
  const invoiceNo = str(body.invoice_no, 64);
  const publicCode = str(body.public_code ?? body.code, 64);
  if (!(invoiceId > 0) && !invoiceNo && !publicCode) {
    return json({ error: 'invoice_id wajib diisi.' }, 422);
  }

  try {
    const db = getDb(locals);
    await ensureOps(db);

    const inv =
      invoiceId > 0
        ? await db
            .prepare(`SELECT * FROM ops_invoices WHERE id = ? LIMIT 1`)
            .bind(invoiceId)
            .first<InvoiceRow>()
        : invoiceNo
          ? await db
              .prepare(`SELECT * FROM ops_invoices WHERE invoice_no = ? LIMIT 1`)
              .bind(invoiceNo)
              .first<InvoiceRow>()
          : await db
              .prepare(`SELECT * FROM ops_invoices WHERE public_code = ? LIMIT 1`)
              .bind(publicCode)
              .first<InvoiceRow>();

    if (!inv) return json({ error: 'Invoice tidak ditemukan.' }, 404);
    if (CANCELLED.has(inv.status)) return json({ error: 'Invoice ini sudah dibatalkan.' }, 409);

    const remaining = Math.max(
      0,
      Number.isFinite(Number(inv.remaining))
        ? Math.round(Number(inv.remaining))
        : Math.round(inv.total) - Math.round(inv.paid_amount || 0),
    );
    if (remaining <= 0 || PAID.has(inv.status)) {
      return json({ error: 'Invoice ini sudah lunas.' }, 409);
    }

    const settings = await getSettings(db);
    const config = resolveMidtransFromSettings(locals, settings);
    const result = await createInvoiceSnap(db, inv, canonicalOrigin(locals, url.origin), config);
    if (!result.ok) {
      return json({ error: result.error, code: result.code }, result.status);
    }
    const { orderId, amount: amountDueNow } = result;
    await audit(db, user, 'invoice.midtrans.create', 'invoices', inv.id, {
      order_id: orderId,
      invoice_no: inv.invoice_no,
      amount: amountDueNow,
    });

    return json({
      ok: true,
      orderId,
      token: result.token,
      redirectUrl: result.redirectUrl,
      amount: amountDueNow,
      invoice_no: inv.invoice_no,
    });
  } catch (err) {
    console.error('invoice-pay failed', err);
    return json({ error: 'Gagal membuat pembayaran Midtrans.' }, 500);
  }
};
