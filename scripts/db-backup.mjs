#!/usr/bin/env node
/**
 * db-backup.mjs — exports the production D1 database to a timestamped SQL dump.
 *
 * WHY THIS EXISTS: the article bodies live in exactly one place. `content/posts/*.md`
 * covers 44 of 48 published articles; four exist only as rows in D1, and every edit
 * made through the admin panel never reaches a file at all. That is the whole asset
 * of this project sitting on a single database with no copy.
 *
 * D1 does have Time Travel (point-in-time restore) as a first line of defence, but
 * it is not a substitute: it expires, it is tied to the same account, and it cannot
 * be read on a laptop or handed to someone else. A plain SQL dump can.
 *
 * `wrangler d1 export` emits schema + data as portable SQL, so the file can be
 * replayed into a fresh database with:
 *
 *   wrangler d1 execute <name> --remote --file=backups/<file>.sql
 *
 * Usage:
 *   node scripts/db-backup.mjs              # production → backups/
 *   node scripts/db-backup.mjs --local      # local D1
 *   node scripts/db-backup.mjs --keep=30    # retain 30 dumps (default 14)
 *   node scripts/db-backup.mjs --out=dir    # custom destination
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

function loadEnvFile(name) {
  if (!existsSync(name)) return;
  for (const line of readFileSync(name, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnvFile('.env.cloudflare');

const args = process.argv.slice(2);
const local = args.includes('--local');
const keepArg = args.find((a) => a.startsWith('--keep='));
const outArg = args.find((a) => a.startsWith('--out='));
const KEEP = Math.max(1, Number(keepArg?.split('=')[1]) || 14);
const OUT_DIR = outArg ? outArg.split('=')[1] : join(process.cwd(), 'backups');

const DB_NAME = 'english-booster-db';

/* Timestamp to the minute: two runs in the same minute would collide, and a
 * collision silently overwrites the earlier dump, which defeats the purpose. */
const now = new Date();
const pad = (n) => String(n).padStart(2, '0');
const stamp =
  `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}` +
  `T${pad(now.getHours())}${pad(now.getMinutes())}`;

if (!existsSync(OUT_DIR)) mkdirSync(OUT_DIR, { recursive: true });
const outPath = join(OUT_DIR, `${local ? 'local' : 'prod'}-${stamp}.sql`);

const wranglerBin = join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js');

console.log(`\nDatabase : ${DB_NAME} (${local ? 'lokal' : 'produksi'})`);
console.log(`Tujuan   : ${outPath}\n`);

try {
  execFileSync(
    process.execPath,
    [
      wranglerBin,
      'd1',
      'export',
      DB_NAME,
      local ? '--local' : '--remote',
      `--output=${outPath}`,
    ],
    { stdio: 'inherit', env: process.env },
  );
} catch (err) {
  console.error(`\n✗ export gagal: ${err.message}`);
  console.error('  Pastikan CLOUDFLARE_API_TOKEN ada di .env.cloudflare (mode remote).\n');
  process.exit(1);
}

/*
 * Verify the dump instead of trusting the exit code.
 *
 * A truncated or empty export is worse than no export: it looks like a backup, so
 * nobody makes another one. `wrangler d1 export` has been observed to write a
 * partial file when the connection drops mid-stream.
 */
if (!existsSync(outPath)) {
  console.error('✗ berkas hasil export tidak ada.\n');
  process.exit(1);
}

const size = statSync(outPath).size;
const sql = readFileSync(outPath, 'utf8');
const hasSchema = /CREATE TABLE/i.test(sql);
const postRows = (sql.match(/INSERT INTO\s+"?posts"?/gi) ?? []).length;

if (size < 4096 || !hasSchema) {
  console.error(`✗ dump mencurigakan (${size} byte, schema=${hasSchema}). Dihapus.\n`);
  unlinkSync(outPath);
  process.exit(1);
}

console.log(`✓ ${(size / 1024).toFixed(0)} KB — schema ada, ${postRows} blok INSERT posts`);

/* Retention: keep the newest N dumps so the folder does not grow without bound. */
const dumps = readdirSync(OUT_DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort()
  .reverse();

const removed = dumps.slice(KEEP);
for (const f of removed) unlinkSync(join(OUT_DIR, f));

console.log(`  disimpan : ${Math.min(dumps.length, KEEP)} dump terbaru (keep=${KEEP})`);
if (removed.length) console.log(`  dibuang  : ${removed.length} dump lama`);

/*
 * Reminder, printed every run on purpose: a backup that lives only on the same
 * machine as the project is not a backup. This cannot be automated from here.
 */
console.log(`\n→ salin ${OUT_DIR} ke luar mesin ini (Drive/S3/repo privat) agar benar-benar aman.\n`);
