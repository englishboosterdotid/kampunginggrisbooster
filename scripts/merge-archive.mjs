#!/usr/bin/env node
/**
 * merge-archive.mjs — retires consolidated articles, reversibly.
 *
 * WHY EMPTY THE BODY RATHER THAN JUST ADD A 301:
 *
 * Every public query on this site already carries `length(trim(content)) > 0`
 * (sitemap, blog index, related posts, category counts). That single invariant is
 * what keeps bodyless articles invisible. Emptying a merged article's body makes
 * it vanish from all of those at once — no code changes, no new "is it redirected?"
 * check to remember in five different places.
 *
 * Keeping the body instead would mean teaching the sitemap, the blog index, the
 * related-posts query and the category counts to each skip redirected slugs. Five
 * places to forget, for no benefit: the content is preserved in `content/archive/`
 * and can be restored by this same script.
 *
 * The 301 itself comes from `src/lib/redirects.ts`, which the middleware applies
 * before rendering — so the URL still resolves, just to the canonical article.
 *
 * Usage:
 *   node scripts/merge-archive.mjs --dry-run
 *   node scripts/merge-archive.mjs --apply
 *   node scripts/merge-archive.mjs --restore      # put bodies back from archive
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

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
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvFile('.env.cloudflare');

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const restore = args.includes('--restore');

const wranglerBin = [
  join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler-dist.mjs'),
  join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
].find(existsSync);

function query(sql) {
  const out = execFileSync(
    process.execPath,
    [wranglerBin, 'd1', 'execute', 'english-booster-db', '--remote', '--command', sql, '--json'],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 },
  );
  return JSON.parse(out.slice(out.indexOf('[')))[0]?.results ?? [];
}

const archiveDir = join(process.cwd(), 'content', 'archive');
if (!existsSync(archiveDir)) {
  console.error('content/archive/ tidak ada — tidak ada yang bisa dikerjakan.');
  process.exit(1);
}

/** Split frontmatter from body; returns the body the archive holds. */
function bodyOf(raw) {
  const parts = raw.split(/^---\s*$/m);
  return parts.length >= 3 ? parts.slice(2).join('---').trim() : raw.trim();
}

const archived = readdirSync(archiveDir)
  .filter((f) => f.endsWith('.md'))
  .map((f) => ({ slug: f.replace(/\.md$/, ''), body: bodyOf(readFileSync(join(archiveDir, f), 'utf8')) }));

const q = (v) => `'${String(v ?? '').replace(/'/g, "''")}'`;

if (restore) {
  console.log(`\nMemulihkan ${archived.length} artikel dari arsip…`);
  const sql = archived
    .map((a) => `UPDATE posts SET content = ${q(a.body)} WHERE slug = ${q(a.slug)};`)
    .join('\n');
  const tmp = join(tmpdir(), `eb-restore-${Date.now()}.sql`);
  writeFileSync(tmp, sql, 'utf8');
  try {
    execFileSync(
      process.execPath,
      [wranglerBin, 'd1', 'execute', 'english-booster-db', '--remote', '--file', tmp],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 },
    );
  } finally {
    try {
      unlinkSync(tmp);
    } catch {
      /* best-effort */
    }
  }
  const back = query(
    `SELECT COUNT(*) AS n FROM posts WHERE length(trim(content)) > 0 AND slug IN (${archived
      .map((a) => q(a.slug))
      .join(',')})`,
  )[0]?.n;
  console.log(`✓ dipulihkan: ${back} / ${archived.length}\n`);
  console.log('Catatan: isi redirects.ts masih mengalihkan slug ini. Jalankan');
  console.log('`npm run redirects:build` setelah menghapus entri MERGE_WITH_BODY.\n');
  process.exit(0);
}

const current = new Map(
  query(
    `SELECT slug, length(trim(coalesce(content,''))) AS len FROM posts WHERE slug IN (${archived
      .map((a) => q(a.slug))
      .join(',')})`,
  ).map((r) => [r.slug, Number(r.len)]),
);

console.log(`\nSumber   : D1 produksi`);
console.log(`Arsip    : ${archived.length} berkas\n`);

let todo = 0;
for (const a of archived) {
  const len = current.get(a.slug);
  if (len === undefined) {
    console.log(`  ? tidak ada di D1: ${a.slug}`);
    continue;
  }
  if (len === 0) {
    console.log(`  · sudah kosong : ${a.slug}`);
    continue;
  }
  console.log(`  - ${String(len).padStart(5)} char → kosong  ${a.slug}`);
  todo++;
}

if (!apply) {
  console.log(`\n[dry-run] ${todo} artikel akan dikosongkan. Pakai --apply.\n`);
  process.exit(0);
}
if (!todo) {
  console.log('\nTidak ada yang perlu dikosongkan.\n');
  process.exit(0);
}

/*
 * Emptied in one statement per slug, sent as a file.
 *
 * `updated_at` is set to the article's own `published_at` at the same time: the
 * article is being retired, not revised, and leaving a "modified today" stamp on
 * a URL that now redirects would be a false freshness signal.
 */
const sql = archived
  .filter((a) => (current.get(a.slug) ?? 0) > 0)
  .map(
    (a) =>
      `UPDATE posts SET content = '', updated_at = COALESCE(published_at, created_at, updated_at) WHERE slug = ${q(a.slug)};`,
  )
  .join('\n');

const tmp = join(tmpdir(), `eb-merge-${Date.now()}.sql`);
writeFileSync(tmp, sql, 'utf8');
try {
  execFileSync(
    process.execPath,
    [wranglerBin, 'd1', 'execute', 'english-booster-db', '--remote', '--file', tmp],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 },
  );
} finally {
  try {
    unlinkSync(tmp);
  } catch {
    /* best-effort */
  }
}

const left = query(
  `SELECT COUNT(*) AS n FROM posts WHERE length(trim(content)) > 0 AND slug IN (${archived
    .map((a) => q(a.slug))
    .join(',')})`,
)[0]?.n;

console.log(`\n✓ ${todo} artikel dikosongkan.`);
console.log(`  Masih berisi di antara kandidat: ${left}`);
console.log(`  Untuk memulihkan: node scripts/merge-archive.mjs --restore\n`);
