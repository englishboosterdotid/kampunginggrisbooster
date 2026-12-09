#!/usr/bin/env node
/**
 * Runs a command with Cloudflare credentials loaded from `.env.cloudflare`.
 *
 *   node scripts/cf.mjs setup:db
 *   node scripts/cf.mjs deploy
 *   node scripts/cf.mjs d1 list
 *
 * Keeping the token in a file (instead of an `export` in the shell) means it
 * survives terminal restarts and never lands in shell history.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const envFile = resolve(root, '.env.cloudflare');
const [script, ...rest] = process.argv.slice(2);

if (!script) {
  console.error('Usage: node scripts/cf.mjs <npm-script|wrangler args…>');
  process.exit(1);
}

const env = { ...process.env };

if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!m) continue;
    const [, key, rawValue] = m;
    const value = rawValue.replace(/^["']|["']$/g, '').trim();
    if (value) env[key] = value;
  }
}

if (!env.CLOUDFLARE_API_TOKEN) {
  console.error('✖ CLOUDFLARE_API_TOKEN kosong.');
  console.error(`  Isi ${envFile} lalu jalankan ulang.`);
  console.error('  Butuh izin: Account → Cloudflare Pages: Edit  +  Account → D1: Edit');
  process.exit(1);
}

// `wrangler <subcommand>` passthrough when the first arg is not an npm script.
const isWrangler = script.includes(' ') || ['d1', 'pages', 'whoami', 'types'].includes(script);

/**
 * `wrangler whoami` calls /user/tokens/verify and the account-list endpoint,
 * which custom tokens (no "User Details: Read") cannot use. Verify through the
 * API instead so the check reflects the permissions we actually need.
 */
if (isWrangler && script === 'whoami') {
  const base = 'https://api.cloudflare.com/client/v4';
  const headers = { Authorization: `Bearer ${env.CLOUDFLARE_API_TOKEN}` };
  try {
    const verify = await (await fetch(`${base}/user/tokens/verify`, { headers })).json();
    const account = env.CLOUDFLARE_ACCOUNT_ID;
    const d1 = account
      ? await (await fetch(`${base}/accounts/${account}/d1/database`, { headers })).json()
      : { success: false };
    const pages = account
      ? await (await fetch(`${base}/accounts/${account}/pages/projects`, { headers })).json()
      : { success: false };

    const ok = (v) => (v ? '✔' : '✖');
    console.log(`Token   : ${ok(verify.success)} ${verify.result?.status ?? verify.errors?.[0]?.message ?? 'invalid'}`);
    console.log(`Account : ${account || '(CLOUDFLARE_ACCOUNT_ID kosong)'}`);
    console.log(`D1      : ${ok(d1.success)} ${d1.success ? `${d1.result_info?.total_count ?? d1.result?.length ?? 0} database` : 'tidak bisa diakses'}`);
    console.log(`Pages   : ${ok(pages.success)} ${pages.success ? `${pages.result_info?.total_count ?? pages.result?.length ?? 0} project` : 'tidak bisa diakses'}`);
    process.exit(verify.success && d1.success && pages.success ? 0 : 1);
  } catch (err) {
    console.error('✖ Gagal menghubungi Cloudflare API:', err.message);
    process.exit(1);
  }
}

const cmd = isWrangler ? process.execPath : process.platform === 'win32' ? 'npm.cmd' : 'npm';
const args = isWrangler
  ? [resolve(root, 'node_modules/wrangler/bin/wrangler.js'), ...process.argv.slice(2)]
  : ['run', script, '--', ...rest];

// npm on Windows is a batch file, so it must be spawned through a shell.
const result = spawnSync(cmd, args, {
  cwd: root,
  env,
  stdio: 'inherit',
  shell: !isWrangler && process.platform === 'win32',
});
process.exit(result.status ?? 1);
