export const prerender = false;

import type { APIRoute } from 'astro';
import { getDb } from '../../lib/db';

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8' },
  });

const clean = (v: unknown, max = 2000) =>
  typeof v === 'string' ? v.trim().slice(0, max) : '';

/*
 * Minimum time a human plausibly needs to fill this form.
 *
 * Deliberately low: the cost of a false positive is a lost registration, and a
 * real person who pastes a pre-written message can be quick. Bots are an order of
 * magnitude faster than this, so the threshold does not need to be tight to work.
 */
const MIN_FILL_MS = 2500;

/**
 * Verifies a Turnstile token. Returns true when the check passes *or* when
 * Turnstile is not configured, so the form keeps working without the keys.
 *
 * The secret is read from the runtime binding first (`wrangler secret put`), and
 * only falls back to the build-time variable. A secret belongs in the Worker's
 * environment, not compiled into the bundle where it would be copied into every
 * deploy artifact.
 */
async function turnstileOk(
  token: string,
  ip: string | null,
  secret: string,
): Promise<boolean> {
  if (!secret) return true;
  if (!token) return false;

  try {
    const form = new FormData();
    form.append('secret', secret);
    form.append('response', token);
    if (ip) form.append('remoteip', ip);

    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form,
    });
    const data = (await res.json()) as { success?: boolean };
    return data.success === true;
  } catch {
    /*
     * Fail open on a network error. Turnstile being unreachable is our problem,
     * not the visitor's — silently dropping real registrations would be worse than
     * letting an unverified one through, especially since the honeypot and timing
     * checks still apply.
     */
    return true;
  }
}

export const POST: APIRoute = async ({ request, locals }) => {
  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Format permintaan tidak valid.' }, 400);
  }

  const name = clean(body.name, 120);
  const phone = clean(body.phone, 32);
  const email = clean(body.email, 160);
  const program = clean(body.program, 120);
  const source = clean(body.source, 80) || 'contact-form';

  /*
   * UTM dicatat di pesan lead (bukan kolom baru) supaya admin CRM langsung
   * melihat asal kampanye tanpa migrasi skema lead. Nilai dibersihkan dan
   * dibatasi; baris [UTM] hanya ditambah bila ada parameter kampanye.
   */
  const utmParts = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'gclid', 'fbclid', 'ttclid']
    .map((key) => [key, clean(body[key], 120)] as const)
    .filter(([, value]) => value)
    .map(([key, value]) => `${key}=${value}`);
  const landingPath = clean(body.landing_path, 160);
  const referrer = clean(body.referrer, 300);
  const tracking = [
    ...(utmParts.length ? [`[UTM] ${utmParts.join(' ')}`] : []),
    ...(landingPath ? [`Halaman asal: ${landingPath}`] : []),
    ...(referrer ? [`Referrer: ${referrer}`] : []),
  ];
  const message = [clean(body.message, 2000), ...tracking]
    .filter(Boolean)
    .join('\n')
    .slice(0, 3000);

  // Honeypot: real users never fill this hidden field.
  if (clean(body.website, 100)) {
    return json({ ok: true }); // silently accept to not tip off bots
  }

  /*
   * Timing check. A missing value means the POST did not come from our form at
   * all (the page always sends it), and a value below the floor means it was
   * filled faster than a person can type.
   *
   * Both are answered with a 200 and no insert, matching the honeypot: a bot that
   * receives an error learns which field to fix, while one that receives success
   * has no signal that anything was filtered.
   */
  const elapsed = Number(body.elapsed);
  if (!Number.isFinite(elapsed) || elapsed < MIN_FILL_MS) {
    console.warn('contact: ditolak oleh timing check', { elapsed, source });
    return json({ ok: true });
  }

  const ip = request.headers.get('cf-connecting-ip');
  const env = (locals as { runtime?: { env?: Record<string, unknown> } })?.runtime?.env ?? {};
  const turnstileSecret = String(
    env.TURNSTILE_SECRET_KEY ??
      (import.meta.env as Record<string, string | undefined>).TURNSTILE_SECRET_KEY ??
      '',
  ).trim();

  if (!(await turnstileOk(clean(body['cf-turnstile-response'], 2048), ip, turnstileSecret))) {
    return json({ error: 'Verifikasi keamanan gagal. Muat ulang halaman dan coba lagi.' }, 403);
  }

  const errors: Record<string, string> = {};
  if (name.length < 2) errors.name = 'Nama minimal 2 karakter.';
  if (!/^[+()\d\s-]{8,20}$/.test(phone)) errors.phone = 'Nomor WhatsApp tidak valid.';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) errors.email = 'Format email tidak valid.';

  if (Object.keys(errors).length > 0) {
    return json({ error: 'Periksa kembali data Anda.', fields: errors }, 422);
  }

  try {
    const db = getDb(locals);
    await db
      .prepare(
        `INSERT INTO leads (name, phone, email, program, message, source)
         VALUES (?, ?, ?, ?, ?, ?)`,
      )
      .bind(name, phone, email || null, program || null, message || null, source)
      .run();

    return json({ ok: true, message: 'Terima kasih! Tim kami akan menghubungi Anda segera.' });
  } catch (err) {
    console.error('contact insert failed', err);
    return json({ error: 'Maaf, terjadi kendala teknis. Silakan hubungi WhatsApp kami.' }, 500);
  }
};
