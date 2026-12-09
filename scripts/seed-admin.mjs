#!/usr/bin/env node
/**
 * Create (or reset) an admin account in the local — or remote — D1 database.
 *
 *   npm run db:seed -- --email=admin@domain.com --password=RahasiaSekali123
 *   npm run db:seed -- --email=... --password=... --name="Nama" --remote
 *
 * The password hash uses the exact same format as src/lib/auth.ts
 * (PBKDF2-SHA256, 100k iterations) so the Worker can verify it directly.
 */
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = Object.fromEntries(
  process.argv.slice(2).map((arg) => {
    const [key, ...rest] = arg.replace(/^--/, '').split('=');
    return [key, rest.join('=') || 'true'];
  }),
);

const email = (args.email ?? 'admin@kampunginggrisbooster.com').toLowerCase().trim();
const password = args.password ?? '';
const name = args.name ?? 'Administrator';
const remote = args.remote === 'true';
const dbName = args.db ?? 'english-booster-db';

if (!email.includes('@')) {
  console.error('✖ Email tidak valid.');
  process.exit(1);
}

if (password.length < 10) {
  console.error('✖ Kata sandi minimal 10 karakter.');
  process.exit(1);
}

const ITERATIONS = 100_000;
const salt = randomBytes(16);
const derived = pbkdf2Sync(password, salt, ITERATIONS, 32, 'sha256');

const b64url = (buf) =>
  buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

const hash = `pbkdf2$${ITERATIONS}$${b64url(salt)}$${b64url(derived)}`;

const sql = `
INSERT INTO users (email, name, password_hash, role)
VALUES ('${email.replace(/'/g, "''")}', '${name.replace(/'/g, "''")}', '${hash}', 'admin')
ON CONFLICT(email) DO UPDATE SET password_hash = excluded.password_hash, name = excluded.name;
`;

const target = remote ? '--remote' : '--local';

console.log(`→ Menulis admin "${email}" ke D1 (${remote ? 'remote' : 'local'})…`);

try {
  // Invoke wrangler's bin directly with an argv array so multi-line SQL never
  // passes through a shell (which would mangle quotes on Windows).
  const wranglerBin = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));
  execFileSync(
    process.execPath,
    [wranglerBin, 'd1', 'execute', dbName, target, '--command', sql],
    { stdio: 'inherit' },
  );
  console.log('\n✔ Admin siap. Login di /admin/login');
  console.log(`   Email    : ${email}`);
  console.log(`   Password : ${'•'.repeat(password.length)}`);
} catch (err) {
  console.error('\n✖ Gagal menulis ke database.');
  console.error('  Pastikan tabel sudah dibuat: npm run db:init');
  process.exit(1);
}
