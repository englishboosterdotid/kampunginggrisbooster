export const prerender = false;

import type { APIRoute } from 'astro';
import { getDb, getSettings, updatePaymentSnap } from '../../../../lib/db';
import { createSnapTransaction, makeOrderId, midtransConfig } from '../../../../lib/midtrans';
// Backend ops dibangun paralel; kontrak nama fungsi ini yang disepakati.
import { ensureOps } from '../../../../lib/ops';
import { site } from '../../../../lib/site';
import { POLICY_PATH, policyShortSummary } from '../../../../data/policy';
import { recordAttempt } from '../../../../lib/throttle';

/**
 * Invoice publik: GET info aman, POST konfirmasi pembayaran manual,
 * POST ?action=midtrans untuk Snap sisa tagihan.
 *
 * public_code adalah kunci aksesnya (tautan dibagikan admin ke peserta),
 * jadi respons GET hanya memuat data yang memang perlu dilihat pembayar:
 * tanpa telepon/email peserta, tanpa catatan internal, tanpa id internal.
 * Pembayaran manual TIDAK mengubah status invoice — finance yang
 * memverifikasi (status menunggu_verifikasi) baru invoice dihitung ulang.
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
  participant_id: number | null;
  customer_name: string;
  customer_phone: string | null;
  customer_email: string | null;
  items: string | null;
  subtotal: number;
  discount: number;
  total: number;
  paid_amount: number;
  remaining: number;
  due_date: string | null;
  payment_plan: string | null;
  dp_amount: number | null;
  start_date: string | null;
  status: string;
};

const CANCELLED = new Set(['batal', 'dibatalkan', 'cancelled', 'canceled', 'void', 'refund']);
const PAID = new Set(['lunas', 'paid', 'settled']);

function isSail(brand: string): boolean {
  return /sail/i.test(brand ?? '');
}

function brandLabel(brand: string): string {
  return isSail(brand)
    ? 'SAIL Academy Pare — Sekolah Hospitality & Kapal Pesiar'
    : 'English Booster Pare';
}

/** Nomor WA admin per brand: settings dulu, fallback nomor publik resmi. */
function adminWhatsapp(brand: string, settings: Record<string, string>): string {
  const fromSettings = isSail(brand) ? settings.wa_sail : settings.wa_english_booster;
  const digits = (fromSettings ?? '').replace(/\D/g, '');
  if (digits.length >= 9) return digits.startsWith('0') ? `62${digits.slice(1)}` : digits;
  return isSail(brand) ? site.sailWhatsapp : site.whatsapp;
}

type PublicItem = { name: string; qty: number; price: number; amount: number };

/** items disimpan JSON; tampilkan hanya nama/qty/harga, buang field lain. */
function parseItems(raw: string | null): PublicItem[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 50).flatMap((entry) => {
      if (!entry || typeof entry !== 'object') return [];
      const e = entry as Record<string, unknown>;
      const name = str(e.name ?? e.description ?? e.label ?? e.title, 160);
      if (!name) return [];
      const qty = Math.max(1, Math.round(Number(e.qty ?? e.quantity ?? 1)) || 1);
      const price = Math.max(0, Math.round(Number(e.price ?? e.unit_price ?? 0)) || 0);
      const amount = Math.max(
        0,
        Math.round(Number(e.amount ?? e.subtotal ?? e.total ?? price * qty)) || 0,
      );
      return [{ name, qty, price, amount }];
    });
  } catch {
    return [];
  }
}

async function findInvoice(db: D1Database, code: string): Promise<InvoiceRow | null> {
  if (!/^[A-Za-z0-9_-]{6,64}$/.test(code)) return null;
  return db
    .prepare(
      `SELECT id, invoice_no, public_code, brand, participant_id, customer_name, customer_phone,
              customer_email, items, subtotal, discount, total, paid_amount,
              remaining, due_date, payment_plan, dp_amount, start_date, status
         FROM ops_invoices WHERE public_code = ? LIMIT 1`,
    )
    .bind(code)
    .first<InvoiceRow>();
}

function remainingOf(inv: InvoiceRow): number {
  const stored = Math.round(Number(inv.remaining));
  if (Number.isFinite(stored)) return Math.max(0, stored);
  return Math.max(0, Math.round(inv.total) - Math.round(inv.paid_amount || 0));
}

function publicView(inv: InvoiceRow, settings: Record<string, string>, pendingManual: number) {
  const remaining = remainingOf(inv);
  const plan = String(inv.payment_plan ?? 'lunas').toLowerCase() === 'dp' ? 'dp' : 'lunas';
  const dpAmountValue = Math.max(0, Math.round(inv.dp_amount || 0));
  const paidAmount = Math.max(0, Math.round(inv.paid_amount || 0));
  const due = inv.due_date ? inv.due_date.slice(0, 10) : null;
  const todayWib = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const overdue = Boolean(remaining > 0 && due && due < todayWib);
  const paymentStateLabel =
    remaining <= 0 && inv.total > 0
      ? 'Lunas'
      : plan === 'dp' && dpAmountValue > 0 && paidAmount >= dpAmountValue
        ? overdue
          ? 'DP terverifikasi — sisa lewat jatuh tempo'
          : 'DP terverifikasi — menunggu sisa'
        : plan === 'dp' && dpAmountValue > 0
          ? overdue
            ? 'DP belum terverifikasi — lewat jatuh tempo'
            : 'Menunggu DP'
          : overdue
            ? 'Lewat jatuh tempo'
            : 'Menunggu pembayaran';
  return {
    invoice_no: inv.invoice_no,
    customer_name: inv.customer_name,
    brand: inv.brand,
    brand_label: brandLabel(inv.brand),
    items: parseItems(inv.items),
    subtotal: Math.round(inv.subtotal || 0),
    discount: Math.round(inv.discount || 0),
    total: Math.round(inv.total || 0),
    paid_amount: Math.round(inv.paid_amount || 0),
    remaining,
    status: inv.status,
    due_date: inv.due_date,
    payment_plan: plan,
    dp_amount: dpAmountValue,
    start_date: inv.start_date,
    payment_state_label: paymentStateLabel,
    // Nominal yang diminta sekarang: DP bila belum terverifikasi, selain itu sisa.
    amount_due_now:
      plan === 'dp' && dpAmountValue > paidAmount
        ? Math.min(remaining, dpAmountValue - paidAmount)
        : remaining,
    // Tujuan pembayaran dari settings; kosong tetap kosong (UI mengarahkan
    // ke admin WA), tidak diisi nomor contoh.
    payment_destination: {
      bank_name: settings.bank_name ?? '',
      bank_account: settings.bank_account ?? '',
      bank_holder: settings.bank_holder ?? '',
      ewallet: settings.ewallet ?? '',
      qris_note: settings.qris_note ?? '',
      payment_instructions: settings.payment_instructions ?? '',
    },
    contact: {
      whatsapp: adminWhatsapp(inv.brand, settings),
      pic_admin: settings.pic_admin ?? '',
      jam_layanan: settings.jam_layanan ?? '',
    },
    // Ringkasan kebijakan final untuk ditampilkan sebelum pembayaran.
    // Invoice SAIL tidak memakai teks English Booster; ketentuannya
    // mengikuti invoice/proposal SAIL sendiri.
    policy: isSail(inv.brand)
      ? {
          summary:
            'Ketentuan pembayaran, refund, dan reschedule mengikuti invoice atau proposal SAIL Academy Pare — Sekolah Hospitality & Kapal Pesiar yang kamu terima. Deposit Rp1.000.000 dikembalikan bila program dibatalkan lembaga atau OJT yang dijanjikan tidak tersedia.',
          url: 'https://sail.englishbooster.id',
          link_label: 'Lihat SAIL Academy Pare — Sekolah Hospitality & Kapal Pesiar',
        }
      : {
          summary: policyShortSummary,
          url: POLICY_PATH,
          link_label: 'Baca Syarat & Ketentuan lengkap',
        },
    // Hanya jumlahnya, tanpa data pembayar: cukup untuk status
    // "menunggu verifikasi finance" di halaman bayar.
    pending_manual_payments: pendingManual,
  };
}

/**
 * Migrasi aditif saja: tambah kolom invoice_id ke payments bila belum ada.
 * Tidak mengubah/menghapus data existing (akun admin & pembayaran lama utuh).
 * Backup D1 tetap wajib sebelum migrasi pertama di produksi.
 */
async function ensurePaymentsInvoiceColumn(db: D1Database): Promise<boolean> {
  const { results } = await db
    .prepare(`PRAGMA table_info(payments)`)
    .all<{ name: string }>();
  if ((results ?? []).some((c: { name: string }) => c.name === 'invoice_id')) return true;
  try {
    await db.prepare(`ALTER TABLE payments ADD COLUMN invoice_id INTEGER`).run();
    return true;
  } catch (err) {
    console.error('payments.invoice_id migration failed', err);
    return false;
  }
}

/** Buat Snap untuk sisa invoice + baris payments ber-invoice_id. */
async function createInvoiceSnap(
  db: D1Database,
  inv: InvoiceRow,
  origin: string,
): Promise<
  | { ok: true; orderId: string; token: string; redirectUrl: string; amount: number }
  | { ok: false; status: number; error: string; code: string }
> {
  const remaining = remainingOf(inv);
  if (CANCELLED.has(inv.status)) {
    return { ok: false, status: 409, error: 'Invoice ini sudah dibatalkan.', code: 'cancelled' };
  }
  if (remaining <= 0 || PAID.has(inv.status)) {
    return { ok: false, status: 409, error: 'Invoice ini sudah lunas.', code: 'already_paid' };
  }

  const settings = await getSettings(db);
  const config = midtransConfig({
    midtrans_server_key: settings.midtrans_server_key,
    midtrans_client_key: settings.midtrans_client_key,
    midtrans_is_production: settings.midtrans_is_production,
  });
  if (!config.configured) {
    return {
      ok: false,
      status: 503,
      error: 'Pembayaran online belum aktif. Hubungi admin via WhatsApp.',
      code: 'not_configured',
    };
  }

  // Rencana DP: tagih DP dulu sampai terverifikasi, setelah itu sisa tagihan.
  const plan = String(inv.payment_plan ?? 'lunas').toLowerCase() === 'dp' ? 'dp' : 'lunas';
  const dpTarget = Math.max(0, Math.round(inv.dp_amount || 0));
  const paidSoFar = Math.max(0, Math.round(inv.paid_amount || 0));
  const amountDueNow =
    plan === 'dp' && dpTarget > paidSoFar
      ? Math.min(remaining, dpTarget - paidSoFar)
      : remaining;
  const isDpCharge = plan === 'dp' && dpTarget > paidSoFar;

  const orderId = makeOrderId(isSail(inv.brand) ? 'SAIL' : 'EB');
  const hasInvoiceColumn = await ensurePaymentsInvoiceColumn(db);

  // Baris payments dibuat dulu supaya webhook selalu menemukan order-nya,
  // termasuk bila pembayar menutup halaman sebelum Snap selesai.
  const columns = hasInvoiceColumn
    ? `(order_id, invoice_id, program_slug, customer_name, customer_email, customer_phone, gross_amount, total_amount, remaining_amount, due_date, kind)`
    : `(order_id, program_slug, customer_name, customer_email, customer_phone, gross_amount, kind)`;
  const values = hasInvoiceColumn ? `(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)` : `(?, ?, ?, ?, ?, ?, ?)`;
  const kind = isDpCharge || amountDueNow < Math.round(inv.total) ? 'dp' : 'full';
  const binds: unknown[] = hasInvoiceColumn
    ? [
        orderId, inv.id, 'invoice', inv.customer_name, inv.customer_email, inv.customer_phone,
        amountDueNow, Math.round(inv.total), Math.max(remaining - amountDueNow, 0),
        inv.due_date, kind,
      ]
    : [orderId, 'invoice', inv.customer_name, inv.customer_email, inv.customer_phone, amountDueNow, kind];
  await db.prepare(`INSERT INTO payments ${columns} VALUES ${values}`).bind(...binds).run();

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
    console.error('invoice snap create failed', result.error);
    return { ok: false, status: 502, error: result.error, code: 'snap_failed' };
  }

  await updatePaymentSnap(db, orderId, result.token, result.redirectUrl);
  return { ok: true, orderId, token: result.token, redirectUrl: result.redirectUrl, amount: amountDueNow };
}

/* ------------------------------------------------------------------ */
/* GET — info invoice aman                                             */
/* ------------------------------------------------------------------ */

export const GET: APIRoute = async ({ params, locals }) => {
  try {
    const db = getDb(locals);
    await ensureOps(db);
    const inv = await findInvoice(db, params.code ?? '');
    if (!inv) return json({ error: 'Invoice tidak ditemukan.' }, 404);

    const settings = await getSettings(db);
    const pending = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM ops_manual_payments
          WHERE invoice_id = ? AND status IN ('pending', 'menunggu', 'pending')`,
      )
      .bind(inv.id)
      .first<{ n: number }>()
      .catch(() => null);

    return json({ ok: true, invoice: publicView(inv, settings, pending?.n ?? 0) });
  } catch (err) {
    console.error('public invoice GET failed', err);
    return json({ error: 'Gagal memuat invoice.' }, 500);
  }
};

/* ------------------------------------------------------------------ */
/* POST — konfirmasi manual / ?action=midtrans                         */
/* ------------------------------------------------------------------ */

const MAX_PROOF_BYTES = Math.floor(1.5 * 1024 * 1024);
const PROOF_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'application/pdf']);
const METHODS = new Map([
  ['transfer_bank', 'transfer_bank'],
  ['transfer', 'transfer_bank'],
  ['bank_transfer', 'transfer_bank'],
  ['ewallet', 'ewallet'],
  ['e-wallet', 'ewallet'],
  ['qris', 'qris'],
  ['tunai', 'cash'],
  ['cash', 'cash'],
  ['lainnya', 'other'],
  ['other', 'other'],
]);

/** Cek magic bytes supaya ekstensi/MIME palsu tidak lolos. */
function proofTypeMatches(type: string, bytes: Uint8Array): boolean {
  if (type === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (type === 'image/png')
    return bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
  if (type === 'image/webp')
    return (
      String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
      String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
    );
  if (type === 'application/pdf') return String.fromCharCode(...bytes.slice(0, 4)) === '%PDF';
  return false;
}

function decodeProof(
  dataUrl: string,
): { ok: true; type: string; base64: string } | { ok: false; error: string } {
  const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
  if (!match) return { ok: false, error: 'Bukti pembayaran tidak valid.' };
  const type = match[1].toLowerCase();
  if (!PROOF_TYPES.has(type)) {
    return { ok: false, error: 'Bukti harus berupa JPG, PNG, WebP, atau PDF.' };
  }
  const base64 = match[2].replace(/\s/g, '');
  // Perkiraan ukuran hasil decode sebelum benar-benar mendecode.
  const approxBytes = Math.floor((base64.length * 3) / 4);
  if (approxBytes > MAX_PROOF_BYTES) {
    return { ok: false, error: 'Ukuran bukti maksimal 1,5 MB.' };
  }
  let bytes: Uint8Array;
  try {
    const bin = atob(base64);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } catch {
    return { ok: false, error: 'Bukti pembayaran tidak valid.' };
  }
  if (bytes.length === 0 || bytes.length > MAX_PROOF_BYTES) {
    return { ok: false, error: 'Ukuran bukti maksimal 1,5 MB.' };
  }
  if (!proofTypeMatches(type, bytes)) {
    return { ok: false, error: 'Isi file bukti tidak sesuai formatnya (JPG/PNG/WebP/PDF).' };
  }
  return { ok: true, type, base64 };
}

export const POST: APIRoute = async ({ params, request, locals, url }) => {
  const code = params.code ?? '';
  const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Payload tidak valid.' }, 400);
  }

  const action = url.searchParams.get('action') ?? str(body.action, 32);

  try {
    const db = getDb(locals);
    await ensureOps(db);

    // Rate limit per IP + kode invoice (counter D1 bersama, lihat throttle.ts).
    const throttleKey =
      action === 'midtrans'
        ? `public-invoice-midtrans:${ip}:${code}`
        : `public-invoice:${ip}:${code}`;
    try {
      if (await recordAttempt(db, throttleKey)) {
        return json({ error: 'Terlalu banyak percobaan. Coba lagi dalam 10 menit.' }, 429);
      }
    } catch (err) {
      console.error('public invoice throttle unavailable', err);
    }

    const inv = await findInvoice(db, code);
    if (!inv) return json({ error: 'Invoice tidak ditemukan.' }, 404);
    if (CANCELLED.has(inv.status)) {
      return json({ error: 'Invoice ini sudah dibatalkan. Hubungi admin.' }, 409);
    }
    if (inv.status === 'draft') {
      return json({ error: 'Invoice ini belum diterbitkan. Hubungi admin.' }, 409);
    }

    /* --- Midtrans: Snap untuk sisa tagihan --- */
    if (action === 'midtrans') {
      const result = await createInvoiceSnap(db, inv, url.origin);
      if (!result.ok) return json({ error: result.error, code: result.code }, result.status);
      return json({
        ok: true,
        orderId: result.orderId,
        token: result.token,
        redirectUrl: result.redirectUrl,
        amount: result.amount,
      });
    }

    /* --- Transfer manual + bukti: menunggu verifikasi finance --- */
    const remaining = remainingOf(inv);
    if (remaining <= 0 || PAID.has(inv.status)) {
      return json({ error: 'Invoice ini sudah lunas.' }, 409);
    }

    const payerName = str(body.payer_name ?? body.name, 120);
    const payerPhone = str(body.payer_phone ?? body.phone, 32);
    const amount = Math.round(Number(body.amount));
    const paidAtRaw = str(body.paid_at, 40);
    const method = METHODS.get(str(body.method, 32).toLowerCase());
    const proofRaw =
      typeof body.proof === 'string'
        ? body.proof
        : typeof body.proof_data === 'string'
          ? body.proof_data
          : '';
    const proofName =
      str(body.proof_name, 160).replace(/[^\w.\- ]+/g, '_') || 'bukti-pembayaran';

    const errors: Record<string, string> = {};
    if (payerName.length < 2) errors.payer_name = 'Nama pembayar minimal 2 karakter.';
    if (!/^[+()\d\s-]{8,20}$/.test(payerPhone)) errors.payer_phone = 'Nomor WhatsApp tidak valid.';
    if (!Number.isFinite(amount) || amount <= 0) {
      errors.amount = 'Nominal pembayaran tidak valid.';
    } else if (amount > Math.max(Math.round(inv.total), remaining)) {
      errors.amount = 'Nominal melebihi total invoice.';
    }
    if (!method) errors.method = 'Pilih metode pembayaran.';

    let paidAt: string | null = null;
    if (paidAtRaw) {
      const parsed = new Date(paidAtRaw);
      if (Number.isNaN(parsed.getTime())) {
        errors.paid_at = 'Tanggal pembayaran tidak valid.';
      } else if (parsed.getTime() > Date.now() + 24 * 60 * 60 * 1000) {
        errors.paid_at = 'Tanggal pembayaran tidak boleh di masa depan.';
      } else {
        paidAt = parsed.toISOString();
      }
    }

    if (!proofRaw) errors.proof = 'Unggah bukti pembayaran (JPG/PNG/WebP/PDF, maks. 1,5 MB).';
    if (Object.keys(errors).length > 0) {
      return json({ error: 'Periksa kembali data pembayaran.', fields: errors }, 422);
    }

    const proof = decodeProof(proofRaw);
    if (!proof.ok) {
      return json({ error: proof.error, fields: { proof: proof.error } }, 422);
    }

    // Kolom ops_manual_payments aktual tidak punya payer_phone/proof_type:
    // nomor WA pembayar dicatat di notes, tipe bukti terbaca dari dataURL
    // proof_data (konvensi backend ops & panel admin).
    const userNotes = str(body.notes, 500);
    const notes = [`WA pembayar: ${payerPhone}`, userNotes].filter(Boolean).join(' · ');
    const inserted = await db
      .prepare(
        `INSERT INTO ops_manual_payments
           (invoice_id, participant_id, brand, payer_name, amount, paid_at, method,
            proof_name, proof_data, status, notes)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)`,
      )
      .bind(
        inv.id,
        inv.participant_id,
        inv.brand,
        payerName,
        amount,
        paidAt,
        method,
        proofName,
        `data:${proof.type};base64,${proof.base64}`,
        notes,
      )
      .run();

    // Sengaja TIDAK menyentuh ops_invoices: status lunas/sebagian hanya
    // berubah setelah finance memverifikasi bukti ini.
    return json(
      {
        ok: true,
        id: inserted.meta?.last_row_id ?? null,
        status: 'pending',
        message:
          'Bukti pembayaran diterima dan menunggu verifikasi finance. Invoice belum dinyatakan lunas sampai verifikasi selesai.',
      },
      201,
    );
  } catch (err) {
    console.error('public invoice POST failed', err);
    return json({ error: 'Gagal memproses pembayaran. Coba lagi atau hubungi admin.' }, 500);
  }
};
