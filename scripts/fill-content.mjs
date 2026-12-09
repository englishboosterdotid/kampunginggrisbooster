#!/usr/bin/env node
/**
 * Fills article bodies for imported posts by calling the deployed Worker.
 *
 * The Workers AI binding only exists inside the runtime, so this CLI does not
 * talk to AI directly — it authenticates to the site, then asks
 * `POST /api/ai/fill` to generate one article at a time. Slow on purpose:
 * a 187-article batch killed halfway would leave no record of what completed.
 *
 * Usage:
 *   node scripts/fill-content.mjs --limit 3           # trial run
 *   node scripts/fill-content.mjs                     # everything still empty
 *   node scripts/fill-content.mjs --site https://kampunginggrisbooster.com
 *   node scripts/fill-content.mjs --force             # regenerate even if filled
 *
 * Credentials come from the environment so they never appear in argv/history:
 *   EB_ADMIN_EMAIL, EB_ADMIN_PASSWORD
 */
import https from 'node:https';

const args = process.argv.slice(2);
const flag = (n) => args.includes(`--${n}`);
const opt = (n, d = '') => {
  const i = args.indexOf(`--${n}`);
  return i !== -1 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d;
};

const SITE = opt('site', 'https://kampunginggrisbooster.com').replace(/\/+$/, '');
const LIMIT = Number(opt('limit', '0')) || Infinity;
const LENGTH = opt('length', 'long');
const FORCE = flag('force');
const DELAY_MS = Number(opt('delay', '1200'));

const EMAIL = process.env.EB_ADMIN_EMAIL;
const PASSWORD = process.env.EB_ADMIN_PASSWORD;

if (!EMAIL || !PASSWORD) {
  console.error('✖ Set EB_ADMIN_EMAIL dan EB_ADMIN_PASSWORD lebih dulu.');
  console.error('  Contoh: EB_ADMIN_EMAIL=admin@x.com EB_ADMIN_PASSWORD=… node scripts/fill-content.mjs --limit 3');
  process.exit(1);
}

const host = new URL(SITE).host;

function request(method, path, { body, cookie } = {}) {
  return new Promise((resolve) => {
    const headers = {
      Host: host,
      Origin: SITE,
      'User-Agent': 'fill-content/1.0',
      Accept: 'application/json',
    };
    if (body) {
      headers['Content-Type'] = 'application/json';
      headers['Content-Length'] = Buffer.byteLength(body);
    }
    if (cookie) headers.Cookie = cookie;

    const req = https.request(
      { host, servername: host, path, method, headers, timeout: 120_000 },
      (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: data }));
      },
    );
    req.on('error', (e) => resolve({ status: 0, error: e.message, body: '' }));
    req.on('timeout', () => {
      req.destroy();
      resolve({ status: 0, error: 'timeout', body: '' });
    });
    if (body) req.write(body);
    req.end();
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------------------------------------------------------- */

console.log(`\nSitus: ${SITE}`);

const login = await request('POST', '/api/auth/login', {
  body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
});

if (login.status !== 200) {
  console.error(`✖ Login gagal (${login.status}): ${login.body.slice(0, 160)}`);
  process.exit(1);
}

const cookie = (login.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');
console.log('✓ Login OK');

const status = await request('GET', '/api/ai/fill', { cookie });
let missing = 0;
try {
  missing = JSON.parse(status.body).missing ?? 0;
} catch {
  console.error(`✖ Tidak bisa membaca status: ${status.body.slice(0, 160)}`);
  process.exit(1);
}

console.log(`  Artikel tanpa isi: ${missing}`);

if (missing === 0 && !FORCE) {
  console.log('\n✓ Semua artikel sudah punya isi.\n');
  process.exit(0);
}

// Ask the site for the slugs to work on. `/api/posts?status=published` is the
// same list the admin UI uses, so there is no second source of truth.
const list = await request('GET', '/api/posts?status=published', { cookie });
let posts = [];
try {
  posts = JSON.parse(list.body).posts ?? [];
} catch {
  console.error(`✖ Tidak bisa memuat daftar artikel: ${list.body.slice(0, 160)}`);
  process.exit(1);
}

const targets = (FORCE ? posts : posts.filter((p) => !String(p.content ?? '').trim())).slice(
  0,
  LIMIT === Infinity ? posts.length : LIMIT,
);

console.log(`\n→ Memproses ${targets.length} artikel (panjang: ${LENGTH})\n`);

let done = 0;
let skipped = 0;
const failures = [];

for (const [i, post] of targets.entries()) {
  const label = `[${i + 1}/${targets.length}] ${post.slug}`;
  const res = await request('POST', '/api/ai/fill', {
    cookie,
    body: JSON.stringify({ slug: post.slug, length: LENGTH, force: FORCE }),
  });

  let data = {};
  try {
    data = JSON.parse(res.body);
  } catch {
    /* non-JSON response, handled below */
  }

  if (res.status === 200 && data.skipped) {
    skipped++;
    console.log(`${label} — dilewati (sudah berisi)`);
  } else if (res.status === 200 && data.ok) {
    done++;
    const note = data.short ? ` ⚠ pendek dari target ${data.target}` : '';
    console.log(`${label} — ${data.words} kata (${data.provider})${note}`);
  } else {
    failures.push({ slug: post.slug, status: res.status, error: data.error ?? res.error });
    console.log(`${label} — GAGAL (${res.status}) ${data.error ?? res.error ?? ''}`);
  }

  // Spacing the calls keeps the Workers AI rate limit happy and lets each
  // request finish well inside the CPU budget.
  if (i < targets.length - 1) await sleep(DELAY_MS);
}

console.log(`\n──────────── ringkasan ────────────`);
console.log(`  diisi     : ${done}`);
console.log(`  dilewati  : ${skipped}`);
console.log(`  gagal     : ${failures.length}`);
if (failures.length) {
  console.log('\n  Yang gagal (jalankan ulang untuk mencoba lagi):');
  for (const f of failures.slice(0, 15)) console.log(`   • ${f.slug} — ${f.error ?? f.status}`);
  process.exitCode = 1;
}
console.log('');
