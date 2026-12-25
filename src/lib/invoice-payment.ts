import { updatePaymentSnap } from './db';
import {
  createSnapTransaction,
  makeOrderId,
  type MidtransConfig,
} from './midtrans';

export type PayableInvoice = {
  id: number;
  invoice_no: string;
  public_code: string;
  brand: string;
  participant_id?: number | null;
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

const CANCELLED = new Set(['batal', 'dibatalkan', 'cancelled', 'canceled', 'void', 'refund']);
const PAID = new Set(['lunas', 'paid', 'settled']);

export function invoiceRemaining(inv: PayableInvoice): number {
  const stored = Math.round(Number(inv.remaining));
  if (Number.isFinite(stored)) return Math.max(0, stored);
  return Math.max(0, Math.round(inv.total) - Math.round(inv.paid_amount || 0));
}

export function invoiceAmountDueNow(inv: PayableInvoice): number {
  const remaining = invoiceRemaining(inv);
  const plan = String(inv.payment_plan ?? 'lunas').toLowerCase() === 'dp' ? 'dp' : 'lunas';
  const dpTarget = Math.max(0, Math.round(inv.dp_amount || 0));
  const paid = Math.max(0, Math.round(inv.paid_amount || 0));
  return plan === 'dp' && dpTarget > paid
    ? Math.min(remaining, dpTarget - paid)
    : remaining;
}

async function ensurePaymentColumns(db: D1Database) {
  const { results } = await db.prepare('PRAGMA table_info(payments)').all<{ name: string }>();
  const existing = new Set((results ?? []).map((c) => c.name));
  for (const [column, definition] of [
    ['invoice_id', 'INTEGER'],
    ['participant_id', 'INTEGER'],
    ['total_amount', 'INTEGER'],
    ['remaining_amount', 'INTEGER'],
    ['due_date', 'TEXT'],
  ] as const) {
    if (existing.has(column)) continue;
    try {
      await db.prepare(`ALTER TABLE payments ADD COLUMN ${column} ${definition}`).run();
      existing.add(column);
    } catch {
      // Request lain mungkin baru menambahkannya.
    }
  }
  return existing;
}

/**
 * Membuat transaksi Snap untuk nominal yang harus dibayar sekarang.
 * Baris payments disimpan sebelum memanggil Midtrans agar webhook selalu
 * menemukan order. Nominal DP/sisa dihitung server dari invoice.
 */
export async function createInvoiceSnap(
  db: D1Database,
  inv: PayableInvoice,
  origin: string,
  config: MidtransConfig,
  opts: { leadId?: number | null; programSlug?: string | null } = {},
): Promise<
  | { ok: true; orderId: string; token: string; redirectUrl: string; amount: number }
  | { ok: false; status: number; error: string; code: string }
> {
  const remaining = invoiceRemaining(inv);
  if (CANCELLED.has(inv.status)) {
    return { ok: false, status: 409, error: 'Invoice ini sudah dibatalkan.', code: 'cancelled' };
  }
  if (inv.status === 'draft') {
    return { ok: false, status: 409, error: 'Invoice ini belum diterbitkan.', code: 'draft' };
  }
  if (remaining <= 0 || PAID.has(inv.status)) {
    return { ok: false, status: 409, error: 'Invoice ini sudah lunas.', code: 'already_paid' };
  }
  if (!config.configured) {
    return {
      ok: false,
      status: 503,
      error:
        'Midtrans belum aktif karena Server Key/Client Key belum tersimpan di Pengaturan admin. Invoice tetap dibuat; gunakan transfer manual atau hubungi admin.',
      code: 'not_configured',
    };
  }

  const amountDueNow = invoiceAmountDueNow(inv);
  const existing = await db
    .prepare(
      `SELECT order_id, snap_token, snap_redirect FROM payments
        WHERE invoice_id = ? AND status = 'pending' AND gross_amount = ?
          AND snap_redirect IS NOT NULL AND snap_redirect <> ''
          AND created_at >= datetime('now', '-23 hours')
        ORDER BY id DESC LIMIT 1`,
    )
    .bind(inv.id, amountDueNow)
    .first<{ order_id: string; snap_token: string | null; snap_redirect: string | null }>()
    .catch(() => null);
  if (existing?.snap_redirect) {
    return {
      ok: true,
      orderId: existing.order_id,
      token: existing.snap_token ?? '',
      redirectUrl: existing.snap_redirect,
      amount: amountDueNow,
    };
  }
  const plan = String(inv.payment_plan ?? 'lunas').toLowerCase() === 'dp' ? 'dp' : 'lunas';
  const isDpCharge =
    plan === 'dp' && Math.max(0, Math.round(inv.dp_amount || 0)) > Math.round(inv.paid_amount || 0);
  const orderId = makeOrderId(/sail/i.test(inv.brand ?? '') ? 'SAIL' : 'EB');
  const columns = await ensurePaymentColumns(db);
  const kind = isDpCharge || amountDueNow < Math.round(inv.total) ? 'dp' : 'full';

  const baseColumns = [
    'order_id', 'lead_id', 'program_slug', 'customer_name', 'customer_email',
    'customer_phone', 'gross_amount', 'kind',
  ];
  const baseValues: unknown[] = [
    orderId,
    opts.leadId ?? null,
    opts.programSlug ?? 'invoice',
    inv.customer_name,
    inv.customer_email,
    inv.customer_phone,
    amountDueNow,
    kind,
  ];
  const optional: Array<[string, unknown]> = [
    ['invoice_id', inv.id],
    ['participant_id', inv.participant_id ?? null],
    ['total_amount', Math.round(inv.total)],
    ['remaining_amount', Math.max(remaining - amountDueNow, 0)],
    ['due_date', inv.due_date],
  ];
  for (const [column, value] of optional) {
    if (!columns.has(column)) continue;
    baseColumns.push(column);
    baseValues.push(value);
  }

  await db
    .prepare(
      `INSERT INTO payments (${baseColumns.join(', ')})
       VALUES (${baseColumns.map(() => '?').join(', ')})`,
    )
    .bind(...baseValues)
    .run();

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
    finishUrl: `${origin}/bayar/${encodeURIComponent(inv.public_code)}`,
    notificationUrl: `${origin}/api/payments/notification`,
    expiryMinutes: 60 * 24,
  });

  if (!result.ok) {
    await db
      .prepare(`UPDATE payments SET status = 'failed', updated_at = datetime('now') WHERE order_id = ?`)
      .bind(orderId)
      .run()
      .catch(() => {});
    return { ok: false, status: 502, error: result.error, code: 'snap_failed' };
  }

  await updatePaymentSnap(db, orderId, result.token, result.redirectUrl);
  return {
    ok: true,
    orderId,
    token: result.token,
    redirectUrl: result.redirectUrl,
    amount: amountDueNow,
  };
}
