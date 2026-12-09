#!/usr/bin/env node
/**
 * Bootstrap / repair the Cloudflare D1 database for this project.
 *
 *   node scripts/setup-d1.mjs            # create if missing, patch wrangler.jsonc
 *   node scripts/setup-d1.mjs --dry-run  # show what would happen
 *
 * Requires CLOUDFLARE_API_TOKEN with Account → D1: Edit.
 * Idempotent: re-running only rewrites `database_id` when it actually differs.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';

const DB_NAME = process.env.D1_DB_NAME ?? 'english-booster-db';
const dryRun = process.argv.includes('--dry-run');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const wranglerBin = resolve(root, 'node_modules/wrangler/bin/wrangler.js');
const configPath = resolve(root, 'wrangler.jsonc');

// Load `.env.cloudflare` so the script works without a manual `export`.
if (!process.env.CLOUDFLARE_API_TOKEN) {
  const envFile = resolve(root, '.env.cloudflare');
  if (existsSync(envFile)) {
    for (const line of readFileSync(envFile, 'utf8').split('\n')) {
      const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
      if (!m) continue;
      const value = m[2].replace(/^["']|["']$/g, '').trim();
      if (value && !process.env[m[1]]) process.env[m[1]] = value;
    }
  }
}

function wrangler(args, { quiet = false } = {}) {
  return execFileSync(process.execPath, [wranglerBin, ...args], {
    encoding: 'utf8',
    stdio: quiet ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  });
}

/** Runs wrangler and parses JSON output (only `d1 list` supports --json). */
function wranglerJson(args) {
  const out = execFileSync(process.execPath, [wranglerBin, ...args, '--json'], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const start = out.indexOf('[') === -1 ? out.indexOf('{') : out.indexOf('[');
  return JSON.parse(out.slice(start));
}

/**
 * `wrangler d1 create` has no --json flag, so the id is scraped from the
 * human-readable banner (and cross-checked against `d1 list`).
 */
function createDatabase(name) {
  const out = execFileSync(
    process.execPath,
    [wranglerBin, 'd1', 'create', name, '--location', 'apac'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const id = out.match(/"database_id"\s*:\s*"([0-9a-f-]{36})"/i)?.[1];
  return { id, raw: out };
}

if (!process.env.CLOUDFLARE_API_TOKEN) {
  console.error('✖ CLOUDFLARE_API_TOKEN belum diset.');
  console.error('  export CLOUDFLARE_API_TOKEN="..." && node scripts/setup-d1.mjs');
  process.exit(1);
}

console.log(`→ Mencari database D1 "${DB_NAME}"…`);
let list;
try {
  list = wranglerJson(['d1', 'list']);
} catch (err) {
  console.error('✖ Gagal membaca daftar D1. Periksa izin token (Account → D1: Edit).');
  console.error(String(err.stderr ?? err.message).slice(0, 600));
  process.exit(1);
}

const existing = (Array.isArray(list) ? list : (list.result ?? [])).find(
  (db) => db.name === DB_NAME,
);

let databaseId;
if (existing) {
  databaseId = existing.uuid ?? existing.id;
  console.log(`✔ Database sudah ada: ${databaseId}`);
} else {
  console.log(`→ Database belum ada, membuat "${DB_NAME}" (location hint: apac)…`);
  if (dryRun) {
    console.log('  (dry-run) akan dijalankan: wrangler d1 create ' + DB_NAME);
    process.exit(0);
  }
  const { id, raw } = createDatabase(DB_NAME);
  databaseId = id;
  if (!databaseId) {
    // Some wrangler versions print a different banner. Re-list as a fallback.
    const relist = wranglerJson(['d1', 'list']);
    const found = (Array.isArray(relist) ? relist : (relist.result ?? [])).find(
      (db) => db.name === DB_NAME,
    );
    databaseId = found?.uuid ?? found?.id;
  }
  if (!databaseId) {
    console.error('✖ Gagal membaca database_id dari output wrangler.');
    console.error(raw.slice(0, 800));
    process.exit(1);
  }
  console.log(`✔ Database dibuat: ${databaseId}`);
}

// --- Patch wrangler.jsonc (text edit, keeps comments & formatting) -----------
const raw = readFileSync(configPath, 'utf8');
const current = raw.match(/"database_id"\s*:\s*"([^"]*)"/)?.[1];

if (current === databaseId) {
  console.log('✔ wrangler.jsonc sudah memakai database_id yang benar.');
} else {
  const next = raw.replace(
    /("database_id"\s*:\s*")[^"]*(")/,
    `$1${databaseId}$2`,
  );
  if (next === raw) {
    console.error('✖ Tidak menemukan field "database_id" di wrangler.jsonc.');
    process.exit(1);
  }
  if (dryRun) {
    console.log(`  (dry-run) database_id: ${current} → ${databaseId}`);
  } else {
    writeFileSync(configPath, next, 'utf8');
    console.log(`✔ wrangler.jsonc diperbarui: ${current} → ${databaseId}`);
  }
}

console.log('\nLangkah berikutnya:');
console.log('  npm run db:init:remote     # buat tabel di D1 produksi');
console.log('  npm run deploy             # deploy ke Cloudflare Pages');
