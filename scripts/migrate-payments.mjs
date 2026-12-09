#!/usr/bin/env node
/**
 * Adds the Midtrans `payments` table to an existing D1 database.
 *
 * `schema.sql` begins with `DROP TABLE IF EXISTS` for every table, so running
 * `npm run db:init:remote` against production would erase posts, users, leads
 * and settings. This script is the additive path: it creates only what is
 * missing, and never touches existing rows.
 *
 * Usage:
 *   node scripts/migrate-payments.mjs            # local
 *   node scripts/migrate-payments.mjs --remote   # production
 *   node scripts/migrate-payments.mjs --dry-run  # show SQL only
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const DB_NAME = 'english-booster-db';
const remote = process.argv.includes('--remote');
const dryRun = process.argv.includes('--dry-run');
const target = remote ? '--remote' : '--local';

const STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS payments (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id           TEXT NOT NULL UNIQUE,
    lead_id            INTEGER,
    program_slug       TEXT,
    customer_name      TEXT NOT NULL DEFAULT '',
    customer_email     TEXT,
    customer_phone     TEXT,
    gross_amount       INTEGER NOT NULL,
    kind               TEXT NOT NULL DEFAULT 'dp',
    status             TEXT NOT NULL DEFAULT 'pending',
    transaction_status TEXT,
    fraud_status       TEXT,
    payment_type       TEXT,
    snap_token         TEXT,
    snap_redirect      TEXT,
    raw_notification   TEXT,
    paid_at            TEXT,
    created_at         TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at         TEXT NOT NULL DEFAULT (datetime('now'))
  );`,
  `CREATE INDEX IF NOT EXISTS idx_payments_status  ON payments (status, created_at DESC);`,
  `CREATE INDEX IF NOT EXISTS idx_payments_order   ON payments (order_id);`,
  `CREATE INDEX IF NOT EXISTS idx_payments_created ON payments (created_at DESC);`,
  // INSERT OR IGNORE so an admin-edited value is never overwritten.
  `INSERT OR IGNORE INTO settings (key, value) VALUES ('midtrans_is_production', '0');`,
  `INSERT OR IGNORE INTO settings (key, value) VALUES ('midtrans_dp_percent', '30');`,
  `INSERT OR IGNORE INTO settings (key, value) VALUES ('midtrans_server_key', '');`,
  `INSERT OR IGNORE INTO settings (key, value) VALUES ('midtrans_client_key', '');`,
];

/**
 * Runs wrangler through its JS entry with `node`, not through `npx`.
 *
 * On Windows, Node 22 refuses to spawn `npx.cmd` without a shell (EINVAL), and
 * a shell then re-splits the SQL in `--command` on its spaces, which wrangler
 * rejects as unknown arguments. Invoking the entry point directly keeps a real
 * argv array end-to-end, so no quoting layer can interfere.
 */
function wrangler(args) {
  const local = join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler-dist.mjs');
  const entry = existsSync(local)
    ? local
    : join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js');

  return execFileSync(process.execPath, [entry, ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function runFile(sql) {
  // A file, not `--command`: wrangler flattens/mangles statements that span
  // lines, and the CREATE TABLE below is far more readable multi-line.
  const dir = mkdtempSync(join(tmpdir(), 'eb-migrate-'));
  const file = join(dir, 'payments.sql');
  writeFileSync(file, sql, 'utf8');
  try {
    return wrangler(['d1', 'execute', DB_NAME, target, '--file', file]);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const script = STATEMENTS.join('\n\n');

console.log(
  `\nMidtrans migration → ${remote ? 'REMOTE (production)' : 'LOCAL'}${dryRun ? ' [dry run]' : ''}\n`,
);

if (dryRun) {
  console.log(script);
  console.log('\nDry run selesai — tidak ada yang dieksekusi.\n');
  process.exit(0);
}

if (remote) {
  // A mis-pointed --remote is the only way this script can hurt, so make the
  // target explicit before executing anything.
  console.log('Database yang disentuh:');
  try {
    const list = wrangler(['d1', 'list', '--json']);
    console.log(list.slice(0, 800));
  } catch {
    console.log(`  (daftar D1 tidak terbaca — melanjutkan dengan nama "${DB_NAME}")`);
  }
}

try {
  const out = runFile(script);
  console.log(out.trim().slice(-1200));
} catch (err) {
  console.error('\n✗ Migrasi gagal.');
  if (err.stderr) console.error(String(err.stderr).trim());
  else console.error(err.message);
  process.exit(1);
}

// Verify rather than assume: wrangler exits 0 even when a statement is skipped.
try {
  // `--file` reports only meta, never result rows, so verification has to go
  // through `--command`. Single-line, so the multi-line mangling does not apply.
  const out = wrangler([
    'd1',
    'execute',
    DB_NAME,
    target,
    '--command',
    "SELECT name FROM sqlite_master WHERE type='table' AND name='payments'",
  ]);

  const ok = /"payments"/.test(out);
  console.log(`\n${ok ? '✓' : '✗'} Tabel payments ${ok ? 'siap' : 'TIDAK ditemukan'}.\n`);
  if (!ok) process.exitCode = 1;
} catch (err) {
  console.error('✗ Verifikasi gagal:', err.stderr ? String(err.stderr).trim() : err.message);
  process.exitCode = 1;
}
