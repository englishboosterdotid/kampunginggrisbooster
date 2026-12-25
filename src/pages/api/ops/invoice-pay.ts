export const prerender = false;

import type { APIRoute } from 'astro';
import { getDb, getSettings, updatePaymentSnap } from '../../../lib/db';
import { createSnapTransaction, makeOrderId, midtransConfig } from '../../../lib/midtrans';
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

/**
 * Migrasi aditif saja: tambah kolom invoice_id ke payments bila belum ada.
 * Data existing tidak diubah; backup D1 wajib sebelum migrasi produksi.
 */
async function ensurePaymentsInvoiceColumn(db: D1Database): Promise<boolean> {
  const { results } = await db.prepare(`PRAGMA table_info(payments)`).all<{ name: string }>();
  if ((results ?? []).some((c: { name: string }) => c.name === 'invoice_id')) return true;
  try {
    await db.prepare(`ALTER TABLE payments ADD COLUMN invoice_id INTEGER`).run();
    return true;
  } catch (err) {
    console.error('payments.invoice_id migration failed', err);
    return false;
  }
}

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

    // Rencana DP: tagih DP dulu sampai terverifikasi, setelah itu sisa.
    const plan = String(inv.payment_plan ?? 'lunas').toLowerCase() === 'dp' ? 'dp' : 'lunas';
    const dpTarget = Math.max(0, Math.round(inv.dp_amount || 0));
    const paidSoFar = Math.max(0, Math.round(inv.paid_amount || 0));
    const amountDueNow =
      plan === 'dp' && dpTarget > paidSoFar
        ? Math.min(remaining, dpTarget - paidSoFar)
        : remaining;
    const isDpCharge = plan === 'dp' && dpTarget > paidSoFar;

    const orderId = makeOrderId(/sail/i.test(inv.brand ?? '') ? 'SAIL' : 'EB');
    const hasInvoiceColumn = await ensurePaymentsInvoiceColumn(db);
    const kind = isDpCharge || amountDueNow < Math.round(inv.total) ? 'dp' : 'full';

    // Baris payments dulu, baru Snap: webhook selalu menemukan order-nya.
    if (hasInvoiceColumn) {
      await db
        .prepare(
          `INSERT INTO payments
             (order_id, invoice_id, program_slug, customer_name, customer_email, customer_phone,
              gross_amount, total_amount, remaining_amount, due_date, kind)
           VALUES (?, ?, 'invoice', ?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .bind(
          orderId, inv.id, inv.customer_name, inv.customer_email, inv.customer_phone,
          amountDueNow, Math.round(inv.total), Math.max(remaining - amountDueNow, 0),
          inv.due_date, kind,
        )
        .run();
    } else {
      await db
        .prepare(
          `INSERT INTO payments
             (order_id, program_slug, customer_name, customer_email, customer_phone, gross_amount, kind)
           VALUES (?, 'invoice', ?, ?, ?, ?, ?)`,
        )
        .bind(orderId, inv.customer_name, inv.customer_email, inv.customer_phone, amountDueNow, kind)
        .run();
    }

    const result = await createSnapTransaction(config, {
      orderId,
      grossAmount: amountDueNow,
      items: [
        {
          id: `invoice-${inv.invoice_no}`.slice(0, 50),
          name: `${isDpCharge ? 'DP' : 'Pembayaran'} invoice ${inv.invoice_no}`.slice(0, 50),
          price: amountDueNow,
          quantity: 1,
        },
      ],
      customer: {
        name: inv.customer_name,
        email: inv.customer_email || undefined,
        phone: inv.customer_phone || undefined,
      },
      finishUrl: `${url.origin}/bayar/${encodeURIComponent(inv.public_code)}`,
      notificationUrl: `${url.origin}/api/payments/notification`,
      expiryMinutes: 60 * 24,
    });

    if (!result.ok) {
      await db
        .prepare(`UPDATE payments SET status = 'failed', updated_at = datetime('now') WHERE order_id = ?`)
        .bind(orderId)
        .run()
        .catch(() => {});
      console.error('invoice-pay snap create failed', result.error);
      return json({ error: result.error, code: 'snap_failed' }, 502);
    }

    await updatePaymentSnap(db, orderId, result.token, result.redirectUrl);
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
