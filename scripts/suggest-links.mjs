#!/usr/bin/env node
/**
 * suggest-links.mjs — maps relevant internal-link pairs across published articles.
 *
 * WHY: the editor team needs to link new articles to older, less-read ones, but
 * "which articles are related" was being decided by memory. This reads the live
 * content, scores topic overlap, skips links that already exist, and favours
 * articles with few readers so link equity spreads to the quiet ones.
 *
 * Output: docs/internal-link-map.md (human) and docs/internal-link-map.csv (sheet).
 *
 * The script never edits article bodies. It only suggests — an editor still decides
 * whether a suggested link reads naturally in that paragraph.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/* ---------------------------------------------------------------- env */
function loadEnvFile(name) {
  if (!existsSync(name)) return;
  for (const line of readFileSync(name, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnvFile('.env.cloudflare');

const root = process.cwd();
const d1Args = [
  'node_modules/wrangler/bin/wrangler.js',
  'd1',
  'execute',
  'english-booster-db',
  '--remote',
  '--json',
  '--command',
  `SELECT slug, title, category, tags, excerpt, published_at, views, content
     FROM posts
    WHERE status = 'published' AND noindex = 0 AND length(trim(content)) > 0`,
];

const out = execFileSync(process.execPath, d1Args, {
  encoding: 'utf8',
  env: process.env,
  maxBuffer: 128 * 1024 * 1024,
});
const posts = JSON.parse(out.slice(out.indexOf('[')))[0].results;

/*
 * `posts.views` was reset to 0 on 2026-12-06 when the old counter was found to
 * include bots and refreshes. Ranking by it now would be meaningless — every
 * article is 0. The old per-article numbers were archived in `settings` before the
 * reset; they are imperfect but still useful as a *relative* signal of which
 * articles have historically been quiet. Use them, and say so in the report.
 */
const legacyOut = execFileSync(
  process.execPath,
  [
    'node_modules/wrangler/bin/wrangler.js',
    'd1',
    'execute',
    'english-booster-db',
    '--remote',
    '--json',
    '--command',
    `SELECT value FROM settings WHERE key = 'legacy_views_snapshot'`,
  ],
  { encoding: 'utf8', env: process.env, maxBuffer: 8 * 1024 * 1024 },
);
const legacyRows = JSON.parse(legacyOut.slice(legacyOut.indexOf('[')))[0].results;
const legacyViews = legacyRows.length ? JSON.parse(legacyRows[0].value) : {};
for (const p of posts) p.legacyViews = legacyViews[p.slug] ?? 0;

/* ------------------------------------------------------------ scoring */
const STOP = new Set(
  `yang dan dari untuk dengan pada di ke dari ini itu atau adalah juga bisa kamu anda kita
   mereka ada akan sudah ketika supaya agar karena sebagai oleh serta lebih paling sangat
   cara tips panduan lengkap materi belajar kursus english inggris booster kampung pare
   tahun bulan hari baru semua tentang antara dalam lebih seperti hanya setelah sebelum
   khi yang mana dalam agar lalu maka jadi terus masih saja tidak belum sudah akan`
    .split(/\s+/)
    .filter(Boolean),
);

const tokens = (s, weight = 1) => {
  const m = new Map();
  for (const raw of String(s ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)) {
    if (raw.length < 3 || STOP.has(raw)) continue;
    m.set(raw, (m.get(raw) ?? 0) + weight);
  }
  return m;
};

const profile = (p) => {
  const combined = tokens(p.title, 4);
  const add = (m) => {
    for (const [k, v] of m) combined.set(k, (combined.get(k) ?? 0) + v);
  };
  add(tokens(p.tags, 3));
  add(tokens(p.category, 2));
  add(tokens(p.excerpt, 1));

  /* Headings carry the article's actual argument, unlike the intro boilerplate. */
  const heads = (p.content.match(/^#{2,3}\s+.+$/gm) ?? []).join(' ');
  add(tokens(heads, 2));
  return combined;
};

const similarity = (a, b) => {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const [k, v] of a) {
    na += v * v;
    if (b.has(k)) dot += v * b.get(k);
  }
  for (const v of b.values()) nb += v * v;
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
};

/* `/program` (the catalogue) is a valid target on its own — the five links just
 * added point there, and an earlier regex that required a trailing slug made the
 * report claim the gap was still 49-1 when it was actually 49-6. */
const existingLinks = (content) =>
  new Set(
    [...content.matchAll(/\]\((\/blog\/[a-z0-9-]+|\/program(?:\/[a-z0-9-]+)?)\)/g)].map((m) => m[1]),
  );

const bySlug = new Map(posts.map((p) => [p.slug, p]));
const maxViews = Math.max(1, ...posts.map((p) => p.legacyViews || 0));

/* Inbound counts from what the articles already link today. */
const inbound = new Map(posts.map((p) => [p.slug, 0]));
for (const p of posts) {
  for (const href of existingLinks(p.content)) {
    const target = href.replace(/^\/blog\//, '');
    if (inbound.has(target)) inbound.set(target, inbound.get(target) + 1);
  }
}

const profiles = new Map(posts.map((p) => [p.slug, profile(p)]));
const suggestions = new Map();

for (const p of posts) {
  const linked = existingLinks(p.content);
  const mine = profiles.get(p.slug);

  const ranked = posts
    .filter((q) => q.slug !== p.slug)
    .map((q) => {
      let score = similarity(mine, profiles.get(q.slug));
      if (q.category === p.category) score *= 1.12;
      /* Quiet articles get a modest boost — the goal is to spread readers. */
      score *= 1 + ((maxViews - (q.legacyViews || 0)) / maxViews) * 0.18;
      return { post: q, score };
    })
    .filter((x) => x.score >= 0.12)
    .filter((x) => !linked.has(`/blog/${x.post.slug}`))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  suggestions.set(p.slug, ranked);
}

/* -------------------------------------------------- program link gaps */

/*
 * The article bodies linked only to other articles: 185 blog links vs 1 program
 * link across 49 articles. That is the biggest internal-linking gap on the site —
 * readers who finish an article were never offered the course that follows from
 * what they just read.
 *
 * Program profiles are parsed from src/data/programs.ts so the mapping follows the
 * real catalogue instead of a hand-maintained keyword list that would drift.
 */
/* Normalise line endings first — this repo has CRLF files and the block splitter
 * needs a consistent newline. */
const programSource = readFileSync(join(root, 'src', 'data', 'programs.ts'), 'utf8').replace(/\r\n/g, '\n');
const programBlocks = programSource.split(/\n  \{\n/).slice(1);
const programs = [];
for (const block of programBlocks) {
  const slug = block.match(/slug:\s*'([^']+)'/)?.[1];
  const name = block.match(/name:\s*'([^']+)'/)?.[1];
  const tagline = block.match(/tagline:\s*'([^']+)'/)?.[1];
  const description = block.match(/description:\s*\n?\s*'([^']*)'/)?.[1];
  if (!slug || !name) continue;
  const p = tokens(`${slug.replace(/-/g, ' ')} ${name}`, 4);
  for (const [k, v] of tokens(tagline ?? '', 2)) p.set(k, (p.get(k) ?? 0) + v);
  for (const [k, v] of tokens(description ?? '', 1)) p.set(k, (p.get(k) ?? 0) + v);
  programs.push({ slug, name, tagline: tagline ?? '', profile: p });
}

/* Editor decision: the three 2025 scholarship articles are expired and must not
 * be used to funnel readers into a programme. */
const EXPIRED = new Set([
  'beasiswa-lpdp-rp2-triliun-daftar-sekarang',
  'daftar-beasiswa-van-deventer-maas-sebelum-10-maret',
  'beasiswa-s2-rusia-2025-di-mgimo-tanpa-biaya',
]);

const programSuggestions = new Map();
for (const p of posts) {
  const linked = existingLinks(p.content);
  const mine = profiles.get(p.slug);
  const skip = EXPIRED.has(p.slug);

  let ranked = programs
    .filter((prog) => !linked.has(`/program/${prog.slug}`))
    .map((prog) => ({ prog, score: similarity(mine, prog.profile) }))
    .filter((x) => x.score >= 0.11)
    .sort((a, b) => b.score - a.score)
    .slice(0, 1);

  /*
   * Many articles are general interest ("Info Kampung Inggris", "Tips Belajar")
   * and genuinely match no single course — forcing IELTS onto an article about
   * vocabulary would be worse than nothing. Those can still link to the course
   * catalogue, which is relevant to every reader still deciding what to study.
   */
  const GENERAL = new Set(['Info Kampung Inggris', 'Tips Belajar', 'Kosakata', 'Speaking', 'Grammar', 'Listening']);
  if (!ranked.length && !skip && GENERAL.has(p.category) && !linked.has('/program')) {
    ranked = [
      {
        prog: { slug: '', name: 'Daftar Program', tagline: '' },
        score: 0,
        general: true,
      },
    ];
  }

  programSuggestions.set(p.slug, { skip, ranked });
}

/* ------------------------------------------------------------- output */
const fmtDate = (s) => (s ? s.slice(0, 10) : '—');
const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\r?\n/g, ' ');

const md = [];
md.push('# Peta tautan internal — artikel aktif');
md.push('');
md.push(
  `Dihasilkan ${new Date().toISOString().slice(0, 19).replace('T', ' ')} UTC dari ${posts.length} artikel aktif. ` +
    'Diperbarui dengan `npm run links:suggest`.',
);
md.push('');
md.push(
  '**Cara baca:** setiap baris adalah artikel sumber. Kolom "Saran tautan" berisi artikel tujuan yang paling relevan ' +
    'dan belum ditautkan. Gunakan judul tujuan sebagai anchor text, lalu sisipkan di paragraf yang benar-benar membahas topik itu — ' +
    'jangan ditaruh mentah-mentah di daftar tautan.',
);
md.push('');
md.push('Dua aturan dari hasil audit konten: tiap artikel sebaiknya punya **2–8 tautan keluar**, dan tidak ada artikel yatim. ' +
  'Saran di bawah sudah menghindari tautan yang ada sekarang, jadi aman untuk ditambah.');
md.push('');

md.push('## 1. Artikel yang paling perlu tautan masuk');
md.push('');
md.push(
  'Diurutkan dari pembaca terendah. "Masuk" = jumlah artikel lain yang sudah menautkannya hari ini. ' +
    '**"Pembaca lama"** memakai angka arsip sebelum 6 Des 2026 — penghitung sekarang direset ke 0 dan belum punya data. ' +
    'Angka lamanya menghitung bot dan refresh, jadi pakai sebagai perbandingan antar artikel, bukan jumlah pembaca absolut.',
);
md.push('');
md.push('| Artikel | Kategori | Diterbitkan | Pembaca lama (arsip) | Tautan masuk |');
md.push('|---|---|---|---:|---:|');
const needy = [...posts].sort((a, b) => (a.legacyViews || 0) - (b.legacyViews || 0)).slice(0, 15);
for (const p of needy) {
  md.push(
    `| [${esc(p.title)}](/blog/${p.slug}) | ${esc(p.category)} | ${fmtDate(p.published_at)} | ${p.legacyViews || 0} | ${inbound.get(p.slug) || 0} |`,
  );
}
md.push('');

md.push('## 2. Saran tautan per artikel');
md.push('');
md.push('| Artikel sumber | Sudah | Saran tautan (anchor text → tujuan) |');
md.push('|---|---:|---|');
for (const p of [...posts].sort((a, b) => fmtDate(b.published_at).localeCompare(fmtDate(a.published_at)))) {
  const sugs = suggestions.get(p.slug);
  const text = sugs.length
    ? sugs
        .map(
          ({ post: q, score }) =>
            `[${esc(q.title)}](/blog/${q.slug}) <sub>skor ${score.toFixed(2)}</sub>`,
        )
        .join('<br>')
    : '<sub>tidak ada pasangan relevan yang belum ditautkan</sub>';
  const linkedCount = [...existingLinks(p.content)].filter((h) => h.startsWith('/blog/')).length;
  md.push(`| [${esc(p.title)}](/blog/${p.slug}) | ${linkedCount} | ${text} |`);
}
md.push('');
md.push('## 3. Tautan ke halaman program — celah terbesar');
md.push('');
const withProgram = posts.filter((p) =>
  [...existingLinks(p.content)].some((h) => h === '/program' || h.startsWith('/program/')),
).length;
md.push(
  `Dari ${posts.length} artikel aktif, hanya **${withProgram}** yang menautkan ke halaman program dari dalam isi. ` +
    'Artikel lain mengakhiri pembahasan tanpa menawarkan jalur lanjut yang paling relevan. ' +
    'Bagian ini memberi satu program yang paling cocok untuk setiap artikel, lengkap dengan kalimat siap pakai.',
);
md.push('');
md.push('| Artikel | Program yang disarankan | Kalimat siap pakai |');
md.push('|---|---|---|');
for (const p of [...posts].sort((a, b) => fmtDate(b.published_at).localeCompare(fmtDate(a.published_at)))) {
  const { skip, ranked } = programSuggestions.get(p.slug);
  if (skip) {
    md.push(`| [${esc(p.title)}](/blog/${p.slug}) | — | <sub>dilewati: artikel beasiswa 2025 sudah kedaluwarsa</sub> |`);
    continue;
  }
  if (!ranked.length) {
    const already = [...existingLinks(p.content)].some((h) => h.startsWith('/program/'));
    const note = already
      ? 'sudah punya tautan program di isi — tidak perlu ditambah'
      : 'tidak ada program yang cukup relevan';
    md.push(`| [${esc(p.title)}](/blog/${p.slug}) | — | <sub>${note}</sub> |`);
    continue;
  }
  const { prog, score, general } = ranked[0];
  const href = general ? '/program' : `/program/${prog.slug}`;
  const tagline = prog.tagline.replace(/\.$/, '').toLowerCase();
  const sentence = general
    ? `Belum yakin kelas mana yang cocok? Lihat [daftar program English Booster](/program) untuk membandingkan target dan durasi tiap kelas.`
    : `Untuk mendalami topik ini secara terstruktur, lihat [${esc(prog.name)}](${href})${tagline ? ` — ${esc(tagline)}` : ''}.`;
  md.push(
    `| [${esc(p.title)}](/blog/${p.slug}) | [${esc(prog.name)}](${href}) <sub>${general ? 'katalog umum' : score.toFixed(2)}</sub> | ${esc(sentence)} |`,
  );
}
md.push('');

md.push('## 4. Cara kerja skor');
md.push('');
md.push(
  'Kesamaan dihitung dari judul (bobot 4), tag (3), kategori (2), ringkasan (1), dan judul bagian isi (2), ' +
    'memakai cosine similarity pada token yang sudah dibersihkan dari kata umum. Kategori sama mendapat faktor 1,12. ' +
    'Artikel dengan pembaca lebih sedikit mendapat dorongan hingga 18% supaya tautan baru tidak selalu mengarah ke artikel yang sudah ramai. ' +
    'Tautan yang sudah ada tidak disarankan ulang.',
);
md.push('');
md.push(
  'Catatan: skor hanya pembantu. Kalau sebuah saran terasa dipaksakan di paragrafnya, lewati — ' +
    'tautan yang tidak relevan lebih buruk daripada tidak ada tautan.',
);
md.push('');

writeFileSync(join(root, 'docs', 'internal-link-map.md'), md.join('\n'), 'utf8');

/* Spreadsheet version for the editor team. */
const csv = [
  ['jenis', 'artikel_sumber', 'slug_sumber', 'saran_judul', 'saran_slug', 'skor', 'pembaca_lama_arsip_tujuan'],
];
for (const p of posts) {
  for (const { post: q, score } of suggestions.get(p.slug)) {
    csv.push(['artikel', p.title, p.slug, q.title, q.slug, score.toFixed(3), String(q.legacyViews || 0)]);
  }
}
for (const p of posts) {
  const { skip, ranked } = programSuggestions.get(p.slug);
  if (skip || !ranked.length) continue;
  const { prog, score, general } = ranked[0];
  csv.push(['program', p.title, p.slug, prog.name, general ? '/program' : `/program/${prog.slug}`, score.toFixed(3), '']);
}
writeFileSync(
  join(root, 'docs', 'internal-link-map.csv'),
  csv.map((row) => row.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n') + '\n',
  'utf8',
);

const totalSuggestions = [...suggestions.values()].reduce((n, s) => n + s.length, 0);
console.log(`✓ ${posts.length} artikel dianalisis`);
console.log(`✓ ${totalSuggestions} saran tautan`);
console.log('✓ docs/internal-link-map.md');
console.log('✓ docs/internal-link-map.csv');
