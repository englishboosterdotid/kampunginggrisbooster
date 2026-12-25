export const prerender = false;

import type { APIRoute } from 'astro';
import { getDb, getSettings, saveSetting } from '../../../lib/db';
// Backend ops dibangun paralel; kontrak nama fungsi ini yang disepakati.
import { audit, assertCsrf, ensureOps, OpsError, requireUser } from '../../../lib/ops';

/**
 * Pengaturan operasional (tujuan pembayaran, PIC, jam layanan, kontak).
 * Whitelist ketat: secret integrasi (Midtrans/ImageKit/Gemini) tidak pernah
 * keluar lewat endpoint ini — itu urusan /api/settings existing.
 */

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
    },
  });

const OPS_KEYS = [
  'bank_name',
  'bank_account',
  'bank_holder',
  'ewallet',
  'qris_note',
  'payment_instructions',
  'pic_admin',
  'pic_tutor',
  'pic_camp',
  'refund_policy',
  'reschedule_policy',
  'intake_policy',
  'intake_expansion',
  'intake_seats_public',
  'intake_seats_foundation_confirmed',
  'intake_seats_speaking_confirmed',
  'intake_seats_updated_label',
  'jam_layanan',
  'wa_english_booster',
  'wa_sail',
  'email_sail',
] as const;

const MAX_LENGTH: Record<string, number> = {
  payment_instructions: 2000,
  qris_note: 500,
  ewallet: 500,
  // Template kebijakan final cukup panjang; jangan terpotong batas default.
  refund_policy: 6000,
  reschedule_policy: 6000,
  intake_policy: 6000,
  intake_expansion: 6000,
};

function pickOpsSettings(settings: Record<string, string>): Record<string, string> {
  // Selalu kembalikan semua key whitelist (kosong bila belum diisi) supaya
  // form admin tidak perlu menebak key yang belum ada.
  return Object.fromEntries(OPS_KEYS.map((key) => [key, settings[key] ?? '']));
}

export const GET: APIRoute = async ({ locals }) => {
  try {
    await requireUser(locals);
  } catch (err) {
    if (err instanceof OpsError) return json({ error: err.message }, err.status);
    throw err;
  }

  try {
    const db = getDb(locals);
    await ensureOps(db);
    return json({ ok: true, settings: pickOpsSettings(await getSettings(db)) });
  } catch (err) {
    console.error('ops settings GET failed', err);
    return json({ error: 'Gagal memuat pengaturan.' }, 500);
  }
};

export const POST: APIRoute = async ({ request, locals }) => {
  let user;
  try {
    assertCsrf(request);
    ({ user } = await requireUser(locals));
  } catch (err) {
    if (err instanceof OpsError) return json({ error: err.message }, err.status);
    throw err;
  }
  if (!['owner', 'admin'].includes(user.role)) {
    return json({ error: 'Tidak punya akses untuk tindakan ini.' }, 403);
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Payload tidak valid.' }, 400);
  }

  // Terima bentuk datar {bank_name: ...} maupun {settings: {...}}.
  const input =
    body.settings && typeof body.settings === 'object'
      ? (body.settings as Record<string, unknown>)
      : body;

  try {
    const db = getDb(locals);
    await ensureOps(db);

    const saved: string[] = [];
    for (const key of OPS_KEYS) {
      const raw = input[key];
      if (typeof raw !== 'string') continue;
      await saveSetting(db, key, raw.trim().slice(0, MAX_LENGTH[key] ?? 300));
      saved.push(key);
    }

    if (saved.length > 0) {
      await audit(db, user, 'ops.settings.update', 'settings', null, { keys: saved });
    }

    return json({
      ok: true,
      saved,
      settings: pickOpsSettings(await getSettings(db)),
    });
  } catch (err) {
    console.error('ops settings POST failed', err);
    return json({ error: 'Gagal menyimpan pengaturan.' }, 500);
  }
};
