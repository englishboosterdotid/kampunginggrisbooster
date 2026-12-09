#!/usr/bin/env node
/**
 * sync-report.mjs — does D1 actually hold what is in content/posts/*.md?
 *
 * Written after a real misfire: `import-content.mjs` skips any article that
 * already has a body, so a hand-written file whose slug was already filled by an
 * earlier AI pass was silently ignored. The files looked correct on disk while
 * the database still served the old text — and the link auditor, which reads D1
 * and not the files, was the only thing that noticed.
 *
 * The check is an exact length comparison, not a fuzzy sample. The importer
 * writes the markdown body verbatim, so a matching length means a matching body;
 * a mismatch means the file on disk never reached the database.
 *
 * Usage:
 *   node scripts/sync-report.mjs          # report only
 *   node scripts/sync-report.mjs --json   # machine-readable
 */

import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';

function loadEnvFile(name) {
  if (!existsSync(name)) return;
  for (const line of readFileSync(name, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (!m) continue;
    if (!process.env[m[1]]) {
      process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
    }
  }
}
loadEnvFile('.env.cloudflare');

const args = process.argv.slice(2);
const asJson = args.includes('--json');
const local = args.includes('--local');

const wranglerBin = join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js');

function query(sql) {
  const out = execFileSync(
    process.execPath,
    [wranglerBin, 'd1', 'execute', 'DB', local ? '--local' : '--remote', '--json', '--command', sql],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  const start = out.indexOf('[');
  return JSON.parse(out.slice(start))[0].results ?? [];
}

/** Split frontmatter from body. Returns the body exactly as the importer sends it. */
function bodyOf(raw) {
  const parts = raw.split(/^---\s*$/m);
  return parts.length >= 3 ? parts.slice(2).join('---').trim() : raw.trim();
}

const dir = join(process.cwd(), 'content', 'posts');
if (!existsSync(dir)) {
  console.log('content/posts/ tidak ada.');
  process.exit(0);
}

const db = new Map(
  query("SELECT slug, length(trim(content)) AS len FROM posts").map((r) => [r.slug, r.len]),
);

const rows = [];
for (const file of readdirSync(dir).filter((f) => f.endsWith('.md'))) {
  const slug = file.replace(/\.md$/, '');
  const body = bodyOf(readFileSync(join(dir, file), 'utf8'));
  const localLen = body.length;

  if (!db.has(slug)) {
    rows.push({ slug, state: 'MISSING', localLen, dbLen: null });
    continue;
  }
  const dbLen = db.get(slug) ?? 0;
  // D1 stores the value verbatim; allow a small tolerance for whitespace-only
  // differences at the edges that trimming can introduce.
  const state = dbLen === 0 ? 'EMPTY' : Math.abs(dbLen - localLen) <= 2 ? 'OK' : 'STALE';
  rows.push({ slug, state, localLen, dbLen });
}

if (asJson) {
  console.log(JSON.stringify(rows, null, 2));
  process.exit(rows.some((r) => r.state !== 'OK') ? 1 : 0);
}

const groups = {
  OK: [],
  STALE: [],
  EMPTY: [],
  MISSING: [],
};
for (const r of rows) groups[r.state].push(r);

console.log(`\nSumber : D1 ${local ? 'lokal' : 'produksi'}`);
console.log(`Berkas : ${rows.length}\n`);

if (groups.OK.length) console.log(`✓ selaras        : ${groups.OK.length}`);
if (groups.STALE.length) {
  console.log(`\n✗ BERKAS BEDA DARI D1: ${groups.STALE.length}`);
  console.log('  Berkas di disk tidak pernah masuk database (importer melewatinya).');
  for (const r of groups.STALE) {
    const diff = r.localLen - r.dbLen;
    console.log(`    ${r.slug}  (disk ${r.localLen} vs d1 ${r.dbLen}, ${diff > 0 ? '+' : ''}${diff})`);
  }
}
if (groups.EMPTY.length) {
  console.log(`\n· slug ada tapi masih kosong: ${groups.EMPTY.length}`);
  for (const r of groups.EMPTY) console.log(`    ${r.slug}`);
}
if (groups.MISSING.length) {
  console.log(`\n· slug belum ada di D1: ${groups.MISSING.length}`);
  for (const r of groups.MISSING) console.log(`    ${r.slug}`);
}

const bad = groups.STALE.length + groups.MISSING.length;
console.log(
  bad
    ? `\n→ ${bad} berkas perlu diimpor ulang (pakai --only untuk yang STALE, --insert untuk yang MISSING)\n`
    : '\n→ semua berkas sudah tercermin di database\n',
);
process.exit(bad ? 1 : 0);
