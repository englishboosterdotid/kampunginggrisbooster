#!/usr/bin/env node
/**
 * Guards the article timestamps that search engines actually read.
 *
 * WHY THIS EXISTS: a bulk import once stamped `updated_at = now` on every
 * article. The data looked fine in the admin panel, but the sitemap then emitted
 * the same `<lastmod>` for 34 URLs and every JSON-LD block carried the same
 * `dateModified`. Search engines treat a mass of identical, brand-new timestamps
 * as auto-generated churn and start ignoring the field site-wide — silently, with
 * no error anywhere.
 *
 * That class of bug is invisible unless something looks for it, so this script
 * does. Run it after any import, or before a deploy:
 *
 *   node scripts/check-dates.mjs
 *
 * Exit code 1 means something is wrong enough to fix before shipping.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

function loadEnvFile(name) {
  const p = join(process.cwd(), name);
  if (!existsSync(p)) return;
  for (const raw of readFileSync(p, 'utf8').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const key = line.slice(0, eq).trim();
    let val = line.slice(eq + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvFile('.env.cloudflare');

const local = process.argv.includes('--local');

function wrangler(argv) {
  const candidates = [
    join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler-dist.mjs'),
    join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
  ];
  const entry = candidates.find(existsSync);
  return execFileSync(process.execPath, [entry, ...argv], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 32 * 1024 * 1024,
  });
}

function q(sql) {
  const out = wrangler([
    'd1',
    'execute',
    'english-booster-db',
    local ? '--local' : '--remote',
    '--command',
    sql,
    '--json',
  ]);
  return JSON.parse(out.slice(out.indexOf('[')))[0]?.results ?? [];
}

const today = new Date().toISOString().slice(0, 10);
const problems = [];

/* 1. No article may claim it was modified before it was published. */
const beforePublish = q(
  `SELECT COUNT(*) AS n FROM posts
   WHERE length(trim(content)) > 0
     AND updated_at < COALESCE(published_at, created_at)`,
)[0]?.n ?? 0;
if (beforePublish > 0) {
  problems.push(`${beforePublish} artikel punya updated_at lebih awal dari published_at`);
}

/*
 * 2. A bulk stamp shows up as many articles revised on a date that does NOT match
 *    their publication date. Grouping by `updated_at` alone would false-positive
 *    here: the CSV legitimately published articles in batches, so `published_at`
 *    genuinely repeats (10 articles on 2025-02-27, and so on). What is never
 *    legitimate is a crowd of articles all claiming a *revision* on a date other
 *    than the day they went out.
 *
 * Getting the threshold right matters in both directions. The original `n > 5`
 * fired on a legitimate authoring session: six articles really were edited by
 * hand within three minutes of each other, each with a distinct baseline
 * `published_at` (2024-11-02, 2024-12-17, 2024-12-27, 2025-01-10, 2025-03-01,
 * 2026-12-02). That is normal work, not a bug, and a guard that cries wolf on
 * normal work just gets ignored.
 *
 * Two signals separate the two cases:
 *   - spread: a bulk import stamps everything within seconds, so `COUNT(DISTINCT
 *     updated_at)` equals the row count. Real editing has human gaps.
 *   - baseline diversity: a bulk import after a CSV load hits rows that mostly
 *     share one `published_at`; hand-edited articles each have their own.
 * Only when both point at a machine is this reported.
 */
const pile = q(
  `SELECT substr(updated_at, 1, 10) AS d,
          COUNT(*) AS n,
          COUNT(DISTINCT updated_at) AS stamps,
          COUNT(DISTINCT COALESCE(published_at, created_at)) AS baselines,
          MIN(updated_at) AS first_stamp,
          MAX(updated_at) AS last_stamp
   FROM posts
   WHERE length(trim(content)) > 0
     AND updated_at > COALESCE(published_at, created_at)
   GROUP BY d
   HAVING n > 5
   ORDER BY n DESC`,
);
for (const row of pile) {
  // A machine stamp: every row's timestamp is identical to the second.
  const uniformStamp = Number(row.stamps) <= 1;
  // A machine stamp also tends to rewrite a batch that was published together.
  const uniformBaseline = Number(row.baselines) <= 2;

  if (uniformStamp && uniformBaseline) {
    problems.push(
      `${row.n} artikel berbagi updated_at ${row.d} persis sama — stempel massal, bukan revisi nyata`,
    );
  } else if (Number(row.n) > 20) {
    // A volume no human session produces, even with varied timestamps.
    problems.push(
      `${row.n} artikel direvisi pada ${row.d} — volume terlalu besar untuk kerja manual`,
    );
  }
}

/* 3. Everything should not share today's date. */
const todayCount = q(
  `SELECT COUNT(*) AS n FROM posts
   WHERE length(trim(content)) > 0 AND substr(updated_at, 1, 10) = '${today}'`,
)[0]?.n ?? 0;
const filled = q(`SELECT COUNT(*) AS n FROM posts WHERE length(trim(content)) > 0`)[0]?.n ?? 0;
if (filled > 5 && todayCount >= filled) {
  problems.push(`semua ${todayCount} artikel bertanggal hari ini (${today}) — sinyal freshness tidak valid`);
}

/* 4. published_at must never be empty on a published article. */
const noDate = q(
  `SELECT COUNT(*) AS n FROM posts
   WHERE status = 'published' AND published_at IS NULL`,
)[0]?.n ?? 0;
if (noDate > 0) {
  problems.push(`${noDate} artikel terbit tanpa published_at`);
}

/* ------------------------------------------------------------------ */

console.log(`\nSumber : ${local ? 'D1 lokal' : 'D1 produksi'}`);
console.log(`Artikel berisi : ${filled}`);
console.log(`Bertanggal hari ini (${today}) : ${todayCount}\n`);

if (!problems.length) {
  console.log('✓ tanggal artikel sehat — tidak ada stempel massal\n');
  process.exit(0);
}

console.log('✗ masalah tanggal:');
for (const p of problems) console.log(`    • ${p}`);
console.log(
  '\nPerbaikan:\n' +
    `  UPDATE posts SET updated_at = COALESCE(published_at, created_at)\n` +
    `  WHERE length(trim(content)) > 0 AND updated_at > COALESCE(published_at, created_at);\n`,
);
process.exitCode = 1;
