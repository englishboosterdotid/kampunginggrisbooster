import { variantById } from '../data/programs';
import {
  DP_PERCENT,
  INTAKE_DEADLINE_ISO,
  INTAKE_START_ISO,
  dpAmount,
} from '../data/policy';
import { createInvoiceSnap, invoiceAmountDueNow, type PayableInvoice } from './invoice-payment';
import type { MidtransConfig } from './midtrans';
import { ensureOps, randomCode, todayWib } from './ops';

export type RegistrationInput = {
  name: string;
  phone: string;
  email?: string;
  variantId: string;
  paymentPlan: 'dp' | 'full';
  paymentMethod: 'midtrans' | 'manual';
  startDate?: string;
  domicile?: string;
  level?: string;
  target?: string;
  notes?: string;
  source?: string;
  tracking?: string;
  idempotencyKey?: string;
};

export type RegistrationResult = {
  leadId: number | null;
  participantId: number | null;
  invoice: PayableInvoice & { public_code: string };
  amountDueNow: number;
  paymentUrl: string;
  redirectUrl: string;
  orderId?: string;
  token?: string;
  midtransConfigured: boolean;
  warning?: string;
  duplicate?: boolean;
};

export class RegistrationError extends Error {
  status: number;
  fields?: Record<string, string>;
  code?: string;

  constructor(status: number, message: string, fields?: Record<string, string>, code?: string) {
    super(message);
    this.status = status;
    this.fields = fields;
    this.code = code;
  }
}

function dueDateFor(startDate: string): string {
  const start = new Date(`${startDate}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() - 3);
  return start.toISOString().slice(0, 10);
}

function validIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

async function nextInvoiceNo(db: D1Database, offset = 0): Promise<string> {
  const yyyymm = todayWib().slice(0, 7).replace('-', '');
  const prefix = `INV-${yyyymm}-`;
  const row = await db
    .prepare('SELECT COUNT(*) AS n FROM ops_invoices WHERE invoice_no LIKE ?')
    .bind(`${prefix}%`)
    .first<{ n: number }>();
  return `${prefix}${String((row?.n ?? 0) + 1 + offset).padStart(4, '0')}`;
}

async function findByRegistrationKey(
  db: D1Database,
  key: string,
): Promise<(PayableInvoice & { registration_key?: string | null }) | null> {
  if (!key) return null;
  return db
    .prepare('SELECT * FROM ops_invoices WHERE registration_key = ? LIMIT 1')
    .bind(key)
    .first<PayableInvoice & { registration_key?: string | null }>()
    .catch(() => null);
}

async function existingPendingSnap(db: D1Database, invoiceId: number) {
  return db
    .prepare(
      `SELECT order_id, snap_token, snap_redirect, gross_amount
         FROM payments
        WHERE invoice_id = ? AND status = 'pending'
          AND snap_redirect IS NOT NULL AND snap_redirect <> ''
        ORDER BY id DESC LIMIT 1`,
    )
    .bind(invoiceId)
    .first<{
      order_id: string;
      snap_token: string | null;
      snap_redirect: string | null;
      gross_amount: number;
    }>()
    .catch(() => null);
}

export async function createRegistration(
  db: D1Database,
  input: RegistrationInput,
  origin: string,
  config: MidtransConfig,
): Promise<RegistrationResult> {
  await ensureOps(db);

  const found = variantById(input.variantId);
  const errors: Record<string, string> = {};
  if (input.name.length < 2) errors.name = 'Nama minimal 2 karakter.';
  if (!/^[+()\d\s-]{8,20}$/.test(input.phone)) errors.phone = 'Nomor WhatsApp tidak valid.';
  if (input.email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(input.email)) {
    errors.email = 'Format email tidak valid.';
  }
  if (!found || !found.variant.checkout || found.variant.price <= 0) {
    errors.variant =
      found?.variant.camp && (found.variant.mainPerDay ?? 0) >= 3
        ? 'Paket tinggal di camp program ini masuk daftar tunggu kelas berikutnya. Pilih 1–2 kelas utama per hari, private, atau online.'
        : 'Pilih program, mode, durasi, dan intensitas yang tersedia.';
  }
  if (found && input.paymentPlan === 'dp' && found.variant.mode !== 'Offline') {
    errors.paymentPlan = 'DP hanya untuk program offline. Paket online dibayar lunas.';
  }

  const startDate =
    input.startDate && validIsoDate(input.startDate)
      ? input.startDate
      : found?.variant.mode === 'Offline'
        ? INTAKE_START_ISO
        : '';
  if (input.startDate && !validIsoDate(input.startDate)) {
    errors.startDate = 'Tanggal mulai tidak valid.';
  }
  if (Object.keys(errors).length) {
    throw new RegistrationError(422, 'Periksa kembali data pendaftaran.', errors);
  }

  const { program, variant } = found!;
  const catalog = await db
    .prepare(
      `SELECT id, price, active FROM ops_catalog
        WHERE brand = 'english_booster' AND code = ? LIMIT 1`,
    )
    .bind(variant.id)
    .first<{ id: number; price: number; active: number }>()
    .catch(() => null);
  if (catalog && Number(catalog.active) === 0) {
    throw new RegistrationError(
      422,
      'Paket ini sedang tidak dibuka untuk pendaftaran online. Pilih paket lain atau hubungi admin.',
      { variant: 'Paket ini masuk daftar tunggu / sedang tidak aktif.' },
      'variant_inactive',
    );
  }

  const idempotencyKey = (input.idempotencyKey ?? '').trim().slice(0, 80);
  const existing = await findByRegistrationKey(db, idempotencyKey);
  if (existing) {
    const paymentUrl = `${origin}/bayar/${encodeURIComponent(existing.public_code)}`;
    const pending = input.paymentMethod === 'midtrans'
      ? await existingPendingSnap(db, existing.id)
      : null;
    return {
      leadId: null,
      participantId: existing.participant_id ?? null,
      invoice: existing,
      amountDueNow: pending?.gross_amount ?? invoiceAmountDueNow(existing),
      paymentUrl,
      redirectUrl: pending?.snap_redirect || paymentUrl,
      orderId: pending?.order_id,
      token: pending?.snap_token || undefined,
      midtransConfigured: config.configured,
      duplicate: true,
    };
  }

  const total = variant.price;
  const plan = input.paymentPlan === 'dp' ? 'dp' : 'lunas';
  const dp = plan === 'dp' ? dpAmount(total, DP_PERCENT) : 0;
  const amountDueNow = plan === 'dp' ? dp : total;
  const dueDate = plan === 'dp' && startDate ? dueDateFor(startDate) : null;
  const detailLines = [
    `Pendaftaran online: ${program.name} — ${variant.label}`,
    `Harga: Rp${total.toLocaleString('id-ID')} per peserta`,
    `Pilihan bayar: ${plan === 'dp' ? `DP ${DP_PERCENT}% Rp${dp.toLocaleString('id-ID')}` : 'Lunas'}`,
    `Metode dipilih: ${input.paymentMethod === 'midtrans' ? 'Midtrans' : 'Transfer manual'}`,
    startDate ? `Rencana mulai: ${startDate}` : '',
    input.domicile ? `Domisili: ${input.domicile}` : '',
    input.level ? `Level sekarang: ${input.level}` : '',
    input.target ? `Target: ${input.target}` : '',
    input.notes ? `Catatan: ${input.notes}` : '',
    input.tracking ?? '',
    'Persetujuan Syarat & Ketentuan: ya',
  ].filter(Boolean);

  let leadId: number | null = null;
  let participantId: number | null = null;
  let invoice: (PayableInvoice & { registration_key?: string | null }) | null = null;

  try {
    const lead = await db
      .prepare(
        `INSERT INTO leads
           (name, phone, email, program, message, source, status, brand, pic, mode, value, archived)
         VALUES (?, ?, ?, ?, ?, ?, 'new', 'english_booster', 'Qomar', ?, ?, 0)`,
      )
      .bind(
        input.name,
        input.phone,
        input.email || null,
        program.name,
        detailLines.join('\n').slice(0, 3000),
        (input.source || 'pendaftaran-online').slice(0, 80),
        variant.mode,
        total,
      )
      .run();
    leadId = Number(lead.meta?.last_row_id) || null;

    const participant = await db
      .prepare(
        `INSERT INTO ops_participants
           (lead_id, brand, name, phone, email, program, catalog_id, mode, status,
            start_date, pic, tutor, level, target, address, notes)
         VALUES (?, 'english_booster', ?, ?, ?, ?, ?, ?, 'waiting', ?, 'Qomar', 'Aga', ?, ?, ?, ?)`,
      )
      .bind(
        leadId,
        input.name,
        input.phone,
        input.email || null,
        `${program.name} — ${variant.label}`,
        catalog?.id ?? null,
        variant.mode,
        startDate || null,
        input.level || null,
        input.target || null,
        input.domicile || null,
        detailLines.join('\n').slice(0, 3000),
      )
      .run();
    participantId = Number(participant.meta?.last_row_id) || null;

    const items = JSON.stringify([
      {
        name: `${program.name} — ${variant.label} (per peserta)`,
        qty: 1,
        price: total,
        amount: total,
      },
    ]);
    const notes = [
      `Pendaftaran online dari /pendaftaran. Lead #${leadId ?? '-'}; peserta #${participantId ?? '-'}.`,
      `Metode dipilih: ${input.paymentMethod}. Persetujuan kebijakan: ya.`,
      variant.mode === 'Offline' && startDate === INTAKE_START_ISO
        ? `Intake 11 Januari 2027; pendaftaran/cek level sampai ${INTAKE_DEADLINE_ISO}.`
        : '',
      input.notes ?? '',
    ]
      .filter(Boolean)
      .join(' ')
      .slice(0, 2000);

    for (let attempt = 0; attempt < 5 && !invoice; attempt++) {
      const invoiceNo = await nextInvoiceNo(db, attempt);
      const publicCode = randomCode(24);
      try {
        const inserted = await db
          .prepare(
            `INSERT INTO ops_invoices
               (invoice_no, public_code, brand, participant_id, customer_name,
                customer_phone, customer_email, items, subtotal, discount, total,
                paid_amount, remaining, due_date, payment_plan, dp_amount,
                start_date, status, notes, registration_key)
             VALUES (?, ?, 'english_booster', ?, ?, ?, ?, ?, ?, 0, ?, 0, ?, ?, ?, ?, ?, 'menunggu', ?, ?)`,
          )
          .bind(
            invoiceNo,
            publicCode,
            participantId,
            input.name,
            input.phone,
            input.email || null,
            items,
            total,
            total,
            total,
            dueDate,
            plan,
            dp,
            startDate || null,
            notes,
            idempotencyKey || null,
          )
          .run();
        const invoiceId = Number(inserted.meta?.last_row_id);
        invoice = await db
          .prepare('SELECT * FROM ops_invoices WHERE id = ? LIMIT 1')
          .bind(invoiceId)
          .first<PayableInvoice & { registration_key?: string | null }>();
      } catch (err) {
        const duplicate = await findByRegistrationKey(db, idempotencyKey);
        if (duplicate) {
          invoice = duplicate;
          break;
        }
        if (attempt === 4) throw err;
      }
    }
  } catch (err) {
    // Jangan tinggalkan peserta/lead yatim bila invoice gagal dibuat.
    if (participantId) {
      await db.prepare('DELETE FROM ops_participants WHERE id = ?').bind(participantId).run().catch(() => {});
    }
    if (leadId) {
      await db.prepare('DELETE FROM leads WHERE id = ?').bind(leadId).run().catch(() => {});
    }
    throw err;
  }

  if (!invoice) throw new RegistrationError(500, 'Tagihan pembayaran pendaftaran gagal dibuat.');

  const paymentUrl = `${origin}/bayar/${encodeURIComponent(invoice.public_code)}`;
  if (input.paymentMethod === 'manual') {
    return {
      leadId,
      participantId,
      invoice,
      amountDueNow,
      paymentUrl,
      redirectUrl: paymentUrl,
      midtransConfigured: config.configured,
    };
  }

  const snap = await createInvoiceSnap(db, invoice, origin, config, {
    leadId,
    programSlug: variant.id,
  });
  if (!snap.ok) {
    return {
      leadId,
      participantId,
      invoice,
      amountDueNow,
      paymentUrl,
      redirectUrl: paymentUrl,
      midtransConfigured: config.configured,
      warning: snap.error,
    };
  }

  return {
    leadId,
    participantId,
    invoice,
    amountDueNow: snap.amount,
    paymentUrl,
    redirectUrl: snap.redirectUrl || paymentUrl,
    orderId: snap.orderId,
    token: snap.token,
    midtransConfigured: true,
  };
}
