/**
 * Backend panel operasional (CRM/admin) English Booster + SAIL Academy Pare.
 *
 * Prinsip migrasi: NON-DESTRUKTIF dan idempoten. `ensureOps(db)` dipanggil di
 * setiap request ops; ia hanya menambah tabel/kolom yang belum ada, membuat
 * backup sekali sebelum migrasi pertama, mempromosikan admin existing paling
 * awal menjadi owner bila belum ada owner, dan men-seed settings/katalog yang
 * belum ada. Akun dan data existing tidak pernah ditimpa atau dihapus.
 */
import { getDb } from './db';
import { programs } from '../data/programs';
import {
  DP_REMAINDER_DUE_ISO,
  INTAKE_DEADLINE_ISO,
  INTAKE_FULL_CAMP_MINIMUM,
  INTAKE_START_ISO,
  INTAKE_TRACKER_START_ISO,
  dpAmount,
  intakeExpansionTemplate,
  intakeGateSummary,
  intakePolicyTemplate,
  refundPolicyTemplate,
  reschedulePolicyTemplate,
} from '../data/policy';

/* ------------------------------------------------------------------ */
/* Tipe DB minimal (menghindari ketergantungan pada tipe global D1)    */
/* ------------------------------------------------------------------ */

export type OpsStmt = {
  bind(...values: unknown[]): OpsStmt;
  first<T = Record<string, unknown>>(): Promise<T | null>;
  all<T = Record<string, unknown>>(): Promise<{ results?: T[] }>;
  run(): Promise<{ meta: { changes: number; last_row_id?: number } }>;
};

export type OpsDb = {
  prepare(sql: string): OpsStmt;
  batch(stmts: OpsStmt[]): Promise<unknown[]>;
};

export type Role = 'owner' | 'admin' | 'finance' | 'tutor' | 'viewer';
export const ROLES: Role[] = ['owner', 'admin', 'finance', 'tutor', 'viewer'];

export type OpsUser = {
  id: number;
  email: string;
  name: string;
  role: Role;
  active: number;
};

export class OpsError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const json = (data: unknown, status = 200, extraHeaders: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'private, no-store',
      ...extraHeaders,
    },
  });

export function errorResponse(err: unknown, fallback = 'Terjadi kesalahan pada server.') {
  if (err instanceof OpsError) return json({ error: err.message }, err.status);
  console.error('ops error', err);
  return json({ error: fallback }, 500);
}

export async function parseBody(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new OpsError(400, 'Payload tidak valid.');
    }
    return body as Record<string, unknown>;
  } catch (err) {
    if (err instanceof OpsError) throw err;
    throw new OpsError(400, 'Payload JSON tidak valid.');
  }
}

/**
 * CSRF untuk semua mutasi: wajib header `x-requested-with` (tidak bisa
 * dikirim form lintas situs tanpa preflight) dan Origin/Referer harus
 * satu host dengan request.
 */
export function checkCsrf(request: Request): boolean {
  if (!request.headers.get('x-requested-with')) return false;
  const host = new URL(request.url).host;
  const origin = request.headers.get('origin');
  if (origin) {
    try {
      return new URL(origin).host === host;
    } catch {
      return false;
    }
  }
  const referer = request.headers.get('referer');
  if (referer) {
    try {
      return new URL(referer).host === host;
    } catch {
      return false;
    }
  }
  return false;
}

export function assertCsrf(request: Request) {
  if (!checkCsrf(request)) throw new OpsError(403, 'Permintaan ditolak (CSRF). Muat ulang halaman lalu coba lagi.');
}

export function randomCode(length: number): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = '';
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/** Tanggal hari ini zona WIB (UTC+7) sebagai YYYY-MM-DD. */
export function todayWib(): string {
  return new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/* ------------------------------------------------------------------ */
/* Tracker target harian intake 11 Januari 2027                        */
/* ------------------------------------------------------------------ */

const DAY_MS = 24 * 60 * 60 * 1000;
const isoToUtc = (iso: string) => new Date(`${iso}T00:00:00Z`).getTime();
const addDaysIso = (iso: string, days: number) =>
  new Date(isoToUtc(iso) + days * DAY_MS).toISOString().slice(0, 10);

/**
 * Target kumulatif per kelas pada akhir tanggal tertentu: ramp lurus dari
 * awal jendela tracker (25 Des 2026) sampai penutupan 8 Jan 2027 menuju
 * minimum 8 peserta/kelas. Ini alat pacing internal, bukan janji publik.
 */
export function intakeTargetCumulative(dateIso: string): number {
  const totalDays =
    Math.round((isoToUtc(INTAKE_DEADLINE_ISO) - isoToUtc(INTAKE_TRACKER_START_ISO)) / DAY_MS) + 1;
  if (dateIso < INTAKE_TRACKER_START_ISO) return 0;
  if (dateIso >= INTAKE_DEADLINE_ISO) return INTAKE_FULL_CAMP_MINIMUM;
  const elapsed =
    Math.round((isoToUtc(dateIso) - isoToUtc(INTAKE_TRACKER_START_ISO)) / DAY_MS) + 1;
  return Math.round(((INTAKE_FULL_CAMP_MINIMUM * elapsed) / totalDays) * 10) / 10;
}

export async function intakeTracker(db: OpsDb) {
  const today = todayWib();
  const targetPerClass = INTAKE_FULL_CAMP_MINIMUM;
  const rowsRes = await db
    .prepare(
      `SELECT id, date, foundation_leads, speaking_leads, cek_level_done,
              foundation_confirmed, speaking_confirmed, dp_verified,
              waitlist_count, pic, notes, updated_at
         FROM ops_intake_daily ORDER BY date ASC LIMIT 60`,
    )
    .all<Record<string, unknown>>()
    .catch(() => ({ results: [] as Record<string, unknown>[] }));
  const rows = (rowsRes.results ?? []).map((row) => ({
    ...row,
    target_cumulative_per_class: intakeTargetCumulative(String(row.date)),
    confirmed_total:
      Number(row.foundation_confirmed ?? 0) + Number(row.speaking_confirmed ?? 0),
  }));
  const latest = rows.length ? rows[rows.length - 1] : null;
  const confirmedFoundation = Number(latest?.foundation_confirmed ?? 0);
  const confirmedSpeaking = Number(latest?.speaking_confirmed ?? 0);
  const gapFoundation = Math.max(0, targetPerClass - confirmedFoundation);
  const gapSpeaking = Math.max(0, targetPerClass - confirmedSpeaking);
  const daysLeft =
    today > INTAKE_DEADLINE_ISO
      ? 0
      : Math.max(
          1,
          Math.round((isoToUtc(INTAKE_DEADLINE_ISO) - isoToUtc(today)) / DAY_MS) + 1,
        );
  const expectedToday = intakeTargetCumulative(today);
  const scalar = async (sql: string, binds: unknown[] = []) => {
    const row = await db
      .prepare(sql)
      .bind(...binds)
      .first<{ n: number }>()
      .catch(() => null);
    return Number(row?.n ?? 0);
  };
  const [crmLeads, crmLeadsToday, crmParticipants, crmDpVerified] = await Promise.all([
    scalar(
      `SELECT COUNT(*) AS n FROM leads WHERE COALESCE(archived, 0) = 0
         AND (source LIKE 'intake-11jan2027%' OR message LIKE '%Intake 11 Januari 2027%')`,
    ),
    scalar(
      `SELECT COUNT(*) AS n FROM leads WHERE COALESCE(archived, 0) = 0
         AND date(created_at, '+7 hours') = ?
         AND (source LIKE 'intake-11jan2027%' OR message LIKE '%Intake 11 Januari 2027%')`,
      [today],
    ),
    scalar(
      `SELECT COUNT(*) AS n FROM ops_participants
         WHERE start_date = ? AND status NOT IN ('cancelled', 'dropped', 'batal')`,
      [INTAKE_START_ISO],
    ),
    scalar(
      `SELECT COUNT(*) AS n FROM ops_invoices
         WHERE start_date = ? AND status NOT IN ('batal', 'refund', 'draft')
           AND paid_amount > 0
           AND (payment_plan = 'lunas' OR paid_amount >= dp_amount)`,
      [INTAKE_START_ISO],
    ),
  ]);

  const status =
    gapFoundation === 0 && gapSpeaking === 0 && latest
      ? 'tercapai'
      : today > INTAKE_DEADLINE_ISO
        ? 'ditutup'
        : !latest
          ? 'belum_ada_data'
          : confirmedFoundation >= Math.floor(expectedToday) && confirmedSpeaking >= Math.floor(expectedToday)
            ? 'sesuai_target'
            : 'di_bawah_target';

  // Kalender target lengkap jendela tracker, digabung realisasi bila ada.
  const byDate = new Map(rows.map((r) => [String(r.date), r]));
  const calendar: Record<string, unknown>[] = [];
  for (
    let d = INTAKE_TRACKER_START_ISO;
    d <= INTAKE_DEADLINE_ISO;
    d = addDaysIso(d, 1)
  ) {
    const row = byDate.get(d);
    calendar.push({
      date: d,
      target_cumulative_per_class: intakeTargetCumulative(d),
      target_cumulative_total: intakeTargetCumulative(d) * 2,
      foundation_confirmed: row ? Number(row.foundation_confirmed ?? 0) : null,
      speaking_confirmed: row ? Number(row.speaking_confirmed ?? 0) : null,
      cek_level_done: row ? Number(row.cek_level_done ?? 0) : null,
      dp_verified: row ? Number(row.dp_verified ?? 0) : null,
      is_today: d === today,
    });
  }

  return {
    today,
    tracker_start: INTAKE_TRACKER_START_ISO,
    deadline: INTAKE_DEADLINE_ISO,
    class_start: INTAKE_START_ISO,
    target_per_class: targetPerClass,
    target_total: targetPerClass * 2,
    days_left_including_today: daysLeft,
    expected_cumulative_today_per_class: expectedToday,
    data_available: Boolean(latest),
    latest_date: latest ? String(latest.date) : null,
    confirmed_foundation: confirmedFoundation,
    confirmed_speaking: confirmedSpeaking,
    confirmed_total: confirmedFoundation + confirmedSpeaking,
    gap_foundation: gapFoundation,
    gap_speaking: gapSpeaking,
    gap_total: gapFoundation + gapSpeaking,
    needed_per_day_foundation: daysLeft ? Math.ceil(gapFoundation / daysLeft) : gapFoundation,
    needed_per_day_speaking: daysLeft ? Math.ceil(gapSpeaking / daysLeft) : gapSpeaking,
    status,
    crm: {
      intake_leads_total: crmLeads,
      intake_leads_today: crmLeadsToday,
      participants_start_2027_01_11: crmParticipants,
      invoices_dp_or_lunas_verified: crmDpVerified,
    },
    rows,
    calendar,
  };
}

/* ------------------------------------------------------------------ */
/* ensureOps — migrasi aditif idempoten                               */
/* ------------------------------------------------------------------ */

const BACKUPS: Array<[string, string]> = [
  ['backup_20261225_users', 'users'],
  ['backup_20261225_leads', 'leads'],
  ['backup_20261225_payments', 'payments'],
  ['backup_20261225_settings', 'settings'],
];

const CREATE_TABLES: string[] = [
  // Tabel dasar existing — hanya dibuat bila benar-benar belum ada
  // (instalasi kosong); pada database live ini no-op.
  `CREATE TABLE IF NOT EXISTS users (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     email TEXT NOT NULL UNIQUE,
     name TEXT NOT NULL DEFAULT 'Admin',
     password_hash TEXT NOT NULL,
     password_changed_at TEXT,
     role TEXT NOT NULL DEFAULT 'admin',
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS leads (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     name TEXT NOT NULL,
     phone TEXT NOT NULL,
     email TEXT,
     program TEXT,
     message TEXT,
     source TEXT NOT NULL DEFAULT 'contact-form',
     status TEXT NOT NULL DEFAULT 'new',
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS payments (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     order_id TEXT NOT NULL UNIQUE,
     lead_id INTEGER,
     program_slug TEXT,
     customer_name TEXT NOT NULL DEFAULT '',
     customer_email TEXT,
     customer_phone TEXT,
     gross_amount INTEGER NOT NULL,
     kind TEXT NOT NULL DEFAULT 'dp',
     status TEXT NOT NULL DEFAULT 'pending',
     transaction_status TEXT,
     fraud_status TEXT,
     payment_type TEXT,
     snap_token TEXT,
     snap_redirect TEXT,
     raw_notification TEXT,
     paid_at TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS settings (
     key TEXT PRIMARY KEY,
     value TEXT NOT NULL,
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  // Tabel operasional baru.
  `CREATE TABLE IF NOT EXISTS ops_participants (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     lead_id INTEGER,
     brand TEXT NOT NULL DEFAULT 'english_booster',
     name TEXT NOT NULL,
     phone TEXT,
     email TEXT,
     program TEXT,
     catalog_id INTEGER,
     group_id INTEGER,
     group_name TEXT,
     mode TEXT,
     status TEXT NOT NULL DEFAULT 'active',
     start_date TEXT,
     end_date TEXT,
     pic TEXT,
     tutor TEXT,
     level TEXT,
     target TEXT,
     address TEXT,
     emergency_contact TEXT,
     notes TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS ops_invoices (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     invoice_no TEXT NOT NULL UNIQUE,
     public_code TEXT NOT NULL UNIQUE,
     brand TEXT NOT NULL DEFAULT 'english_booster',
     participant_id INTEGER,
     group_id INTEGER,
     customer_name TEXT NOT NULL DEFAULT '',
     customer_phone TEXT,
     customer_email TEXT,
     items TEXT NOT NULL DEFAULT '[]',
     subtotal INTEGER NOT NULL DEFAULT 0,
     discount INTEGER NOT NULL DEFAULT 0,
     total INTEGER NOT NULL DEFAULT 0,
     paid_amount INTEGER NOT NULL DEFAULT 0,
     remaining INTEGER NOT NULL DEFAULT 0,
     due_date TEXT,
     payment_plan TEXT NOT NULL DEFAULT 'lunas',
     dp_amount INTEGER NOT NULL DEFAULT 0,
     start_date TEXT,
     status TEXT NOT NULL DEFAULT 'menunggu',
     notes TEXT,
     created_by INTEGER,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS ops_manual_payments (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     invoice_id INTEGER,
     participant_id INTEGER,
     brand TEXT NOT NULL DEFAULT 'english_booster',
     payer_name TEXT,
     amount INTEGER NOT NULL DEFAULT 0,
     method TEXT NOT NULL DEFAULT 'transfer',
     bank TEXT,
     account_name TEXT,
     reference TEXT,
     paid_at TEXT,
     proof_data TEXT,
     proof_name TEXT,
     status TEXT NOT NULL DEFAULT 'pending',
     verified_by INTEGER,
     verified_at TEXT,
     notes TEXT,
     created_by INTEGER,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS ops_groups (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     brand TEXT NOT NULL DEFAULT 'english_booster',
     name TEXT NOT NULL,
     institution TEXT,
     program TEXT,
     catalog_id INTEGER,
     pic TEXT,
     contact_name TEXT,
     contact_phone TEXT,
     contact_email TEXT,
     participants_count INTEGER,
     start_date TEXT,
     end_date TEXT,
     mode TEXT,
     status TEXT NOT NULL DEFAULT 'planned',
     value INTEGER NOT NULL DEFAULT 0,
     notes TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS ops_schedule (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     brand TEXT NOT NULL DEFAULT 'english_booster',
     title TEXT NOT NULL,
     program TEXT,
     group_id INTEGER,
     group_name TEXT,
     participant_id INTEGER,
     tutor TEXT,
     room TEXT,
     mode TEXT,
     date TEXT,
     start_time TEXT,
     end_time TEXT,
     status TEXT NOT NULL DEFAULT 'scheduled',
     notes TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS ops_attendance (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     schedule_id INTEGER,
     participant_id INTEGER,
     participant_name TEXT,
     group_id INTEGER,
     group_name TEXT,
     brand TEXT,
     program TEXT,
     date TEXT,
     status TEXT NOT NULL DEFAULT 'present',
     notes TEXT,
     recorded_by INTEGER,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS ops_camp (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     participant_id INTEGER,
     participant_name TEXT,
     brand TEXT NOT NULL DEFAULT 'english_booster',
     program TEXT,
     room TEXT,
     bed TEXT,
     check_in TEXT,
     check_out TEXT,
     status TEXT NOT NULL DEFAULT 'checked_in',
     pic TEXT,
     notes TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS ops_certificates (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     participant_id INTEGER,
     participant_name TEXT,
     brand TEXT NOT NULL DEFAULT 'english_booster',
     program TEXT,
     certificate_no TEXT,
     status TEXT NOT NULL DEFAULT 'pending',
     issued_at TEXT,
     notes TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS ops_tasks (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     title TEXT NOT NULL,
     description TEXT,
     pic TEXT,
     assignee TEXT,
     brand TEXT,
     entity_type TEXT,
     entity_id INTEGER,
     due_date TEXT,
     priority TEXT NOT NULL DEFAULT 'normal',
     status TEXT NOT NULL DEFAULT 'todo',
     completed_at TEXT,
     created_by INTEGER,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS ops_catalog (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     brand TEXT NOT NULL DEFAULT 'english_booster',
     code TEXT,
     program TEXT,
     name TEXT NOT NULL,
     format TEXT,
     mode TEXT,
     sessions INTEGER,
     minutes INTEGER,
     participants TEXT,
     price INTEGER NOT NULL DEFAULT 0,
     price_from INTEGER NOT NULL DEFAULT 0,
     unit TEXT NOT NULL DEFAULT 'per peserta',
     minimum INTEGER,
     duration_label TEXT,
     description TEXT,
     active INTEGER NOT NULL DEFAULT 1,
     sort_order INTEGER NOT NULL DEFAULT 0,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS ops_audit (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     user_id INTEGER,
     user_email TEXT,
     action TEXT NOT NULL,
     entity TEXT NOT NULL,
     entity_id INTEGER,
     detail TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS ops_activities (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     lead_id INTEGER,
     participant_id INTEGER,
     group_id INTEGER,
     type TEXT NOT NULL DEFAULT 'catatan',
     title TEXT,
     body TEXT,
     pic TEXT,
     due_at TEXT,
     done INTEGER NOT NULL DEFAULT 0,
     created_by INTEGER,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE TABLE IF NOT EXISTS ops_invites (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     email TEXT NOT NULL,
     role TEXT NOT NULL DEFAULT 'viewer',
     token_hash TEXT NOT NULL UNIQUE,
     expires_at TEXT NOT NULL,
     used_at TEXT,
     revoked_at TEXT,
     created_by INTEGER,
     created_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  // Tracker target harian intake 11 Jan 2027: satu baris per tanggal,
  // diisi admin dari data nyata (lead/cek level/DP terverifikasi).
  // foundation_confirmed/speaking_confirmed adalah kumulatif peserta
  // terkonfirmasi (form lengkap + DP/pembayaran terverifikasi) s.d. tanggal itu.
  `CREATE TABLE IF NOT EXISTS ops_intake_daily (
     id INTEGER PRIMARY KEY AUTOINCREMENT,
     date TEXT NOT NULL UNIQUE,
     brand TEXT NOT NULL DEFAULT 'english_booster',
     foundation_leads INTEGER NOT NULL DEFAULT 0,
     speaking_leads INTEGER NOT NULL DEFAULT 0,
     cek_level_done INTEGER NOT NULL DEFAULT 0,
     foundation_confirmed INTEGER NOT NULL DEFAULT 0,
     speaking_confirmed INTEGER NOT NULL DEFAULT 0,
     dp_verified INTEGER NOT NULL DEFAULT 0,
     waitlist_count INTEGER NOT NULL DEFAULT 0,
     pic TEXT,
     notes TEXT,
     created_at TEXT NOT NULL DEFAULT (datetime('now')),
     updated_at TEXT NOT NULL DEFAULT (datetime('now'))
   )`,
  `CREATE INDEX IF NOT EXISTS idx_ops_intake_daily_date ON ops_intake_daily(date DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ops_participants_lead ON ops_participants(lead_id)`,
  `CREATE INDEX IF NOT EXISTS idx_ops_participants_status ON ops_participants(brand, status)`,
  `CREATE INDEX IF NOT EXISTS idx_ops_invoices_status ON ops_invoices(brand, status, due_date)`,
  `CREATE INDEX IF NOT EXISTS idx_ops_manual_invoice ON ops_manual_payments(invoice_id, status)`,
  `CREATE INDEX IF NOT EXISTS idx_ops_schedule_date ON ops_schedule(date, status)`,
  `CREATE INDEX IF NOT EXISTS idx_ops_attendance_participant ON ops_attendance(participant_id, date)`,
  `CREATE INDEX IF NOT EXISTS idx_ops_activities_lead ON ops_activities(lead_id, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ops_audit_created ON ops_audit(created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_ops_tasks_status ON ops_tasks(status, due_date)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_ops_catalog_code ON ops_catalog(code) WHERE code IS NOT NULL AND code <> ''`,
];

/** Kolom tambahan pada tabel existing — ditambah hanya bila belum ada. */
const ADD_COLUMNS: Record<string, Array<[string, string]>> = {
  users: [['active', 'INTEGER DEFAULT 1']],
  leads: [
    ['brand', `TEXT DEFAULT 'english_booster'`],
    ['pic', 'TEXT'],
    ['follow_up_at', 'TEXT'],
    ['mode', 'TEXT'],
    ['value', 'INTEGER DEFAULT 0'],
    ['closed_reason', 'TEXT'],
    ['updated_at', 'TEXT'],
    ['archived', 'INTEGER DEFAULT 0'],
  ],
  payments: [
    ['invoice_id', 'INTEGER'],
    ['participant_id', 'INTEGER'],
    ['total_amount', 'INTEGER'],
    ['remaining_amount', 'INTEGER'],
    ['due_date', 'TEXT'],
  ],
  ops_invoices: [
    ['payment_plan', `TEXT DEFAULT 'lunas'`],
    ['dp_amount', 'INTEGER DEFAULT 0'],
    ['start_date', 'TEXT'],
    ['registration_key', 'TEXT'],
  ],
  ops_participants: [['group_name', 'TEXT']],
  ops_schedule: [['group_name', 'TEXT']],
  ops_attendance: [
    ['group_name', 'TEXT'],
    ['brand', 'TEXT'],
    ['program', 'TEXT'],
  ],
  ops_camp: [['program', 'TEXT']],
};

const SETTINGS_SEED: Array<[string, string]> = [
  ['pic_admin', 'Qomar'],
  ['pic_tutor', 'Aga'],
  ['pic_camp', 'Titis'],
  ['jam_layanan', '08.00-20.00 WIB'],
  ['email_sail', 'sailacademypare@gmail.com'],
  ['wa_english_booster', '082231050500'],
  ['wa_sail', '082231050400'],
  ['bank_name', ''],
  ['bank_account', ''],
  ['bank_holder', ''],
  ['ewallet', ''],
  ['qris_note', ''],
  ['payment_instructions', ''],
  // Template kebijakan final (berlaku 25 Desember 2026) sebagai isian awal
  // pengaturan admin/invoice. Nilai yang sudah diisi admin tidak ditimpa.
  ['refund_policy', refundPolicyTemplate],
  ['reschedule_policy', reschedulePolicyTemplate],
  ['intake_policy', intakePolicyTemplate],
  ['intake_expansion', intakeExpansionTemplate],
  // Sisa kursi landing intake: hanya tampil bila admin mengaktifkan ('1')
  // setelah mengisi angka terkonfirmasi nyata. Default mati/kosong.
  ['intake_seats_public', '0'],
  ['intake_seats_foundation_confirmed', ''],
  ['intake_seats_speaking_confirmed', ''],
  ['intake_seats_updated_label', ''],
];

type CatalogSeed = {
  brand: string; code: string; program: string; name: string; format: string;
  mode: string; sessions: number | null; minutes: number | null;
  participants: string; price: number; price_from: number; unit: string;
  minimum: number | null; duration_label: string | null;
  description?: string | null; active?: number;
};

function catalogSeedRows(): CatalogSeed[] {
  const rows: CatalogSeed[] = [];
  for (const program of programs) {
    for (const v of program.variants) {
      const fullCamp = Boolean(v.camp && (v.mainPerDay ?? 0) >= 3);
      const waitlist = fullCamp && program.intakeFullCamp === false;
      rows.push({
        brand: 'english_booster',
        code: v.id,
        program: program.name,
        name: v.label,
        format: v.format,
        mode: v.mode,
        sessions: v.sessions,
        minutes: v.minutes,
        participants: v.participants,
        price: v.price,
        price_from: v.priceFrom ? 1 : 0,
        unit: v.unit,
        // Full camp intake 11 Jan 2027: minimum 8 peserta per kelas.
        minimum: v.minimum ?? (fullCamp && program.intakeFullCamp ? 8 : null),
        duration_label: v.durationLabel ?? null,
        description: v.priceOnRequest
          ? 'Harga di proposal: menyesuaikan durasi, jumlah siswa, dan fasilitas. Jangan tampilkan nominal tier tanpa durasi.'
          : waitlist
            ? 'Harga per peserta. Full camp daftar tunggu; intake 11 Jan 2027 pilih Main 1–2/hari, private, atau online.'
          : fullCamp && program.intakeFullCamp
            ? 'Harga per peserta. Full camp intake 11 Jan 2027, min. 8 peserta/kelas; daftar & cek level sampai 8 Jan 2027.'
            : null,
        active: waitlist ? 0 : 1,
      });
    }
  }
  const sailProgram = 'SAIL Academy Pare — Pelatihan Hospitality & Kapal Pesiar';
  const sail: CatalogSeed[] = [
    // Struktur bertahap terkunci 30 Des 2026: total 12 minggu Rp9.990.000,
    // DP Rp500.000 hanya Tahap 1 (bagian dari biaya Tahap 1). Tahap 2-3
    // tanpa DP, ditagih saat tahap dimulai setelah lulus gerbang + lanjut tertulis.
    { brand: 'sail', code: 'sail-tahap1-bahasa-layanan-tamu', program: sailProgram, name: 'Tahap 1 — Bahasa Layanan Tamu', format: 'Reguler', mode: 'Offline', sessions: null, minutes: null, participants: 'Maks. 12 peserta', price: 1990000, price_from: 0, unit: 'per peserta', minimum: null, duration_label: '4 minggu', description: 'DP Rp500.000 + sisa Rp1.490.000 sebelum Tahap 1. Camp, modul, sertifikat fisik termasuk sesuai ketentuan.' },
    { brand: 'sail', code: 'sail-tahap2-fnb-service', program: sailProgram, name: 'Tahap 2 — Praktik F&B Service', format: 'Reguler', mode: 'Offline', sessions: null, minutes: null, participants: 'Maks. 12 peserta', price: 4500000, price_from: 0, unit: 'per peserta', minimum: null, duration_label: '6 minggu', description: 'Tanpa DP; ditagih saat Tahap 2 dimulai, setelah lulus gerbang Tahap 1 dan menyatakan lanjut tertulis.' },
    { brand: 'sail', code: 'sail-tahap2-housekeeping', program: sailProgram, name: 'Tahap 2 — Praktik Housekeeping', format: 'Reguler', mode: 'Offline', sessions: null, minutes: null, participants: 'Maks. 12 peserta', price: 4500000, price_from: 0, unit: 'per peserta', minimum: null, duration_label: '6 minggu', description: 'Tanpa DP; ditagih saat Tahap 2 dimulai, setelah lulus gerbang Tahap 1 dan menyatakan lanjut tertulis.' },
    { brand: 'sail', code: 'sail-tahap3-interview-ojt', program: sailProgram, name: 'Tahap 3 — Interview & Pendampingan OJT', format: 'Reguler', mode: 'Offline', sessions: null, minutes: null, participants: 'Maks. 12 peserta', price: 3500000, price_from: 0, unit: 'per peserta', minimum: null, duration_label: '2 minggu', description: 'Tanpa DP; ditagih saat Tahap 3 dimulai. Total Tahap 1-3 Rp9.990.000.' },
    { brand: 'sail', code: 'sail-hotel-experience-day', program: sailProgram, name: 'Hotel Experience Day', format: 'Rombongan', mode: 'Offline', sessions: null, minutes: null, participants: 'Min. 30 siswa', price: 279000, price_from: 1, unit: 'per siswa', minimum: 30, duration_label: '1 hari' },
    { brand: 'sail', code: 'sail-one-day-edu-trip', program: sailProgram, name: 'One Day Edu-Trip', format: 'Rombongan', mode: 'Offline', sessions: null, minutes: null, participants: 'Min. 35 siswa', price: 349000, price_from: 1, unit: 'per siswa', minimum: 35, duration_label: '1 hari' },
    { brand: 'sail', code: 'sail-hospitality-edu-trip-2d1n', program: sailProgram, name: 'Hospitality Edu-Trip 2D1N', format: 'Rombongan', mode: 'Offline', sessions: null, minutes: null, participants: 'Min. 35 siswa', price: 749000, price_from: 1, unit: 'per siswa', minimum: 35, duration_label: '2 hari 1 malam' },
    { brand: 'sail', code: 'sail-hospitality-english-camp-5-hari', program: sailProgram, name: 'Hospitality English Camp 5 hari', format: 'Rombongan', mode: 'Offline', sessions: null, minutes: null, participants: 'Min. 25 siswa', price: 1250000, price_from: 1, unit: 'per siswa', minimum: 25, duration_label: '5 hari' },
    { brand: 'sail', code: 'sail-career-day-di-sekolah', program: sailProgram, name: 'Career Day di sekolah', format: 'Rombongan', mode: 'Di sekolah / Pare', sessions: null, minutes: null, participants: 'Min. 50 peserta', price: 3000000, price_from: 1, unit: 'per rombongan', minimum: 50, duration_label: null },
  ];
  return [...rows, ...sail];
}

async function seedCatalogIfEmpty(db: OpsDb) {
  // Aditif: menambah kode katalog yang belum ada (INSERT OR IGNORE) pada
  // instalasi kosong atau sekali saat seed intake 11 Jan 2027; sesudah itu
  // katalog sepenuhnya milik admin (item yang dihapus tidak dimunculkan lagi).
  const count = await db.prepare(`SELECT COUNT(*) AS n FROM ops_catalog`).first<{ n: number }>();
  if ((count?.n ?? 0) > 0) {
    const marker = await db
      .prepare(`SELECT value FROM settings WHERE key = 'intake_20270111_seed_version' LIMIT 1`)
      .first<{ value: string }>()
      .catch(() => null);
    if (marker?.value) return;
  }
  const rows = catalogSeedRows();
  const cols = ['brand', 'code', 'program', 'name', 'format', 'mode', 'sessions', 'minutes', 'participants', 'price', 'price_from', 'unit', 'minimum', 'duration_label', 'description', 'active', 'sort_order'];
  const chunkSize = 5; // D1 maks 100 variabel per statement
  for (let i = 0; i < rows.length; i += chunkSize) {
    const chunk = rows.slice(i, i + chunkSize);
    const placeholders = chunk.map(() => `(${cols.map(() => '?').join(',')})`).join(',');
    const binds: unknown[] = [];
    chunk.forEach((r, j) => {
      binds.push(r.brand, r.code, r.program, r.name, r.format, r.mode, r.sessions, r.minutes, r.participants, r.price, r.price_from, r.unit, r.minimum, r.duration_label, r.description ?? null, r.active ?? 1, i + j);
    });
    await db
      .prepare(`INSERT OR IGNORE INTO ops_catalog (${cols.join(',')}) VALUES ${placeholders}`)
      .bind(...binds)
      .run();
  }
}

/**
 * Seed keputusan intake 11 Januari 2027 — sekali saja (marker settings),
 * aditif dan tidak mengubah akun/data peserta/invoice:
 * - backup tabel settings/katalog/jadwal sebelum update,
 * - katalog full camp Foundation/Speaking diberi minimum 8 + catatan jadwal,
 *   full camp Skor/WHV dinonaktifkan sebagai daftar tunggu (opsi ekspansi
 *   internal di pengaturan; aktifkan lagi hanya setelah persetujuan Sifa),
 * - jadwal minggu pertama 11–15 Jan 2027 dan tugas gerbang 8 Jan,
 * - template refund/reschedule lama ditambahi paragraf gerbang bila belum ada
 *   (teks admin yang sudah diubah tidak ditimpa).
 */
const INTAKE_SEED_MARKER = 'intake_20270111_seed_version';

async function seedIntake20270111(db: OpsDb) {
  const marker = await db
    .prepare(`SELECT value FROM settings WHERE key = ? LIMIT 1`)
    .bind(INTAKE_SEED_MARKER)
    .first<{ value: string }>();
  if (marker?.value) return;

  for (const [backup, source] of [
    ['backup_20261225_intake_settings', 'settings'],
    ['backup_20261225_intake_catalog', 'ops_catalog'],
    ['backup_20261225_intake_schedule', 'ops_schedule'],
    ['backup_20261225_intake_tasks', 'ops_tasks'],
  ] as Array<[string, string]>) {
    try {
      await db.prepare(`CREATE TABLE IF NOT EXISTS ${backup} AS SELECT * FROM ${source}`).run();
    } catch {
      /* Tabel sumber belum ada — abaikan. */
    }
  }

  const waitlistNote =
    'Harga per peserta. Full camp daftar tunggu; intake 11 Jan 2027 pilih Main 1–2/hari, private, atau online.';
  const fullCampNote =
    'Harga per peserta. Full camp intake 11 Jan 2027, min. 8 peserta/kelas; daftar & cek level sampai 8 Jan 2027.';

  await db.batch([
    db
      .prepare(
        `UPDATE ops_catalog
            SET active = 0,
                name = CASE WHEN name LIKE '%Daftar tunggu%' THEN name
                            ELSE name || ' · Daftar tunggu intake berikutnya' END,
                description = ?,
                updated_at = datetime('now')
          WHERE brand = 'english_booster'
            AND (code LIKE 'skor-offline-main%-camp-%' OR code LIKE 'whv-offline-main%-camp-%')
            AND (code LIKE '%-main3-camp-%' OR code LIKE '%-main4-camp-%' OR code LIKE '%-main5-camp-%')`,
      )
      .bind(waitlistNote),
    db
      .prepare(
        `UPDATE ops_catalog
            SET minimum = 8, description = ?, updated_at = datetime('now')
          WHERE brand = 'english_booster'
            AND (code LIKE 'foundation-offline-main%-camp-%' OR code LIKE 'speaking-offline-main%-camp-%')
            AND (code LIKE '%-main3-camp-%' OR code LIKE '%-main4-camp-%' OR code LIKE '%-main5-camp-%')`,
      )
      .bind(fullCampNote),
    // Tambahi template lama dengan gerbang minimum, tanpa menimpa teks admin.
    db
      .prepare(
        `UPDATE settings SET value = value || ?, updated_at = datetime('now')
          WHERE key = 'refund_policy' AND value NOT LIKE '%Gerbang minimum intake%'`,
      )
      .bind(`\n\nGerbang minimum intake Senin, 11 Januari 2027: ${intakeGateSummary}`),
    db
      .prepare(
        `UPDATE settings SET value = value || ?, updated_at = datetime('now')
          WHERE key = 'reschedule_policy' AND value NOT LIKE '%minimum 8 peserta per kelas%'`,
      )
      .bind(`\n\n${intakePolicyTemplate}`),
  ]);

  // Jadwal minggu pertama: Senin–Kamis 11–14 Jan + exam Jumat 15 Jan 2027.
  const days = ['2027-01-11', '2027-01-12', '2027-01-13', '2027-01-14'];
  const daily: Array<[string, string, string, string, string, string]> = [
    // title, program, group_name, start, end, notes
    ['Intake 11 Jan 2027 — Kelas camp pagi gabungan', 'Foundation Speaking + Speaking for Work & Interview', 'Foundation + Speaking Kerja', '05:30', '06:15', 'Drill kosakata/speaking dibedakan per level di dalam sesi. PIC camp: Titis.'],
    ['Intake 11 Jan 2027 — Main class Foundation Speaking', 'Foundation Speaking', 'Foundation Speaking', '08:00', '12:00', '4 main class dengan jeda. Minimum 8 peserta per kelas (maks. 8). PIC tutor: Aga; tutor pengampu dikonfirmasi tertulis sebelum kelas mulai.'],
    ['Intake 11 Jan 2027 — Main class Speaking for Work & Interview', 'Speaking for Work & Interview', 'Speaking for Work & Interview', '13:00', '17:00', '4 main class dengan jeda. Minimum 8 peserta per kelas (maks. 8). PIC tutor: Aga; tutor pengampu dikonfirmasi tertulis sebelum kelas mulai.'],
    ['Intake 11 Jan 2027 — Kelas camp malam gabungan', 'Foundation Speaking + Speaking for Work & Interview', 'Foundation + Speaking Kerja', '19:00', '20:00', 'Conversation dan review. PIC camp: Titis.'],
  ];
  for (const date of days) {
    for (const [title, program, groupName, start, end, notes] of daily) {
      await db
        .prepare(
          `INSERT INTO ops_schedule (brand, title, program, group_name, mode, date, start_time, end_time, status, notes)
           SELECT 'english_booster', ?, ?, ?, 'Offline', ?, ?, ?, 'scheduled', ?
            WHERE NOT EXISTS (SELECT 1 FROM ops_schedule WHERE title = ? AND date = ?)`,
        )
        .bind(title, program, groupName, date, start, end, notes, title, date)
        .run();
    }
  }
  const examTitle = 'Intake 11 Jan 2027 — Exam mingguan bergantian per kelas';
  await db
    .prepare(
      `INSERT INTO ops_schedule (brand, title, program, group_name, mode, date, start_time, end_time, status, notes)
       SELECT 'english_booster', ?, 'Foundation Speaking + Speaking for Work & Interview', 'Foundation + Speaking Kerja', 'Offline', '2027-01-15', '08:00', '09:30', 'scheduled', ?
        WHERE NOT EXISTS (SELECT 1 FROM ops_schedule WHERE title = ? AND date = '2027-01-15')`,
    )
    .bind(
      examTitle,
      'Exam Jumat pagi bergantian per kelas (Foundation/Speaking Kerja); urutan dan ruang dikonfirmasi PIC tutor Aga. Berlaku tiap Jumat selama intake berjalan.',
      examTitle,
    )
    .run();

  const tasks: Array<[string, string, string]> = [
    [
      'Gerbang 8 Jan 2027: cek minimum 8 peserta kelas full camp Foundation & Speaking Kerja',
      'Qomar',
      `Pendaftaran/cek level ditutup Jumat, 8 Januari 2027. Hitung peserta terverifikasi per kelas full camp. ${intakeGateSummary} Sampaikan pilihan ke peserta dan catat persetujuannya tertulis sebelum mengubah program/jadwal/refund.`,
    ],
    [
      'Evaluasi opsi ekspansi internal full camp Skor Karier/WHV-Ready',
      'Qomar',
      'Internal saja, jangan diumumkan sebelum disetujui Sifa. Tutor, kamar, dan ruang kelas di sekitar Pare aman/mudah dicari lagi; kapasitas bukan kendala utama. Cek: permintaan daftar tunggu, tutor pengampu terkonfirmasi tertulis (koordinasi PIC tutor Aga), ruang/kamar, bentrok jadwal Foundation/Speaking, dan harga/fasilitas untuk peserta. Detail di Pengaturan > Intake 11 Januari 2027.',
    ],
  ];
  for (const [title, assignee, description] of tasks) {
    await db
      .prepare(
        `INSERT INTO ops_tasks (title, description, assignee, brand, due_date, priority, status)
         SELECT ?, ?, ?, 'english_booster', '2027-01-08', 'high', 'todo'
          WHERE NOT EXISTS (SELECT 1 FROM ops_tasks WHERE title = ?)`,
      )
      .bind(title, description, assignee, title)
      .run();
  }

  await db
    .prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES (?, '1')`)
    .bind(INTAKE_SEED_MARKER)
    .run();
}

async function cleanupCatalogDescriptions(db: OpsDb) {
  const key = 'catalog_description_cleanup_20261225';
  const marker = await db.prepare(`SELECT value FROM settings WHERE key = ? LIMIT 1`).bind(key).first<{ value: string }>();
  if (marker?.value) return;
  // D1 menolak pola LIKE panjang ("LIKE or GLOB pattern too complex"),
  // jadi cocokkan awalan persis dengan substr, bukan LIKE.
  await db.batch([
    db.prepare(`UPDATE ops_catalog SET description = 'Harga per peserta. Full camp intake 11 Jan 2027, min. 8 peserta/kelas; daftar & cek level sampai 8 Jan 2027.', updated_at = datetime('now') WHERE substr(description, 1, 61) = 'Full camp intake 11 Januari 2027, minimum 8 peserta per kelas'`),
    db.prepare(`UPDATE ops_catalog SET description = 'Harga per peserta. Full camp daftar tunggu; intake 11 Jan 2027 pilih Main 1–2/hari, private, atau online.', updated_at = datetime('now') WHERE substr(description, 1, 47) = 'Daftar tunggu full camp untuk intake berikutnya'`),
    db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES (?, '1')`).bind(key),
  ]);
}

/**
 * Migrasi aditif idempoten. Aman dipanggil tiap request:
 * 1) backup sekali (IF NOT EXISTS) sebelum perubahan apa pun,
 * 2) buat tabel yang belum ada,
 * 3) tambah kolom yang belum ada (PRAGMA table_info),
 * 4) promosikan admin existing paling awal jadi owner bila belum ada owner,
 * 5) seed settings (INSERT OR IGNORE) dan katalog (hanya bila kosong).
 */
async function fixRombonganCatalogPrices(db: OpsDb) {
  // Harga tier English Camp (Standard/VIP/VVIP) berasal dari proposal MTsN
  // 2 minggu; tanpa durasi nominal itu menyesatkan. Katalog admin sekarang
  // menandainya harga-di-proposal (price 0), bukan nominal tetap.
  const rooms: Record<string, string> = {
    'rombongan-english-camp-standard': '3–5 siswa/kamar',
    'rombongan-english-camp-vip': 'Maks. 6 siswa/kamar',
    'rombongan-english-camp-vvip': 'Maks. 2 siswa/kamar eksklusif',
  };
  for (const [code, participants] of Object.entries(rooms)) {
    await db.prepare(
      `UPDATE ops_catalog SET price = 0, price_from = 0, participants = ?,
         duration_label = NULL,
         description = 'Harga di proposal: menyesuaikan durasi, jumlah siswa, dan fasilitas. Jangan tampilkan nominal tier tanpa durasi.',
         updated_at = datetime('now') WHERE code = ?`,
    ).bind(participants, code).run();
  }
}

let ensuredAt = 0;
let ensuring: Promise<void> | null = null;

export async function ensureOps(db: OpsDb): Promise<void> {
  // Cache per isolate: migrasi idempoten tetap jalan di request pertama dan
  // berkala, tanpa membebani setiap request admin.
  if (Date.now() - ensuredAt < 10 * 60 * 1000) return;
  if (!ensuring) {
    ensuring = ensureOpsInner(db)
      .then(() => {
        ensuredAt = Date.now();
      })
      .finally(() => {
        ensuring = null;
      });
  }
  return ensuring;
}

const OPS_SCHEMA_VERSION = '20261225-4-rombongan-proposal';

async function ensureOpsInner(db: OpsDb): Promise<void> {
  // Fast-path: Pages Functions sering memakai isolate baru, jadi cache
  // in-memory saja tidak cukup. Bila marker versi skema sudah ada, lewati
  // seluruh DDL/backup/PRAGMA/seed yang mahal di setiap request admin.
  try {
    const marker = await db
      .prepare(`SELECT value FROM settings WHERE key = 'ops_schema_version' LIMIT 1`)
      .first<{ value: string }>();
    if (marker?.value === OPS_SCHEMA_VERSION) return;
  } catch {
    /* Tabel settings belum ada (instalasi kosong) — lanjut migrasi penuh. */
  }

  for (const [backup, source] of BACKUPS) {
    try {
      await db.prepare(`CREATE TABLE IF NOT EXISTS ${backup} AS SELECT * FROM ${source}`).run();
    } catch {
      /* Tabel sumber belum ada (instalasi kosong) — abaikan. */
    }
  }

  await db.batch(CREATE_TABLES.map((sql) => db.prepare(sql)));

  for (const [table, columns] of Object.entries(ADD_COLUMNS)) {
    const { results } = await db
      .prepare(`PRAGMA table_info(${table})`)
      .all<{ name: string }>();
    const existing = new Set((results ?? []).map((r) => r.name));
    for (const [column, definition] of columns) {
      if (existing.has(column)) continue;
      try {
        await db.prepare(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`).run();
      } catch {
        /* Balapan request bersamaan: kolom sudah ditambah request lain. */
      }
    }
  }

  await db
    .prepare(
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_ops_invoices_registration_key
         ON ops_invoices(registration_key)
         WHERE registration_key IS NOT NULL AND registration_key <> ''`,
    )
    .run()
    .catch(() => {});

  await db.batch([
    // Admin existing paling awal menjadi owner — hanya bila belum ada owner.
    // Tidak membuat akun baru dan tidak mengubah akun lain.
    db.prepare(
      `UPDATE users SET role = 'owner'
        WHERE id = (SELECT id FROM users WHERE role = 'admin' ORDER BY created_at ASC, id ASC LIMIT 1)
          AND NOT EXISTS (SELECT 1 FROM users WHERE role = 'owner')`,
    ),
    db.prepare(`UPDATE users SET active = 1 WHERE active IS NULL`),
    db.prepare(`UPDATE leads SET brand = 'english_booster' WHERE brand IS NULL OR brand = ''`),
    db.prepare(`UPDATE leads SET archived = 0 WHERE archived IS NULL`),
    db.prepare(`UPDATE leads SET value = 0 WHERE value IS NULL`),
    ...SETTINGS_SEED.map(([key, value]) =>
      db.prepare(`INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)`).bind(key, value),
    ),
    // Template kebijakan final mengisi pengaturan yang masih kosong saja;
    // teks yang sudah diubah admin tidak pernah ditimpa.
    db
      .prepare(
        `UPDATE settings SET value = ?, updated_at = datetime('now')
          WHERE key = 'refund_policy' AND (value IS NULL OR trim(value) = '')`,
      )
      .bind(refundPolicyTemplate),
    db
      .prepare(
        `UPDATE settings SET value = ?, updated_at = datetime('now')
          WHERE key = 'reschedule_policy' AND (value IS NULL OR trim(value) = '')`,
      )
      .bind(reschedulePolicyTemplate),
  ]);

  await seedCatalogIfEmpty(db);
  await seedIntake20270111(db);
  await fixRombonganCatalogPrices(db);
  try {
    await cleanupCatalogDescriptions(db);
  } catch (err) {
    // Cleanup deskripsi bersifat kosmetik; kegagalannya tidak boleh
    // menjatuhkan seluruh API operasional (termasuk menu Dokumen).
    console.error('catalog description cleanup failed', err);
  }

  await db
    .prepare(
      `INSERT INTO settings (key, value) VALUES ('ops_schema_version', ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
    )
    .bind(OPS_SCHEMA_VERSION)
    .run();
}

/* ------------------------------------------------------------------ */
/* Auth & role                                                         */
/* ------------------------------------------------------------------ */

export function normalizeRole(role: string | null | undefined): Role {
  return (ROLES as string[]).includes(role ?? '') ? (role as Role) : 'viewer';
}

/**
 * Ambil user terautentikasi dari session (middleware) lalu verifikasi ulang
 * ke database agar perubahan role/active langsung berlaku. Menjalankan
 * ensureOps terlebih dahulu (setelah memastikan ada session).
 */
export async function requireUser(locals: App.Locals): Promise<{ db: OpsDb; user: OpsUser }> {
  if (!locals.user) throw new OpsError(401, 'Silakan login terlebih dahulu.');
  const db = getDb(locals) as unknown as OpsDb;
  await ensureOps(db);
  const row = await db
    .prepare(`SELECT id, email, name, role, COALESCE(active, 1) AS active FROM users WHERE id = ? LIMIT 1`)
    .bind(locals.user.id)
    .first<{ id: number; email: string; name: string; role: string; active: number }>();
  if (!row) throw new OpsError(401, 'Silakan login terlebih dahulu.');
  if (row.active === 0) throw new OpsError(403, 'Akun Anda dinonaktifkan. Hubungi owner.');
  return { db, user: { ...row, role: normalizeRole(row.role) } };
}

export function getOpsDb(locals: App.Locals): OpsDb {
  return getDb(locals) as unknown as OpsDb;
}

export type OpsAction = 'read' | 'write' | 'delete';

/**
 * Matriks role:
 * - owner: semua.
 * - admin: semua kecuali users/invites/audit.
 * - finance: invoices/manual_payments/payments (tulis) + baca participants/groups/catalog.
 * - tutor: baca schedule/participants/certificates/attendance + tulis attendance.
 * - viewer: baca semua kecuali manual_payments/audit/users/invites.
 */
export function can(role: Role, entity: string, action: OpsAction): boolean {
  if (entity === 'audit' && action !== 'read') return false;
  if (entity === 'payments' && action === 'delete') return false;
  // Dokumen: upload/ganti/hapus hanya owner/admin; finance/tutor hanya baca;
  // viewer tidak punya akses (berisi SOP, riset, term sheet internal).
  if (entity === 'documents') {
    if (role === 'owner' || role === 'admin') return true;
    return action === 'read' && (role === 'finance' || role === 'tutor');
  }
  switch (role) {
    case 'owner':
      return true;
    case 'admin':
      return !['users', 'invites', 'audit'].includes(entity);
    case 'finance':
      if (['invoices', 'manual_payments', 'payments'].includes(entity)) return true;
      return action === 'read' && ['participants', 'groups', 'catalog', 'intake_daily'].includes(entity);
    case 'tutor':
      if (entity === 'attendance') return true;
      return action === 'read' && ['schedule', 'participants', 'certificates'].includes(entity);
    case 'viewer':
      return action === 'read' && !['manual_payments', 'audit', 'users', 'invites'].includes(entity);
    default:
      return false;
  }
}

export function assertCan(role: Role, entity: string, action: OpsAction) {
  if (!can(role, entity, action)) {
    throw new OpsError(403, 'Role Anda tidak punya akses untuk tindakan ini.');
  }
}

/* ------------------------------------------------------------------ */
/* Audit                                                               */
/* ------------------------------------------------------------------ */

const SENSITIVE_KEYS = new Set(['proof_data', 'password', 'password_hash', 'token', 'token_hash']);

export async function audit(
  db: OpsDb,
  user: OpsUser | null,
  action: string,
  entity: string,
  entityId: number | null,
  detail?: Record<string, unknown>,
) {
  try {
    let detailJson: string | null = null;
    if (detail) {
      const safe: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(detail)) {
        if (SENSITIVE_KEYS.has(k)) continue;
        safe[k] = typeof v === 'string' && v.length > 500 ? `${v.slice(0, 500)}…` : v;
      }
      detailJson = JSON.stringify(safe).slice(0, 4000);
    }
    await db
      .prepare(
        `INSERT INTO ops_audit (user_id, user_email, action, entity, entity_id, detail) VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(user?.id ?? null, user?.email ?? null, action, entity, entityId, detailJson)
      .run();
  } catch (err) {
    console.error('audit log failed', err);
  }
}

/* ------------------------------------------------------------------ */
/* Definisi entitas CRUD generik                                       */
/* ------------------------------------------------------------------ */

type FieldType = 'text' | 'longtext' | 'int' | 'money' | 'bool' | 'json' | 'proof';

type EntityDef = {
  table: string;
  fields: Record<string, FieldType>;
  /** Field yang boleh ditulis; default semua field. */
  writable?: string[];
  required?: string[];
  search: string[];
  defaults?: Record<string, unknown>;
  /** Field yang disembunyikan dari list/export (tetap tampil di detail). */
  listExclude?: string[];
  readOnly?: boolean;
  noCreate?: boolean;
  hasUpdatedAt?: boolean;
};

const t = 'text' as const;
const lt = 'longtext' as const;
const i = 'int' as const;
const m = 'money' as const;
const b = 'bool' as const;

export const ENTITIES: Record<string, EntityDef> = {
  leads: {
    table: 'leads',
    fields: {
      name: t, phone: t, email: t, program: t, message: lt, source: t, status: t,
      brand: t, pic: t, follow_up_at: t, mode: t, value: m, closed_reason: lt, archived: b,
    },
    required: ['name', 'phone'],
    search: ['name', 'phone', 'email', 'program', 'message', 'pic'],
    defaults: { brand: 'english_booster', status: 'new', source: 'manual', value: 0, archived: 0 },
    hasUpdatedAt: true,
  },
  participants: {
    table: 'ops_participants',
    fields: {
      lead_id: i, brand: t, name: t, phone: t, email: t, program: t, catalog_id: i,
      group_id: i, group_name: t, mode: t, status: t, start_date: t, end_date: t, pic: t, tutor: t,
      level: t, target: t, address: lt, emergency_contact: t, notes: lt,
    },
    required: ['name'],
    search: ['name', 'phone', 'email', 'program', 'pic', 'tutor'],
    defaults: { brand: 'english_booster', status: 'active' },
    hasUpdatedAt: true,
  },
  invoices: {
    table: 'ops_invoices',
    fields: {
      invoice_no: t, public_code: t, brand: t, participant_id: i, group_id: i,
      customer_name: t, customer_phone: t, customer_email: t, items: 'json',
      subtotal: m, discount: m, total: m, paid_amount: m, remaining: m,
      due_date: t, payment_plan: t, dp_amount: m, start_date: t,
      status: t, notes: lt, created_by: i,
    },
    writable: [
      'invoice_no', 'brand', 'participant_id', 'group_id', 'customer_name',
      'customer_phone', 'customer_email', 'items', 'subtotal', 'discount', 'total',
      'due_date', 'payment_plan', 'dp_amount', 'start_date', 'status', 'notes',
    ],
    search: ['invoice_no', 'customer_name', 'customer_phone', 'customer_email', 'status', 'payment_plan'],
    defaults: { brand: 'english_booster', status: 'menunggu', discount: 0, payment_plan: 'lunas', dp_amount: 0 },
    hasUpdatedAt: true,
  },
  manual_payments: {
    table: 'ops_manual_payments',
    fields: {
      invoice_id: i, participant_id: i, brand: t, payer_name: t, amount: m, method: t,
      bank: t, account_name: t, reference: t, paid_at: t, proof_data: 'proof',
      proof_name: t, status: t, verified_by: i, verified_at: t, notes: lt, created_by: i,
    },
    writable: [
      'invoice_id', 'participant_id', 'brand', 'payer_name', 'amount', 'method', 'bank',
      'account_name', 'reference', 'paid_at', 'proof_data', 'proof_name', 'status', 'notes',
    ],
    required: ['amount'],
    search: ['payer_name', 'bank', 'reference', 'method', 'status'],
    defaults: { brand: 'english_booster', status: 'pending', method: 'transfer' },
    listExclude: ['proof_data'],
    hasUpdatedAt: true,
  },
  payments: {
    table: 'payments',
    fields: {
      order_id: t, lead_id: i, program_slug: t, customer_name: t, customer_email: t,
      customer_phone: t, gross_amount: m, total_amount: m, remaining_amount: m, due_date: t,
      kind: t, status: t, transaction_status: t,
      fraud_status: t, payment_type: t, paid_at: t, invoice_id: i, participant_id: i,
    },
    // Pembayaran Midtrans hanya boleh dihubungkan ke invoice/peserta dari panel.
    writable: ['invoice_id', 'participant_id'],
    search: ['order_id', 'customer_name', 'customer_email', 'customer_phone', 'program_slug', 'status'],
    noCreate: true,
    hasUpdatedAt: true,
  },
  groups: {
    table: 'ops_groups',
    fields: {
      brand: t, name: t, institution: t, program: t, catalog_id: i, pic: t,
      contact_name: t, contact_phone: t, contact_email: t, participants_count: i,
      start_date: t, end_date: t, mode: t, status: t, value: m, notes: lt,
    },
    required: ['name'],
    search: ['name', 'institution', 'program', 'pic', 'contact_name', 'contact_phone'],
    defaults: { brand: 'english_booster', status: 'planned', value: 0 },
    hasUpdatedAt: true,
  },
  schedule: {
    table: 'ops_schedule',
    fields: {
      brand: t, title: t, program: t, group_id: i, group_name: t, participant_id: i, tutor: t,
      room: t, mode: t, date: t, start_time: t, end_time: t, status: t, notes: lt,
    },
    required: ['title'],
    search: ['title', 'program', 'tutor', 'room'],
    defaults: { brand: 'english_booster', status: 'scheduled' },
    hasUpdatedAt: true,
  },
  attendance: {
    table: 'ops_attendance',
    fields: {
      schedule_id: i, participant_id: i, participant_name: t, group_id: i, group_name: t,
      brand: t, program: t, date: t, status: t, notes: lt, recorded_by: i,
    },
    writable: ['schedule_id', 'participant_id', 'participant_name', 'group_id', 'group_name', 'brand', 'program', 'date', 'status', 'notes'],
    search: ['participant_name', 'status', 'date'],
    defaults: { status: 'present' },
    hasUpdatedAt: true,
  },
  camp: {
    table: 'ops_camp',
    fields: {
      participant_id: i, participant_name: t, brand: t, program: t, room: t, bed: t,
      check_in: t, check_out: t, status: t, pic: t, notes: lt,
    },
    search: ['participant_name', 'room', 'pic', 'status'],
    defaults: { brand: 'english_booster', status: 'checked_in' },
    hasUpdatedAt: true,
  },
  certificates: {
    table: 'ops_certificates',
    fields: {
      participant_id: i, participant_name: t, brand: t, program: t, certificate_no: t,
      status: t, issued_at: t, notes: lt,
    },
    search: ['participant_name', 'program', 'certificate_no', 'status'],
    defaults: { brand: 'english_booster', status: 'pending' },
    hasUpdatedAt: true,
  },
  tasks: {
    table: 'ops_tasks',
    fields: {
      title: t, description: lt, pic: t, assignee: t, brand: t, entity_type: t,
      entity_id: i, due_date: t, priority: t, status: t, completed_at: t, created_by: i,
    },
    writable: ['title', 'description', 'pic', 'assignee', 'brand', 'entity_type', 'entity_id', 'due_date', 'priority', 'status', 'completed_at'],
    required: ['title'],
    search: ['title', 'description', 'pic', 'assignee', 'status'],
    defaults: { status: 'todo', priority: 'normal' },
    hasUpdatedAt: true,
  },
  catalog: {
    table: 'ops_catalog',
    fields: {
      brand: t, code: t, program: t, name: t, format: t, mode: t, sessions: i,
      minutes: i, participants: t, price: m, price_from: b, unit: t, minimum: i,
      duration_label: t, description: lt, active: b, sort_order: i,
    },
    required: ['name'],
    search: ['name', 'program', 'code', 'format', 'mode'],
    defaults: { brand: 'english_booster', price: 0, price_from: 0, unit: 'per peserta', active: 1, sort_order: 0 },
    hasUpdatedAt: true,
  },
  activities: {
    table: 'ops_activities',
    fields: {
      lead_id: i, participant_id: i, group_id: i, type: t, title: t, body: lt,
      pic: t, due_at: t, done: b, created_by: i,
    },
    writable: ['lead_id', 'participant_id', 'group_id', 'type', 'title', 'body', 'pic', 'due_at', 'done'],
    search: ['type', 'title', 'body', 'pic'],
    defaults: { type: 'catatan', done: 0 },
    hasUpdatedAt: true,
  },
  intake_daily: {
    table: 'ops_intake_daily',
    fields: {
      date: t, brand: t, foundation_leads: i, speaking_leads: i,
      cek_level_done: i, foundation_confirmed: i, speaking_confirmed: i,
      dp_verified: i, waitlist_count: i, pic: t, notes: lt,
    },
    required: ['date'],
    search: ['date', 'pic', 'notes'],
    defaults: {
      brand: 'english_booster', foundation_leads: 0, speaking_leads: 0,
      cek_level_done: 0, foundation_confirmed: 0, speaking_confirmed: 0,
      dp_verified: 0, waitlist_count: 0,
    },
    hasUpdatedAt: true,
  },
  audit: {
    table: 'ops_audit',
    fields: {
      user_id: i, user_email: t, action: t, entity: t, entity_id: i, detail: lt,
    },
    writable: [],
    search: ['user_email', 'action', 'entity', 'detail'],
    readOnly: true,
  },
};

export function entityDef(entity: string): EntityDef {
  const def = ENTITIES[entity];
  if (!def) throw new OpsError(404, `Entitas "${entity}" tidak dikenal.`);
  return def;
}

function selectColumns(def: EntityDef, forList: boolean): string {
  const excluded = new Set(forList ? def.listExclude ?? [] : []);
  const cols = ['id', ...Object.keys(def.fields).filter((f) => !excluded.has(f)), 'created_at'];
  if (def.hasUpdatedAt) cols.push('updated_at');
  let sql = cols.join(', ');
  if (forList && excluded.has('proof_data')) {
    sql += `, CASE WHEN proof_data IS NOT NULL AND proof_data <> '' THEN 1 ELSE 0 END AS has_proof`;
  }
  return sql;
}

function hydrateRow(entity: string, def: EntityDef, row: Record<string, unknown>): Record<string, unknown> {
  const out = { ...row };
  // Alias output agar frontend lama/baru sama-sama terbaca.
  if (entity === 'leads') {
    out.follow_up_date = out.follow_up_at ?? null;
    out.assigned_to = out.pic ?? null;
    out.notes = out.message ?? null;
  } else if (entity === 'invoices') {
    out.invoice_number = out.invoice_no ?? null;
    out.participant_name = out.customer_name ?? null;
    out.total_amount = out.total ?? null;
    // Status DP/sisa untuk panel admin & invoice publik.
    const plan = String(out.payment_plan ?? 'lunas').toLowerCase();
    const dp = Number(out.dp_amount ?? 0) || 0;
    const paid = Number(out.paid_amount ?? 0) || 0;
    const remaining = Number(out.remaining ?? 0) || 0;
    const due = typeof out.due_date === 'string' ? out.due_date.slice(0, 10) : '';
    const overdue = Boolean(remaining > 0 && due && due < todayWib());
    out.payment_state =
      remaining <= 0 && Number(out.total ?? 0) > 0
        ? 'lunas'
        : plan === 'dp' && dp > 0 && paid >= dp
          ? overdue
            ? 'dp_terverifikasi_sisa_jatuh_tempo'
            : 'dp_terverifikasi_menunggu_sisa'
          : plan === 'dp' && dp > 0
            ? overdue
              ? 'dp_belum_terverifikasi_jatuh_tempo'
              : 'menunggu_dp'
            : overdue
              ? 'jatuh_tempo'
              : 'menunggu_pembayaran';
    out.payment_state_label = {
      lunas: 'Lunas',
      dp_terverifikasi_sisa_jatuh_tempo: 'DP terverifikasi — sisa lewat jatuh tempo',
      dp_terverifikasi_menunggu_sisa: 'DP terverifikasi — menunggu sisa',
      dp_belum_terverifikasi_jatuh_tempo: 'DP belum terverifikasi — lewat jatuh tempo',
      menunggu_dp: 'Menunggu DP',
      jatuh_tempo: 'Lewat jatuh tempo',
      menunggu_pembayaran: 'Menunggu pembayaran',
    }[String(out.payment_state)];
  } else if (entity === 'groups') {
    out.participant_count = out.participants_count ?? null;
    out.pic_name = out.contact_name ?? null;
    out.pic_phone = out.contact_phone ?? null;
  } else if (entity === 'certificates') {
    out.certificate_number = out.certificate_no ?? null;
    out.issued_date = out.issued_at ?? null;
  } else if (entity === 'catalog') {
    out.category = out.format ?? null;
    out.duration = out.duration_label ?? null;
    out.status = Number(out.active ?? 1) ? 'active' : 'inactive';
  } else if (entity === 'activities') {
    out.note = out.body ?? null;
  }
  for (const [field, type] of Object.entries(def.fields)) {
    if (type === 'json' && typeof out[field] === 'string') {
      try {
        out[field] = JSON.parse(out[field] as string);
      } catch {
        out[field] = [];
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------ */
/* Sanitasi input                                                      */
/* ------------------------------------------------------------------ */

function coerce(field: string, type: FieldType, value: unknown): unknown {
  if (value === undefined) return undefined;
  if (value === null) return null;
  switch (type) {
    case 'text':
    case 'longtext': {
      const s = String(value).trim();
      return s.slice(0, type === 'longtext' ? 10000 : 1000);
    }
    case 'proof': {
      const s = String(value);
      if (s === '') return null;
      if (s.length > 3_000_000) throw new OpsError(422, 'Berkas bukti terlalu besar (maks. ±2 MB).');
      if (!/^data:(image\/[a-z0-9.+-]+|application\/pdf);base64,/i.test(s)) {
        throw new OpsError(422, 'Bukti pembayaran harus berupa gambar atau PDF.');
      }
      return s;
    }
    case 'int':
    case 'money': {
      if (value === '') return null;
      const n = Number(value);
      if (!Number.isFinite(n)) throw new OpsError(422, `Field "${field}" harus berupa angka.`);
      const v = Math.trunc(n);
      if (type === 'money' && v < 0) throw new OpsError(422, `Field "${field}" tidak boleh negatif.`);
      return v;
    }
    case 'bool': {
      if (value === '' ) return null;
      if (typeof value === 'boolean') return value ? 1 : 0;
      if (typeof value === 'number') return value ? 1 : 0;
      const s = String(value).toLowerCase();
      if (['1', 'true', 'ya', 'yes'].includes(s)) return 1;
      if (['0', 'false', 'tidak', 'no'].includes(s)) return 0;
      throw new OpsError(422, `Field "${field}" harus ya/tidak.`);
    }
    case 'json': {
      if (typeof value === 'string') {
        try {
          return JSON.stringify(JSON.parse(value));
        } catch {
          throw new OpsError(422, `Field "${field}" harus JSON valid.`);
        }
      }
      return JSON.stringify(value);
    }
    default:
      return value;
  }
}

const INPUT_ALIASES: Record<string, Record<string, string>> = {
  leads: { follow_up_date: 'follow_up_at', followup_date: 'follow_up_at', next_follow_up: 'follow_up_at', assigned_to: 'pic', notes: 'message', note: 'message', whatsapp: 'phone' },
  participants: { group: 'group_name', whatsapp: 'phone' },
  invoices: { participant_name: 'customer_name', name: 'customer_name', invoice_number: 'invoice_no', number: 'invoice_no', total_amount: 'total', amount: 'total', due_at: 'due_date' },
  manual_payments: { payment_date: 'paid_at', name: 'payer_name' },
  groups: { participant_count: 'participants_count', quota: 'participants_count', pic_name: 'contact_name', pic_phone: 'contact_phone', school: 'institution' },
  schedule: { group: 'group_name', location: 'room', schedule_date: 'date' },
  attendance: { attendance_date: 'date', group: 'group_name' },
  camp: { room_name: 'room', bed_number: 'bed', checkin_date: 'check_in', checkout_date: 'check_out' },
  certificates: { certificate_number: 'certificate_no', number: 'certificate_no', code: 'certificate_no', issued_date: 'issued_at' },
  tasks: { assigned_to: 'assignee', deadline: 'due_date', notes: 'description' },
  catalog: { category: 'format', duration: 'duration_label' },
  activities: { note: 'body', content: 'body', description: 'body' },
};

/** Samakan kosakata status frontend (Inggris) dan kontrak (Indonesia). */
export const STATUS_ALIASES: Record<string, Record<string, string>> = {
  leads: { converted: 'terdaftar', baru: 'new' },
  participants: { aktif: 'active', selesai: 'completed', berhenti: 'dropped', cuti: 'paused', menunggu: 'waiting' },
  invoices: { unpaid: 'menunggu', partial: 'sebagian', paid: 'lunas', overdue: 'jatuh_tempo', cancelled: 'batal', canceled: 'batal', refunded: 'refund' },
  manual_payments: { menunggu: 'pending' },
  groups: { baru: 'planned', terjadwal: 'planned', berlangsung: 'active', selesai: 'completed', batal: 'cancelled' },
  schedule: { terjadwal: 'scheduled', berlangsung: 'ongoing', selesai: 'done', batal: 'cancelled' },
  attendance: { hadir: 'present', terlambat: 'late', izin: 'excused', sakit: 'sick', alpa: 'absent' },
  camp: { aktif: 'checked_in', selesai: 'checked_out', batal: 'cancelled', terdaftar: 'booked' },
  certificates: { menunggu: 'pending', terbit: 'issued', dicabut: 'revoked' },
  tasks: { terbuka: 'todo', proses: 'in_progress', selesai: 'done', batal: 'cancelled' },
};

export function normalizeStatus(entity: string, value: unknown): unknown {
  if (typeof value !== 'string') return value;
  return STATUS_ALIASES[entity]?.[value] ?? value;
}

function sanitize(entity: string, def: EntityDef, body: Record<string, unknown>): Record<string, unknown> {
  const writable = def.writable ?? Object.keys(def.fields);
  const out: Record<string, unknown> = {};
  const aliases = INPUT_ALIASES[entity] ?? {};
  for (const field of writable) {
    let raw: unknown;
    if (field in body) raw = body[field];
    else {
      const aliasKey = Object.keys(aliases).find((k) => aliases[k] === field && k in body);
      if (!aliasKey) continue;
      raw = body[aliasKey];
    }
    if (field === 'status') raw = normalizeStatus(entity, raw);
    const v = coerce(field, def.fields[field], raw);
    if (v !== undefined) out[field] = v;
  }
  if (entity === 'catalog' && typeof body.status === 'string' && out.active === undefined) {
    out.active = body.status === 'inactive' ? 0 : 1;
  }
  return out;
}

function assertRequired(def: EntityDef, data: Record<string, unknown>) {
  for (const field of def.required ?? []) {
    const v = data[field];
    if (v === undefined || v === null || v === '' || (field === 'amount' && Number(v) <= 0)) {
      throw new OpsError(422, `Field "${field}" wajib diisi${field === 'amount' ? ' dan lebih dari 0' : ''}.`);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Invoice                                                             */
/* ------------------------------------------------------------------ */

export const INVOICE_STATUSES = ['draft', 'menunggu', 'sebagian', 'lunas', 'jatuh_tempo', 'batal', 'refund'];

type InvoiceItem = { name: string; qty: number; price: number; amount: number };

export function normalizeItems(raw: unknown): InvoiceItem[] {
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  return parsed
    .filter((it) => it && typeof it === 'object')
    .map((it) => {
      const o = it as Record<string, unknown>;
      const qty = Math.max(1, Math.trunc(Number(o.qty ?? o.quantity ?? 1)) || 1);
      const price = Math.max(0, Math.trunc(Number(o.price ?? o.unit_price ?? o.amount ?? 0)) || 0);
      return {
        name: String(o.name ?? o.label ?? o.description ?? 'Item').slice(0, 300),
        qty,
        price,
        amount: qty * price,
      };
    });
}

/** Hitung subtotal/total invoice dari items + discount (atau nilai manual). */
function invoiceTotals(data: Record<string, unknown>, existing?: Record<string, unknown>) {
  const items = normalizeItems(data.items ?? existing?.items ?? []);
  const discount = Math.max(0, Number(data.discount ?? existing?.discount ?? 0) || 0);
  let subtotal: number;
  if (items.length > 0) {
    subtotal = items.reduce((sum, it) => sum + it.amount, 0);
  } else if (data.subtotal !== undefined && data.subtotal !== null) {
    subtotal = Math.max(0, Number(data.subtotal) || 0);
  } else if (data.total !== undefined && data.total !== null) {
    subtotal = Math.max(0, Number(data.total) || 0) + discount;
  } else {
    subtotal = Math.max(0, Number(existing?.subtotal ?? 0) || 0);
  }
  const total = Math.max(0, subtotal - discount);
  return { items, subtotal, discount, total };
}

/**
 * Rencana pembayaran invoice: DP offline 30% min. Rp250.000 atau lunas.
 * Nominal DP dan jatuh tempo sisa dihitung otomatis; jatuh tempo default
 * 3 hari sebelum tanggal mulai (intake 11 Jan 2027 → 8 Jan 2027) kecuali
 * admin mengisi due_date sendiri. Brand SAIL tidak memakai rumus DP EB.
 */
function applyInvoicePlan(
  data: Record<string, unknown>,
  total: number,
  existing?: Record<string, unknown>,
) {
  const rawPlan = String(data.payment_plan ?? existing?.payment_plan ?? 'lunas').toLowerCase();
  const plan = rawPlan === 'dp' ? 'dp' : 'lunas';
  data.payment_plan = plan;
  const brand = String(data.brand ?? existing?.brand ?? 'english_booster').toLowerCase();
  if (plan === 'dp' && !brand.includes('sail')) {
    data.dp_amount = dpAmount(total);
    const startRaw = String(data.start_date ?? existing?.start_date ?? '').slice(0, 10);
    const dueRaw = String(data.due_date ?? existing?.due_date ?? '').slice(0, 10);
    if (!dueRaw) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(startRaw)) {
        const start = new Date(`${startRaw}T00:00:00Z`);
        start.setUTCDate(start.getUTCDate() - 3);
        data.due_date = start.toISOString().slice(0, 10);
      } else {
        data.due_date = DP_REMAINDER_DUE_ISO;
        if (!data.start_date && !existing?.start_date) data.start_date = '2027-01-11';
      }
    }
  } else if (plan === 'lunas') {
    data.dp_amount = 0;
  }
}

async function nextInvoiceNo(db: OpsDb, offset = 0): Promise<string> {
  const yyyymm = todayWib().slice(0, 7).replace('-', '');
  const prefix = `INV-${yyyymm}-`;
  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM ops_invoices WHERE invoice_no LIKE ?`)
    .bind(`${prefix}%`)
    .first<{ n: number }>();
  const seq = (row?.n ?? 0) + 1 + offset;
  return `${prefix}${String(seq).padStart(4, '0')}`;
}

/**
 * Hitung ulang paid_amount/remaining/status invoice dari pembayaran
 * Midtrans berstatus paid + pembayaran manual terverifikasi.
 * Status manual batal/refund/draft dihormati (tidak ditimpa otomatis),
 * kecuali bila statusOverride diberikan eksplisit.
 */
export async function recomputeInvoice(
  db: OpsDb,
  id: number,
  opts: { statusOverride?: string | null } = {},
): Promise<Record<string, unknown> | null> {
  const inv = await db.prepare(`SELECT * FROM ops_invoices WHERE id = ? LIMIT 1`).bind(id).first<Record<string, unknown>>();
  if (!inv) return null;

  const midtrans = await db
    .prepare(`SELECT COALESCE(SUM(gross_amount), 0) AS total FROM payments WHERE invoice_id = ? AND status = 'paid'`)
    .bind(id)
    .first<{ total: number }>();
  const manual = await db
    .prepare(`SELECT COALESCE(SUM(amount), 0) AS total FROM ops_manual_payments WHERE invoice_id = ? AND status = 'verified'`)
    .bind(id)
    .first<{ total: number }>();

  const paid = Number(midtrans?.total ?? 0) + Number(manual?.total ?? 0);
  const total = Number(inv.total ?? 0);
  const remaining = Math.max(0, total - paid);
  const current = String(inv.status ?? 'menunggu');
  const override = opts.statusOverride && INVOICE_STATUSES.includes(opts.statusOverride)
    ? opts.statusOverride
    : null;

  let status: string;
  if (override && ['batal', 'refund', 'draft'].includes(override)) {
    status = override;
  } else if (!override && ['batal', 'refund'].includes(current)) {
    status = current;
  } else if (!override && current === 'draft' && paid === 0) {
    status = 'draft';
  } else if (total > 0 && remaining === 0) {
    status = 'lunas';
  } else if (inv.due_date && String(inv.due_date).slice(0, 10) < todayWib() && remaining > 0) {
    status = 'jatuh_tempo';
  } else if (paid > 0) {
    status = 'sebagian';
  } else {
    status = 'menunggu';
  }

  await db
    .prepare(
      `UPDATE ops_invoices SET paid_amount = ?, remaining = ?, status = ?, updated_at = datetime('now') WHERE id = ?`,
    )
    .bind(paid, remaining, status, id)
    .run();

  // DP terverifikasi/lunas mengaktifkan peserta yang dibuat dari form publik.
  const dpTarget = Math.max(0, Number(inv.dp_amount ?? 0));
  const paymentConfirmed =
    paid > 0 &&
    (remaining === 0 ||
      (String(inv.payment_plan ?? '').toLowerCase() === 'dp' && dpTarget > 0 && paid >= dpTarget));
  if (paymentConfirmed && inv.participant_id) {
    await db
      .prepare(
        `UPDATE ops_participants SET status = 'active', updated_at = datetime('now')
          WHERE id = ? AND status = 'waiting'`,
      )
      .bind(inv.participant_id)
      .run()
      .catch(() => {});
    const participant = await db
      .prepare(`SELECT lead_id FROM ops_participants WHERE id = ? LIMIT 1`)
      .bind(inv.participant_id)
      .first<{ lead_id: number | null }>()
      .catch(() => null);
    if (participant?.lead_id) {
      await db
        .prepare(`UPDATE leads SET status = 'terdaftar', updated_at = datetime('now') WHERE id = ?`)
        .bind(participant.lead_id)
        .run()
        .catch(() => {});
    }
  }

  const fresh = await db.prepare(`SELECT * FROM ops_invoices WHERE id = ? LIMIT 1`).bind(id).first<Record<string, unknown>>();
  return fresh ? hydrateRow('invoices', ENTITIES.invoices, fresh) : null;
}

/* ------------------------------------------------------------------ */
/* CRUD generik                                                        */
/* ------------------------------------------------------------------ */

export async function listEntity(
  db: OpsDb,
  entity: string,
  params: URLSearchParams,
): Promise<{ items: Record<string, unknown>[]; total: number; limit: number; offset: number }> {
  const def = entityDef(entity);
  const where: string[] = [];
  const binds: unknown[] = [];

  const q = params.get('q')?.trim().slice(0, 40); // D1 menolak pola LIKE panjang
  if (q && def.search.length) {
    const like = `%${q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
    where.push(`(${def.search.map((f) => `${f} LIKE ? ESCAPE '\\'`).join(' OR ')})`);
    for (let i = 0; i < def.search.length; i++) binds.push(like);
  }

  // Filter equality dari whitelist field (?brand=&status=&pic= dst).
  for (const [field, type] of Object.entries(def.fields)) {
    const raw = params.get(field);
    if (raw === null || raw === '') continue;
    if (entity === 'leads' && field === 'archived' && raw === 'all') continue;
    if (type === 'int' || type === 'money' || type === 'bool') {
      const n = Number(raw === 'true' ? 1 : raw === 'false' ? 0 : raw);
      if (!Number.isFinite(n)) continue;
      where.push(`${field} = ?`);
      binds.push(Math.trunc(n));
    } else if (type !== 'json' && type !== 'proof') {
      if (entity === 'leads' && field === 'status' && raw === 'archived') {
        where.push('COALESCE(archived, 0) = 1');
        continue;
      }
      where.push(`${field} = ?`);
      binds.push(field === 'status' ? normalizeStatus(entity, raw) : raw);
    }
  }
  const idParam = params.get('id');
  if (idParam && Number.isFinite(Number(idParam))) {
    where.push('id = ?');
    binds.push(Math.trunc(Number(idParam)));
  }
  // Lead terarsip disembunyikan secara default; ?archived=1 atau ?archived=all untuk melihatnya.
  if (entity === 'leads' && !params.has('archived') && params.get('status') !== 'archived') {
    where.push('COALESCE(archived, 0) = 0');
  }

  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const countRow = await db
    .prepare(`SELECT COUNT(*) AS n FROM ${def.table} ${clause}`)
    .bind(...binds)
    .first<{ n: number }>();
  const total = countRow?.n ?? 0;

  const limit = Math.min(200, Math.max(1, Math.trunc(Number(params.get('limit') ?? 50)) || 50));
  let offset = Math.max(0, Math.trunc(Number(params.get('offset') ?? 0)) || 0);
  const page = Math.trunc(Number(params.get('page') ?? 0));
  if (page > 0 && !params.has('offset')) offset = (page - 1) * limit;

  const sortFieldRaw = params.get('sort') ?? 'created_at';
  const sortable = new Set(['id', 'created_at', ...(def.hasUpdatedAt ? ['updated_at'] : []), ...Object.keys(def.fields)]);
  const sortField = sortable.has(sortFieldRaw) ? sortFieldRaw : 'created_at';
  const order = (params.get('order') ?? 'desc').toLowerCase() === 'asc' ? 'ASC' : 'DESC';

  const { results } = await db
    .prepare(
      `SELECT ${selectColumns(def, true)} FROM ${def.table} ${clause}
        ORDER BY ${sortField} ${order}, id DESC LIMIT ? OFFSET ?`,
    )
    .bind(...binds, limit, offset)
    .all<Record<string, unknown>>();

  return { items: (results ?? []).map((r) => hydrateRow(entity, def, r)), total, limit, offset };
}

export async function getEntity(db: OpsDb, entity: string, id: number) {
  const def = entityDef(entity);
  const row = await db
    .prepare(`SELECT ${selectColumns(def, false)} FROM ${def.table} WHERE id = ? LIMIT 1`)
    .bind(id)
    .first<Record<string, unknown>>();
  return row ? hydrateRow(entity, def, row) : null;
}

const MANUAL_REVIEW_STATUSES = ['verified', 'rejected'];

export async function createEntity(
  db: OpsDb,
  user: OpsUser,
  entity: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const def = entityDef(entity);
  if (def.readOnly || def.noCreate) throw new OpsError(405, `Entitas "${entity}" tidak bisa dibuat dari panel.`);
  assertCan(user.role, entity, 'write');

  const data: Record<string, unknown> = { ...(def.defaults ?? {}), ...sanitize(entity, def, body) };
  assertRequired(def, data);

  if (entity === 'manual_payments') {
    const status = String(data.status ?? 'menunggu');
    if (MANUAL_REVIEW_STATUSES.includes(status) && !['owner', 'finance'].includes(user.role)) {
      throw new OpsError(403, 'Hanya owner/finance yang bisa memverifikasi pembayaran manual.');
    }
    if (status === 'verified') {
      data.verified_by = user.id;
      data.verified_at = new Date().toISOString().replace('T', ' ').slice(0, 19);
    }
    data.created_by = user.id;
  }
  if (entity === 'invoices' || entity === 'tasks' || entity === 'activities') data.created_by = user.id;
  if (entity === 'attendance') data.recorded_by = user.id;
  if (entity === 'activities' && body.entity_id && !data.lead_id && !data.participant_id && !data.group_id) {
    const et = String(body.entity_type ?? 'lead');
    if (et === 'participant') data.participant_id = Number(body.entity_id);
    else if (et === 'group') data.group_id = Number(body.entity_id);
    else data.lead_id = Number(body.entity_id);
  }
  if (entity === 'activities' && !data.lead_id && !data.participant_id && !data.group_id) {
    throw new OpsError(422, 'Aktivitas harus terhubung ke lead, peserta, atau rombongan.');
  }
  if (entity === 'tasks' && ['done', 'selesai'].includes(String(data.status)) && !data.completed_at) {
    data.completed_at = new Date().toISOString().replace('T', ' ').slice(0, 19);
  }

  let insertedId: number | null = null;

  if (entity === 'invoices') {
    const totals = invoiceTotals(data);
    data.items = JSON.stringify(totals.items);
    data.subtotal = totals.subtotal;
    data.discount = totals.discount;
    data.total = totals.total;
    applyInvoicePlan(data, totals.total);
    data.paid_amount = 0;
    data.remaining = totals.total;
    if (!data.customer_name && !data.participant_id && !data.group_id) {
      throw new OpsError(422, 'Invoice wajib punya nama pelanggan, peserta, atau rombongan.');
    }
    const userSuppliedNo = Boolean(data.invoice_no);
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 6 && insertedId === null; attempt++) {
      if (!userSuppliedNo) data.invoice_no = await nextInvoiceNo(db, attempt);
      data.public_code = randomCode(24);
      try {
        insertedId = await insertRow(db, def, data);
      } catch (err) {
        lastErr = err;
        if (!/unique|constraint/i.test(String(err))) throw err;
        if (userSuppliedNo && attempt >= 2) break;
      }
    }
    if (insertedId === null) {
      console.error('create invoice failed', lastErr);
      throw new OpsError(409, 'Nomor invoice sudah dipakai. Coba lagi.');
    }
    await recomputeInvoice(db, insertedId, {
      statusOverride: typeof data.status === 'string' ? data.status : null,
    });
  } else {
    try {
      insertedId = await insertRow(db, def, data);
    } catch (err) {
      if (/unique|constraint/i.test(String(err))) {
        throw new OpsError(409, 'Data dengan nilai unik yang sama sudah ada (mis. kode katalog).');
      }
      throw err;
    }
    if (entity === 'manual_payments' && data.invoice_id) {
      await recomputeInvoice(db, Number(data.invoice_id));
    }
  }

  const created = await getEntity(db, entity, insertedId);
  await audit(db, user, 'create', entity, insertedId, summarize(entity, created ?? data));
  return created ?? { id: insertedId };
}

async function insertRow(db: OpsDb, def: EntityDef, data: Record<string, unknown>): Promise<number> {
  const cols = Object.keys(data).filter((c) => c in def.fields || c === 'public_code');
  const sql = `INSERT INTO ${def.table} (${cols.join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`;
  const res = await db.prepare(sql).bind(...cols.map((c) => data[c] ?? null)).run();
  const id = res.meta.last_row_id;
  if (!id) throw new OpsError(500, 'Gagal menyimpan data.');
  return id;
}

function summarize(entity: string, row: Record<string, unknown>): Record<string, unknown> {
  const keys = ['name', 'title', 'invoice_no', 'customer_name', 'payer_name', 'amount', 'total', 'status', 'brand', 'email', 'role'];
  const out: Record<string, unknown> = {};
  for (const k of keys) if (row[k] !== undefined && row[k] !== null) out[k] = row[k];
  out.entity = entity;
  return out;
}

export async function updateEntity(
  db: OpsDb,
  user: OpsUser,
  entity: string,
  id: number,
  body: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const def = entityDef(entity);
  if (def.readOnly) throw new OpsError(405, `Entitas "${entity}" hanya bisa dibaca.`);
  assertCan(user.role, entity, 'write');

  const existing = await getEntity(db, entity, id);
  if (!existing) throw new OpsError(404, 'Data tidak ditemukan.');

  const data = sanitize(entity, def, body);
  if (Object.keys(data).length === 0) throw new OpsError(422, 'Tidak ada field yang diubah.');

  // Verifikasi pembayaran manual hanya owner/finance.
  if (entity === 'manual_payments' && data.status !== undefined) {
    const next = String(data.status);
    if (MANUAL_REVIEW_STATUSES.includes(next) && !['owner', 'finance'].includes(user.role)) {
      throw new OpsError(403, 'Hanya owner/finance yang bisa memverifikasi/menolak pembayaran manual.');
    }
    if (next === 'verified' || next === 'rejected') {
      data.verified_by = user.id;
      data.verified_at = new Date().toISOString().replace('T', ' ').slice(0, 19);
    } else {
      data.verified_by = null;
      data.verified_at = null;
    }
  }
  if (entity === 'tasks' && data.status !== undefined) {
    if (['done', 'selesai'].includes(String(data.status)) && !existing.completed_at && !data.completed_at) {
      data.completed_at = new Date().toISOString().replace('T', ' ').slice(0, 19);
    }
    if (!['done', 'selesai'].includes(String(data.status)) && data.completed_at === undefined) {
      data.completed_at = null;
    }
  }

  if (entity === 'invoices') {
    const merged = { ...existing, ...data };
    const totals = invoiceTotals(data, existing);
    data.items = JSON.stringify(totals.items);
    data.subtotal = totals.subtotal;
    data.discount = totals.discount;
    data.total = totals.total;
    applyInvoicePlan(data, totals.total, existing);
    void merged;
  }

  const cols = Object.keys(data);
  const sets = cols.map((c) => `${c} = ?`);
  if (def.hasUpdatedAt) sets.push(`updated_at = datetime('now')`);
  try {
    await db
      .prepare(`UPDATE ${def.table} SET ${sets.join(', ')} WHERE id = ?`)
      .bind(...cols.map((c) => data[c] ?? null), id)
      .run();
  } catch (err) {
    if (/unique|constraint/i.test(String(err))) {
      throw new OpsError(409, 'Nilai unik sudah dipakai data lain (mis. nomor invoice/kode katalog).');
    }
    throw err;
  }

  // Rekonsiliasi invoice terkait.
  if (entity === 'invoices') {
    await recomputeInvoice(db, id, {
      statusOverride: typeof data.status === 'string' ? data.status : null,
    });
  } else if (entity === 'manual_payments' || entity === 'payments') {
    const invoiceIds = new Set<number>();
    if (existing.invoice_id) invoiceIds.add(Number(existing.invoice_id));
    if (data.invoice_id) invoiceIds.add(Number(data.invoice_id));
    for (const invoiceId of invoiceIds) await recomputeInvoice(db, invoiceId);
  }

  const updated = await getEntity(db, entity, id);
  const action =
    entity === 'manual_payments' && data.status !== undefined && MANUAL_REVIEW_STATUSES.includes(String(data.status))
      ? String(data.status) === 'verified'
        ? 'verify'
        : 'reject'
      : 'update';
  await audit(db, user, action, entity, id, {
    ...summarize(entity, updated ?? {}),
    changed: cols.filter((c) => c !== 'proof_data'),
  });
  return updated ?? { id };
}

export async function deleteEntity(db: OpsDb, user: OpsUser, entity: string, id: number) {
  const def = entityDef(entity);
  if (def.readOnly || entity === 'payments') throw new OpsError(405, `Entitas "${entity}" tidak bisa dihapus dari panel.`);
  assertCan(user.role, entity, 'delete');

  const existing = await getEntity(db, entity, id);
  if (!existing) throw new OpsError(404, 'Data tidak ditemukan.');

  if (entity === 'invoices') {
    await db.batch([
      db.prepare(`UPDATE payments SET invoice_id = NULL WHERE invoice_id = ?`).bind(id),
      db.prepare(`UPDATE ops_manual_payments SET invoice_id = NULL WHERE invoice_id = ?`).bind(id),
    ]);
  }
  const invoiceId = entity === 'manual_payments' && existing.invoice_id ? Number(existing.invoice_id) : null;

  await db.prepare(`DELETE FROM ${def.table} WHERE id = ?`).bind(id).run();
  if (invoiceId) await recomputeInvoice(db, invoiceId);
  await audit(db, user, 'delete', entity, id, summarize(entity, existing));
  return { ok: true, id };
}

/** Konversi lead menjadi peserta (idempoten per lead). */
export async function convertLead(
  db: OpsDb,
  user: OpsUser,
  leadId: number,
  body: Record<string, unknown>,
): Promise<{ participant: Record<string, unknown>; lead: Record<string, unknown>; alreadyConverted: boolean }> {
  assertCan(user.role, 'leads', 'write');
  const lead = await getEntity(db, 'leads', leadId);
  if (!lead) throw new OpsError(404, 'Lead tidak ditemukan.');

  const existingRow = await db
    .prepare(`SELECT id FROM ops_participants WHERE lead_id = ? ORDER BY id ASC LIMIT 1`)
    .bind(leadId)
    .first<{ id: number }>();
  if (existingRow) {
    const participant = await getEntity(db, 'participants', existingRow.id);
    return { participant: participant ?? { id: existingRow.id }, lead, alreadyConverted: true };
  }

  const overrides = sanitize('participants', ENTITIES.participants, body);
  const participant = await createEntity(db, user, 'participants', {
    brand: lead.brand ?? 'english_booster',
    name: lead.name,
    phone: lead.phone,
    email: lead.email,
    program: lead.program,
    mode: lead.mode,
    pic: lead.pic,
    status: 'active',
    ...overrides,
    lead_id: leadId,
  });

  await db
    .prepare(`UPDATE leads SET status = 'terdaftar', updated_at = datetime('now') WHERE id = ?`)
    .bind(leadId)
    .run();
  await db
    .prepare(
      `INSERT INTO ops_activities (lead_id, participant_id, type, title, body, pic, created_by)
       VALUES (?, ?, 'konversi', 'Lead menjadi peserta', ?, ?, ?)`,
    )
    .bind(leadId, participant.id, `Lead ${String(lead.name ?? '')} dikonversi menjadi peserta.`, lead.pic ?? null, user.id)
    .run();
  await audit(db, user, 'convert', 'leads', leadId, {
    name: lead.name,
    participant_id: participant.id,
  });

  const freshLead = await getEntity(db, 'leads', leadId);
  return { participant, lead: freshLead ?? lead, alreadyConverted: false };
}
