#!/usr/bin/env node
/**
 * Imports the "KIB Web WGS 3.0 — LIVE CONTENTS" CSV into the blog as drafts.
 *
 * The CSV has three columns and no article body:
 *   Judul | Gambar (thumbnail URL) | Tgl/Jam  (e.g. "26, Aug, 2024, 00:00:00")
 *
 * So this seeder creates titles with their real publish date and cover, then
 * publishes them straight away (`status = 'published'`) using the date from the
 * CSV — the articles go live with the original chronology, not today's date.
 *
 * The body is filled afterwards by `npm run ai:fill-content`, which is why the
 * import prints a reminder at the end. Until that runs, the posts exist with an
 * empty body, so run the fill step right after importing.
 *
 * Usage:
 *   node scripts/import-live-contents.mjs                      # parse + preview
 *   node scripts/import-live-contents.mjs --write              # write manifest
 *   node scripts/import-live-contents.mjs --write --limit 5    # first 5 only
 *   node scripts/import-live-contents.mjs --write --seed        # + insert to D1
 *   node scripts/import-live-contents.mjs --write --seed --remote
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_CSV =
  'C:/Users/EBPusat/Downloads/KIB Web WGS 3.0 - ◉ LIVE CONTENTS (2).csv';

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const opt = (name, fallback = '') => {
  const i = args.indexOf(`--${name}`);
  return i !== -1 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : fallback;
};

const csvPath = opt('csv', DEFAULT_CSV);
const write = flag('write');
const seed = flag('seed');
const remote = flag('remote');
const limit = Number(opt('limit', '0')) || 0;

const dbName = 'english-booster-db';
const wranglerBin = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
const outDir = new URL('./content/', import.meta.url);
const manifestPath = new URL('live-contents.json', outDir);

if (!existsSync(csvPath)) {
  console.error(`✖ CSV tidak ditemukan: ${csvPath}`);
  process.exit(1);
}

/* ------------------------------------------------------------------ */
/* CSV parsing                                                         */
/* ------------------------------------------------------------------ */

/**
 * Minimal RFC-4180 parser: handles quoted fields, embedded commas, and doubled
 * quotes ("" → "). Excel/Sheets exports use all three, and a naive `split(',')`
 * mangles titles like `Menggunakan ""In, On, At""`.
 */
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  // Normalise line endings first so \r never leaks into the last field.
  const src = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');

  for (let i = 0; i < src.length; i++) {
    const c = src[i];

    if (inQuotes) {
      if (c === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++; // consume the escaped quote
        } else {
          inQuotes = false;
        }
      } else {
        field += c;
      }
      continue;
    }

    if (c === '"') {
      inQuotes = true;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }

  // Trailing field/row (file may not end with a newline).
  if (field || row.length) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((v) => v.trim() !== ''));
}

const MONTHS = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5,
  jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** "26, Aug, 2024, 00:00:00" → "2024-08-26 00:00:00" (UTC-ish, DB format). */
function parseDate(raw) {
  const parts = String(raw)
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  const day = Number(parts[0]);
  const month = MONTHS[String(parts[1] ?? '').slice(0, 3).toLowerCase()];
  const year = Number(parts[2]);
  const time = parts[3] ?? '00:00:00';

  if (!Number.isFinite(day) || month === undefined || !Number.isFinite(year)) return null;

  const [hh = '00', mm = '00', ss = '00'] = time.split(':');
  const pad = (n) => String(n).padStart(2, '0');
  return `${year}-${pad(month + 1)}-${pad(day)} ${pad(hh)}:${pad(mm)}:${pad(ss)}`;
}

/** URL-safe slug from an Indonesian title. */
function slugify(text) {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    // Keep letters/digits/spaces/hyphens; everything else (?, :, ", &) goes.
    .replace(/[^a-z0-9\s-]/g, ' ')
    .trim()
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 80)
    .replace(/-$/, '');
}

/**
 * Assigns a category from the title, because the CSV has none.
 *
 * Order matters: the first match wins, so specific topics come before generic
 * ones. Names match the categories already used in `posts.json` — a new label
 * here would add a filter tab that the rest of the blog does not share.
 */
function categorize(title) {
  const t = title.toLowerCase();
  const rules = [
    ['TOEFL', /toefl/],
    ['IELTS', /ielts/],
    // Scholarships are their own topic; without this they were being caught by
    // "biaya" below and mislabelled as Kampung Inggris material.
    ['Beasiswa', /beasiswa|scholarship|lpdp|chevening|australia awards|erasmus|fulbright|van deventer|mgimo/],
    ['Grammar', /grammar|tense|preposition|in, on, at|kata kerja|verb|adjective|noun|pronoun|kalimat|artikel \(a, an, the\)/],
    ['Kosakata', /kosakata|vocabulary|istilah|sinonim|antonim|idiom|kata yang sering|bahasa inggrisnya/],
    ['Speaking', /speaking|percakapan|conversation|pronunciation|pelafalan|dialog|berbicara|public speaking/],
    ['Writing', /writing|menulis|essay|paragraf|paragraph/],
    ['Listening', /listening|mendengar/],
    // Place-specific only. A bare `pare\b` matched the end of "compare" and
    // "prepare", and generic "kursus" swallowed every tips article — both are
    // excluded by requiring whole words and place context.
    ['Info Kampung Inggris', /\bkampung inggris\b|\bpare\b|asrama|lembaga kursus|tempat kursus|biaya hidup/],
    ['Tips Belajar', /tips|cara|strategi|panduan|belajar|metode|motivasi|efektif|manfaat|pentingnya/],
  ];
  for (const [name, re] of rules) if (re.test(t)) return name;
  return 'Tips Belajar';
}

/* ------------------------------------------------------------------ */
/* Build manifest                                                      */
/* ------------------------------------------------------------------ */

const raw = readFileSync(csvPath, 'utf8');
const table = parseCsv(raw);
const header = table[0].map((h) => h.trim());
const dataRows = table.slice(1);

console.log(`\nCSV   : ${csvPath}`);
console.log(`Header: ${header.join(' | ')}`);
console.log(`Baris : ${dataRows.length}\n`);

const seenSlugs = new Map();
const skipped = [];
const posts = [];

for (const [i, row] of dataRows.entries()) {
  const title = (row[0] ?? '').trim();
  const image = (row[1] ?? '').trim();
  const dateRaw = (row[2] ?? '').trim();

  if (!title) {
    skipped.push({ line: i + 2, reason: 'judul kosong' });
    continue;
  }

  let slug = slugify(title);
  if (!slug) {
    skipped.push({ line: i + 2, reason: `slug kosong untuk "${title}"` });
    continue;
  }

  // Duplicate titles collapse to the same slug; suffix them rather than drop.
  if (seenSlugs.has(slug)) {
    const n = seenSlugs.get(slug) + 1;
    seenSlugs.set(slug, n);
    slug = `${slug}-${n}`;
  } else {
    seenSlugs.set(slug, 1);
  }

  const published_at = parseDate(dateRaw);
  if (!published_at) {
    skipped.push({ line: i + 2, reason: `tanggal tidak terbaca: "${dateRaw}"` });
  }

  posts.push({
    slug,
    title,
    image,
    published_at: published_at ?? '2024-01-01 00:00:00',
    category: categorize(title),
  });
}

if (limit > 0) posts.length = Math.min(posts.length, limit);

// Newest first, so a partial import starts with the most recent material.
posts.sort((a, b) => b.published_at.localeCompare(a.published_at));

const byCategory = {};
for (const p of posts) byCategory[p.category] = (byCategory[p.category] ?? 0) + 1;

const withImage = posts.filter((p) => p.image).length;
const bingHosts = new Set();
for (const p of posts) {
  try {
    bingHosts.add(new URL(p.image).host);
  } catch {
    /* ignore */
  }
}

console.log(`Siap diimpor : ${posts.length}`);
console.log(`Dengan gambar: ${withImage} (host: ${[...bingHosts].join(', ') || '—'})`);
console.log(`Dilewati     : ${skipped.length}`);
for (const s of skipped.slice(0, 5)) console.log(`  baris ${s.line}: ${s.reason}`);

console.log('\nSebaran kategori:');
for (const [k, v] of Object.entries(byCategory).sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(v).padStart(3)}  ${k}`);
}

console.log('\nContoh:');
for (const p of posts.slice(0, 3)) {
  console.log(`  ${p.slug}`);
  console.log(`    "${p.title}"`);
  console.log(`    ${p.published_at} · ${p.category}`);
}

if (!write) {
  console.log('\n(dry run — tambahkan --write untuk menyimpan manifest)\n');
  process.exit(0);
}

writeFileSync(manifestPath, JSON.stringify({ source: csvPath, posts }, null, 2) + '\n', 'utf8');
console.log(`\n✔ Manifest: ${fileURLToPath(manifestPath)}`);

if (!seed) {
  console.log('(tambahkan --seed untuk menulis ke D1)\n');
  process.exit(0);
}

/* ------------------------------------------------------------------ */
/* Insert into D1                                                      */
/* ------------------------------------------------------------------ */

const q = (v) => `'${String(v ?? '').replace(/'/g, "''")}'`;

// Excerpt, content, tags and SEO fields are left empty on purpose — the fill
// step owns them. `status` is 'published': the articles go live with the date
// taken from the CSV, preserving the original publishing order.
const values = posts.map(
  (p) => `(
  ${q(p.slug)}, ${q(p.title)}, '', '',
  ${q(p.image)}, ${q(p.title)},
  ${q(p.category)}, '', 'published', 'Tim Akademik English Booster',
  0, ${q(p.published_at)}
)`,
);

/*
 * `updated_at` is deliberately NOT set in the conflict clause above.
 *
 * This script only syncs metadata (title, cover, category, date) from the CSV —
 * it never writes the body. Stamping `now` on every import made all 187 articles
 * claim they were modified on import day, which pushed identical `<lastmod>`
 * values into the sitemap and the same `dateModified` into every JSON-LD block.
 * Search engines read that pattern as auto-generated churn and stop trusting the
 * field site-wide — a bigger loss than the freshness it appears to buy.
 *
 * If the metadata really differs the row still changes; the modified timestamp
 * simply reflects when the *content* last changed.
 */
const sql = `
INSERT INTO posts
  (slug, title, excerpt, content, cover_url, cover_alt, category, tags, status, author, featured, published_at)
VALUES
  ${values.join(',\n  ')}
ON CONFLICT(slug) DO UPDATE SET
  title = excluded.title,
  cover_url = excluded.cover_url,
  category = excluded.category,
  published_at = excluded.published_at;
`;

// --command mangles multi-line SQL and a shell would re-split it; a file is the
// only transport that survives all three of wrangler, Node on Windows, and SQL
// containing newlines.
const dir = mkdtempSync(join(tmpdir(), 'eb-import-'));
const file = join(dir, 'import.sql');
writeFileSync(file, sql, 'utf8');

console.log(`\n→ Menulis ${posts.length} draf ke D1 (${remote ? 'remote' : 'local'})…`);

try {
  const out = execFileSync(
    process.execPath,
    [wranglerBin, 'd1', 'execute', dbName, remote ? '--remote' : '--local', '--file', file],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
  console.log(out.trim().slice(-400));
  console.log(`\n✔ ${posts.length} artikel terbit sesuai tanggal CSV.`);
  console.log('  Isi artikel masih kosong — wajib diisi sebelum dianggap selesai:');
  console.log('  npm run ai:fill-content -- --limit 5   (uji dulu, lalu naikkan)');
} catch (err) {
  console.error('\n✖ Gagal menulis ke D1.');
  console.error(err.stderr ? String(err.stderr).trim() : err.message);
  process.exitCode = 1;
} finally {
  rmSync(dir, { recursive: true, force: true });
}
