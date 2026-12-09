#!/usr/bin/env node
/**
 * link-orphans.mjs — gives dead-end articles an outbound path.
 *
 * PROBLEM: 28 articles carry a body but contain zero internal links. They are
 * AI-generated filler from the old site, and they are not worth deleting (each
 * one may hold a little indexing history), but as they stand they are dead ends:
 * a reader who lands on one has nowhere to go except the menu, and the page
 * passes no internal PageRank onward.
 *
 * FIX: append a short "Baca juga" navigation block pointing at the hand-written
 * articles that actually cover the topic. This is deliberately NOT a content
 * rewrite — the block is navigation, labelled as such, so it is honest about
 * what it is and cheap to review.
 *
 * WHY A SCRIPT AND NOT THE IMPORTER: these articles have no `content/posts/*.md`
 * source, so `import-content.mjs` cannot reach them. They exist only in D1.
 *
 * WHY `updated_at` IS NOT TOUCHED: appending a navigation block is a structural
 * edit, not a revision of the article's substance. Bumping `updated_at` on 28
 * rows in one statement would stamp them all with the same second — precisely
 * the mass-timestamp signal that `check-dates.mjs` exists to catch. The article's
 * `published_at` and `updated_at` stay as they are, because as far as search
 * engines are concerned the article has not changed.
 *
 * Usage:
 *   node scripts/link-orphans.mjs            # dry-run, prints the plan
 *   node scripts/link-orphans.mjs --write
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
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

const write = process.argv.includes('--write');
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

/*
 * Rule table. First match wins, tested against the title.
 *
 * Each entry lists the destinations that genuinely cover the topic. They are
 * hand-picked rather than computed: a wrong "related" link is worse than no link,
 * because it teaches a crawler that the two pages are about the same thing when
 * they are not.
 */
const RULES = [
  {
    match: /beasiswa/i,
    targets: [
      ['panduan-ielts-untuk-pemula', 'Panduan IELTS untuk Pemula'],
      ['persiapkan-diri-anda-untuk-ielts-atau-toefl-dengan-kursus-di-kampung-inggris-par', 'Persiapan IELTS dan TOEFL di Pare'],
      ['kosakata-yang-sering-muncul-di-toefl', 'Kosakata yang Sering Muncul di TOEFL'],
    ],
  },
  {
    match: /olahraga|atlet|menonton siaran/i,
    targets: [
      ['meningkatkan-kemampuan-bahasa-inggris-melalui-olahraga', 'Meningkatkan Bahasa Inggris Melalui Olahraga'],
      ['cara-meningkatkan-speaking-tanpa-partner', 'Cara Meningkatkan Speaking Tanpa Partner'],
      ['bergabung-dengan-komunitas-kampung-inggris-pare-praktik-bahasa-inggris-setiap-ha', 'Bergabung dengan Komunitas Kampung Inggris'],
    ],
  },
  {
    match: /percakapan|speaking|percaya diri|berbicara/i,
    targets: [
      ['menguasai-speaking-di-kampung-inggris-pare-strategi-efektif-untuk-meningkatkan-k', 'Strategi Menguasai Speaking'],
      ['program-intensive-di-kampung-inggris-pare-solusi-cepat-untuk-menguasai-bahasa-in', 'Program Intensive di Pare'],
      ['cara-memilih-kursus-di-kampung-inggris-pare-yang-tepat-sesuai-kebutuhan-anda', 'Cara Memilih Kursus yang Tepat'],
    ],
  },
  {
    match: /booster|karir|karier|sistem|pembelajaran/i,
    targets: [
      ['mengenal-sistem-belajar-di-kampung-inggris-pare-yang-membuat-anda-cepat-fasih', 'Mengenal Sistem Belajar di Pare'],
      ['panduan-lengkap-mengenal-kampung-inggris-pare-untuk-pemula', 'Panduan Lengkap untuk Pemula'],
      ['berapa-biaya-belajar-di-kampung-inggris-pare-simak-rinciannya-di-sini', 'Rincian Biaya Belajar di Pare'],
    ],
  },
  {
    match: /.*/,
    targets: [
      ['panduan-lengkap-mengenal-kampung-inggris-pare-untuk-pemula', 'Panduan Lengkap Mengenal Kampung Inggris Pare'],
      ['mengenal-program-kursus-yang-ditawarkan-di-kampung-inggris-pare', 'Program Kursus yang Ditawarkan'],
      ['cara-memilih-kursus-di-kampung-inggris-pare-yang-tepat-sesuai-kebutuhan-anda', 'Cara Memilih Kursus yang Tepat'],
    ],
  },
];

const MARKER = '## Baca juga';

/* Only articles with a body and no internal links at all. */
const rows = query(
  `SELECT slug, title, content FROM posts
   WHERE status = 'published'
     AND length(trim(content)) > 0
     AND instr(content, '/blog/') = 0
     AND instr(content, '${MARKER}') = 0
   ORDER BY slug`,
);

if (!rows.length) {
  console.log('\nTidak ada artikel tanpa tautan keluar. Selesai.\n');
  process.exit(0);
}

const filled = new Set(
  query(`SELECT slug FROM posts WHERE status = 'published' AND length(trim(content)) > 0`).map(
    (r) => r.slug,
  ),
);

const plan = [];
for (const row of rows) {
  const rule = RULES.find((r) => r.match.test(row.title));
  // Never link to itself, and never to an empty article (that would be a 404).
  const targets = rule.targets.filter(([slug]) => slug !== row.slug && filled.has(slug));
  if (!targets.length) continue;

  const block = [
    '',
    MARKER,
    '',
    'Artikel lain yang membahas topik ini secara lebih mendalam:',
    '',
    ...targets.map(([slug, label]) => `- [${label}](/blog/${slug})`),
    '',
  ].join('\n');

  plan.push({ slug: row.slug, content: `${row.content.trimEnd()}\n${block}`, targets: targets.length });
}

console.log(`\nSumber        : D1 produksi`);
console.log(`Artikel tanpa tautan : ${rows.length}`);
console.log(`Akan ditambahi blok  : ${plan.length}\n`);
for (const p of plan) console.log(`  +${p.targets} tautan  ${p.slug}`);

if (!write) {
  console.log('\n[dry-run] tidak menulis. Pakai --write untuk menerapkan.\n');
  process.exit(0);
}

/*
 * Sent as one file, not as 28 `--command` calls.
 *
 * `--command` mangles multi-line SQL (the shell-facing path collapses newlines),
 * and article bodies are full of apostrophes and newlines. A temp file is the
 * only reliable transport for this much text.
 */
const sql = plan
  .map(
    (p) =>
      `UPDATE posts SET content = '${p.content.replace(/'/g, "''")}' WHERE slug = '${p.slug.replace(/'/g, "''")}';`,
  )
  .join('\n');

const tmp = join(tmpdir(), `eb-link-orphans-${Date.now()}.sql`);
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
    /* best-effort cleanup */
  }
}

const after = query(
  `SELECT COUNT(*) AS n FROM posts
   WHERE status = 'published' AND length(trim(content)) > 0 AND instr(content, '/blog/') = 0`,
)[0]?.n ?? 0;

console.log(`\n✓ ${plan.length} artikel diperbarui.`);
console.log(`  Masih tanpa tautan keluar: ${after}\n`);
