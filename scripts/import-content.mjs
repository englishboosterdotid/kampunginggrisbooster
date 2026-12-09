#!/usr/bin/env node
/**
 * Pushes hand-written Markdown from `content/posts/<slug>.md` into D1.
 *
 * WHY THIS EXISTS: `POST /api/ai/fill` is the automated path, but it runs through
 * Workers AI and is capped at 10,000 neurons/day for the whole account. Once that
 * is spent, no amount of retrying helps. This script writes the bodies directly,
 * so content can be finished without any AI provider involved.
 *
 * The file format is deliberately plain Markdown with a small frontmatter block,
 * so articles stay editable in any editor and diff cleanly:
 *
 *   ---
 *   title: Judul Artikel
 *   category: Info Kampung Inggris
 *   tags: kampung inggris, pare, kursus
 *   excerpt: Satu-dua kalimat ringkasan.
 *   seo_title: Judul untuk hasil pencarian
 *   seo_description: Deskripsi meta 150-160 karakter.
 *   ---
 *   ## Subjudul
 *   Isi…
 *
 * The slug comes from the filename, and an article is only written if the slug
 * already exists in D1 — this never invents rows.
 *
 * Usage:
 *   node scripts/import-content.mjs --dry-run     # show what would change
 *   node scripts/import-content.mjs               # write to production
 *   node scripts/import-content.mjs --local       # write to local D1
 *   node scripts/import-content.mjs --force       # overwrite existing bodies
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

/* ------------------------------------------------------------------ */
/* Env + CLI                                                           */
/* ------------------------------------------------------------------ */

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

const args = process.argv.slice(2);
const dryRun = args.includes('--dry-run');
const local = args.includes('--local');
const force = args.includes('--force');
const allowInsert = args.includes('--insert');
/*
 * `--only a,b,c` rewrites specific articles that already have a body.
 *
 * This exists because `--force` is the wrong tool for a small correction: it
 * re-imports every file, and every re-import of a non-empty article stamps
 * `updated_at = now`, which is exactly the mass-timestamp bug that made all 34
 * articles claim they were revised on the same day. Editing two files should
 * touch two rows, not all of them.
 */
const onlyArg = args.find((a) => a.startsWith('--only'));
const only = new Set(
  onlyArg
    ? (onlyArg.includes('=')
        ? onlyArg.slice(onlyArg.indexOf('=') + 1)
        : args[args.indexOf(onlyArg) + 1] || ''
      )
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    : [],
);
const dir = join(process.cwd(), 'content', 'posts');

/*
 * Windows + Node 22: `spawn('npx.cmd')` fails with EINVAL unless `shell: true`,
 * but `shell: true` re-splits the SQL argument and mangles quoted values. Running
 * wrangler's JS entry directly through the current Node binary avoids both.
 */
function wrangler(argv) {
  const candidates = [
    join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler-dist.mjs'),
    join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
  ];
  const entry = candidates.find(existsSync);
  if (!entry) throw new Error('wrangler tidak ditemukan di node_modules');
  return execFileSync(process.execPath, [entry, ...argv], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 32 * 1024 * 1024,
  });
}

function query(sql) {
  const out = wrangler([
    'd1',
    'execute',
    'english-booster-db',
    local ? '--local' : '--remote',
    '--command',
    sql,
    '--json',
  ]);
  const start = out.indexOf('[');
  try {
    return JSON.parse(out.slice(start))[0]?.results ?? [];
  } catch {
    console.error('Gagal membaca D1:', out.slice(0, 400));
    process.exit(1);
  }
}

/* ------------------------------------------------------------------ */
/* Markdown + frontmatter parsing                                      */
/* ------------------------------------------------------------------ */

function parseFile(raw, fallbackSlug) {
  const text = raw.replace(/^\uFEFF/, '');
  let meta = {};
  let body = text;

  if (text.startsWith('---')) {
    const end = text.indexOf('\n---', 3);
    if (end !== -1) {
      const block = text.slice(3, end).trim();
      body = text.slice(end + 4);
      for (const line of block.split(/\r?\n/)) {
        const eq = line.indexOf(':');
        if (eq < 1) continue;
        const key = line.slice(0, eq).trim();
        const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
        meta[key] = val;
      }
    }
  }

  return {
    slug: meta.slug || fallbackSlug,
    title: meta.title || '',
    category: meta.category || 'Tips Belajar',
    tags: meta.tags || '',
    excerpt: meta.excerpt || '',
    seo_title: meta.seo_title || meta.title || '',
    seo_description: meta.seo_description || meta.excerpt || '',
    content: body.trim(),
  };
}

/**
 * Counts words in the prose only, so a table row or a code fence cannot inflate
 * the number. Useful as a floor: a "finished" article should not be 50 words.
 */
function wordCount(md) {
  const prose = md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/\|/g, ' ')
    .replace(/[#>*_`\-]+/g, ' ');
  return prose.split(/\s+/).filter((w) => w.length > 1).length;
}

/* ------------------------------------------------------------------ */
/* Main                                                                */
/* ------------------------------------------------------------------ */

if (!existsSync(dir)) {
  console.log('Folder content/posts/ belum ada. Tidak ada yang diimpor.');
  process.exit(0);
}

const files = readdirSync(dir).filter((f) => f.endsWith('.md'));
if (!files.length) {
  console.log('Tidak ada berkas .md di content/posts/.');
  process.exit(0);
}

const existing = new Map(
  query(`SELECT slug, length(trim(content)) AS len FROM posts`).map((r) => [r.slug, r.len]),
);

const rows = [];
const problems = [];
let skipped = 0;

for (const file of files) {
  const fallbackSlug = file.replace(/\.md$/, '');
  const post = parseFile(readFileSync(join(dir, file), 'utf8'), fallbackSlug);

  if (!post.slug || !post.title) {
    problems.push(`${file}: judul/kosong`);
    continue;
  }
  if (!existing.has(post.slug)) {
    if (!allowInsert) {
      problems.push(`${file}: slug "${post.slug}" tidak ada di D1 (pakai --insert untuk membuat baru)`);
      continue;
    }
    const words = wordCount(post.content);
    if (words < 300) {
      problems.push(`${file}: hanya ${words} kata — tidak dibuat`);
      continue;
    }
    problems.push(`${file}: slug baru "${post.slug}" — akan DIBUAT (${words} kata)`);
    rows.push({ ...post, words, firstFill: true, isNew: true });
    continue;
  }
  if (only.size && !only.has(post.slug)) {
    skipped++;
    continue;
  }
  if (!force && !only.has(post.slug) && (existing.get(post.slug) ?? 0) > 0) {
    skipped++;
    continue;
  }

  const words = wordCount(post.content);
  if (words < 300) problems.push(`${file}: hanya ${words} kata`);

  // Decided here, before the UPDATE runs, because after it the row is no longer
  // "empty" and there is no way to tell a first fill from a revision.
  rows.push({ ...post, words, firstFill: (existing.get(post.slug) ?? 0) === 0 });
}

console.log(`\nSumber : ${local ? 'D1 lokal' : 'D1 produksi'}`);
console.log(`Berkas : ${files.length}   ditulis: ${rows.length}   dilewati: ${skipped}`);
if (problems.length) {
  console.log(`Perhatian (${problems.length}):`);
  for (const p of problems.slice(0, 15)) console.log(`  • ${p}`);
}

if (!rows.length) {
  console.log('\nTidak ada yang perlu ditulis.\n');
  process.exit(0);
}

if (dryRun) {
  console.log('\n[dry-run] yang akan ditulis:');
  for (const r of rows) console.log(`  ${String(r.words).padStart(4)} kata  ${r.slug}`);
  console.log('');
  process.exit(0);
}

/*
 * Send in small batches.
 *
 * D1 rejects a single statement over ~100 KB with SQLITE_TOOBIG. Nineteen
 * articles at ~700 words each blow past that in one INSERT, so the rows are
 * chunked. Six at a time keeps each statement well under the limit and still
 * means only a handful of round-trips.
 */
const BATCH = 6;
const batches = [];
for (let i = 0; i < rows.length; i += BATCH) {
  batches.push(rows.slice(i, i + BATCH));
}

const q = (v) => `'${String(v ?? '').replace(/'/g, "''")}'`;

let written = 0;

for (const [bi, batch] of batches.entries()) {
  /*
   * `updated_at` MUST NOT be "now" for a first fill.
   *
   * Writing the body of an article for the first time is its *publication*, not a
   * revision, so its timestamp belongs at `published_at`. Using `now` here was a
   * real bug: every bulk-filled article claimed `updated_at` = import day, so the
   * sitemap emitted the same `<lastmod>` for 34 URLs at once and every JSON-LD
   * `dateModified` matched too. Google reads a mass of identical, brand-new
   * lastmod values as auto-generated churn and stops trusting the field, which
   * costs more than the freshness it was supposed to buy.
   *
   * A genuine edit — the article already had a body — still gets `now`, because
   * that is the one case where the timestamp carries true information.
   */
  const values = batch
    .map(
      (r) => `(
      ${q(r.slug)}, ${q(r.title)}, ${q(r.excerpt)}, ${q(r.content)},
      ${q(r.category)}, ${q(r.tags)}, ${q(r.seo_title)}, ${q(r.seo_description)},
      'published', datetime('now'), datetime('now')
    )`,
    )
    .join(',\n');
  /*
   * `updated_at` is decided inside DO UPDATE, not in VALUES.
   *
   * Two reasons. A `VALUES` clause cannot reference the table's own columns, so
   * `COALESCE(published_at, …)` there fails with "no such column". And the
   * condition that matters — "did this article already have a body?" — can only
   * be answered by looking at the EXISTING row, which in a DO UPDATE clause is
   * exactly what an unqualified column name refers to.
   *
   * First fill  → updated_at = published_at (filling a body IS the publication)
   * Real edit   → updated_at = now
   *
   * Writing `now` on a first fill made 30+ articles claim they were revised on
   * import day; the sitemap then emitted one identical `<lastmod>` for all of
   * them and every JSON-LD block got the same `dateModified`. Search engines read
   * that as auto-generated churn and stop trusting the field site-wide, which
   * costs more than the freshness it appears to buy.
   */
  const sql = `
INSERT INTO posts (slug, title, excerpt, content, category, tags, seo_title, seo_description, status, published_at, updated_at)
VALUES ${values}
ON CONFLICT(slug) DO UPDATE SET
  content         = excluded.content,
  excerpt         = excluded.excerpt,
  tags            = excluded.tags,
  seo_title       = excluded.seo_title,
  seo_description = excluded.seo_description,
  updated_at      = CASE
    WHEN length(trim(posts.content)) = 0
      THEN COALESCE(posts.published_at, posts.created_at, datetime('now'))
    ELSE datetime('now')
  END;
`;

  /*
   * `--command` mangles multi-line SQL: the shell-facing path collapses newlines
   * and the statement arrives broken. Writing a temp file and using `--file` is
   * the only reliable way to send a large statement. The trade-off is that
   * `--file` returns no result rows, so verification runs separately below.
   */
  const tmp = join(tmpdir(), `eb-import-${Date.now()}-${bi}.sql`);
  writeFileSync(tmp, sql, 'utf8');

  try {
    wrangler(['d1', 'execute', 'english-booster-db', local ? '--local' : '--remote', '--file', tmp]);
    written += batch.length;
    console.log(`  batch ${bi + 1}/${batches.length} ✓ (${batch.length} artikel)`);
  } finally {
    try {
      unlinkSync(tmp);
    } catch {
      /* temp file cleanup is best-effort */
    }
  }
}

// Verify with single-line COUNT queries: `--file` reports no rows, so this is the
// only way to prove the bodies actually landed.
const slugs = rows.map((r) => q(r.slug)).join(', ');
const check = query(
  `SELECT COUNT(*) AS n FROM posts WHERE length(trim(content)) > 0 AND slug IN (${slugs})`,
);
const filled = check[0]?.n ?? 0;
const remaining = query(
  `SELECT COUNT(*) AS n FROM posts WHERE length(trim(content)) = 0`,
);

console.log(`\n──────────── ringkasan ────────────`);
console.log(`  ditulis        : ${rows.length}`);
console.log(`  terverifikasi  : ${filled}`);
console.log(`  masih kosong   : ${remaining[0]?.n ?? '?'}`);
console.log('');
