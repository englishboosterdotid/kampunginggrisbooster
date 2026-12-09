#!/usr/bin/env node
/**
 * Builds `src/lib/redirects.ts` — the 301 map that merges duplicate articles into
 * one canonical version.
 *
 * WHY A GENERATOR: the mapping is ~150 entries derived from title similarity, not
 * something to hand-type and get subtly wrong. Generating it from an explicit
 * table keeps the rules reviewable and the output reproducible.
 *
 * TWO PROVENANCE RULES, both learned the hard way:
 *
 *  1. Slugs come from D1, never re-derived from titles. Long titles were truncated
 *     to 80 characters during import, so several slugs end mid-word
 *     (`…-dan-la` instead of `…-dan-lainnya`). Re-deriving produces links to
 *     nothing.
 *
 *  2. An article that carries content AND is already a redirect target is
 *     "load-bearing" and is never redirected. Redirecting it would strip its body
 *     from the index and, worse, the article that references it as a canonical
 *     target would still point there — a chain the validator only catches after
 *     the damage is written.
 *
 * Usage:
 *   node scripts/build-redirects.mjs --dry-run
 *   node scripts/build-redirects.mjs
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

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
const dryRun = process.argv.includes('--dry-run');

const candidates = [
  join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler-dist.mjs'),
  join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
];
const entry = candidates.find(existsSync);

const out = execFileSync(
  process.execPath,
  [
    entry,
    'd1',
    'execute',
    'english-booster-db',
    '--remote',
    '--command',
    `SELECT slug, title, category, length(trim(content)) AS len FROM posts`,
    '--json',
  ],
  { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 32 * 1024 * 1024 },
);

const rows = JSON.parse(out.slice(out.indexOf('[')))[0]?.results ?? [];
/*
 * Fail closed, not open. A truncated read would silently produce a partial map,
 * and a missing entry means a duplicate stays live while its siblings merge —
 * the worst outcome, because the traffic split it was meant to fix persists.
 */
if (rows.length < 150) {
  console.error(`Diharapkan seluruh artikel, ditemukan ${rows.length}. Batalkan.`);
  process.exit(1);
}

const hasBody = new Map(rows.map((r) => [r.slug, Number(r.len) > 0]));

/*
 * Clusters, in priority order. First match wins.
 * `re` is tested against the title; `keep` is the real slug that survives.
 *
 * Two families live here:
 *   - the 2024-12-17 migration cluster (100 titles, all one stamp)
 *   - the "Kampung Inggris Pare: <selling point>" sprawl, which the old site
 *     generated mechanically and which duplicates the same page 70 times
 *
 * The catch-all at the end is what makes this safe: any article titled around
 * "Kampung Inggris Pare" whose selling point has no dedicated section still
 * merges into the main "why choose Pare" page rather than becoming a thin page
 * of its own.
 */
const CLUSTERS = [
  {
    topic: 'Biaya dan harga',
    re: /biaya|harga|terjangkau|les bahasa inggris|kursus bahasa inggris:/i,
    keep: 'berapa-biaya-belajar-di-kampung-inggris-pare-simak-rinciannya-di-sini',
  },
  {
    topic: 'Fasilitas, asrama, akomodasi',
    re: /fasilitas|akomodasi|asrama|tempat tinggal|kamar/i,
    keep: 'fasilitas-dan-akomodasi-di-kampung-inggris-pare-apa-yang-perlu-anda-ketahui',
  },
  {
    topic: 'Sejarah dan perkembangan',
    re: /sejarah|perkembangan|pengaruhnya terhadap pendidikan/i,
    keep: 'mengenal-sejarah-dan-perkembangan-kampung-inggris-pare-sebagai-pusat-pendidikan',
  },
  {
    topic: 'Pendaftaran',
    re: /mendaftar|yang harus anda bawa|sebelum mendaftar|langkah pertama/i,
    keep: 'panduan-mendaftar-kursus-di-kampung-inggris-pare-langkah-demi-langkah',
  },
  {
    topic: 'Fakta menarik',
    re: /fakta menarik|mengejutkan/i,
    keep: 'kampung-inggris-pare-10-fakta-menarik-yang-belum-banyak-diketahui',
  },
  {
    topic: 'Testimoni dan kisah alumni',
    re: /testimoni|kisah sukses|menginspirasi|mahasiswi gontor|potensi diri/i,
    keep: 'testimoni-alumni-kampung-inggris-pare-pengalaman-yang-mengubah-hidup',
  },
  {
    topic: 'Pengalaman dan budaya',
    re: /budaya|sentuhan lokal|mengkombinasikan|pengalaman hidup|pengalaman unik|pengalaman belajar|destinasi|berlibur|surga bagi|wajib dikunjungi/i,
    keep: 'kampung-inggris-pare-lebih-dari-sekedar-tempat-belajar-ini-adalah-pengalaman-bud',
  },
  {
    topic: 'Kunjungan dan aktivitas lain',
    re: /berkunjung|selain belajar/i,
    keep: 'berkunjung-ke-kampung-inggris-pare-apa-yang-bisa-anda-lakukan-selain-belajar-bah',
  },
  {
    topic: 'Visi dan misi',
    re: /visi dan misi/i,
    keep: 'mengenal-visi-dan-misi-kampung-inggris-pare-dalam-membentuk-pembelajar-bahasa-in',
  },
  {
    topic: 'Sertifikat',
    re: /sertifikat/i,
    keep: 'dapatkan-sertifikat-resmi-dari-kampung-inggris-pare-dan-tingkatkan-kualifikasi-a',
  },
  {
    topic: 'Memilih kursus atau tempat',
    re: /tips memilih|cara memilih|memilih tempat kursus|apakah kampung inggris pare tepat|tepat untuk anda/i,
    keep: 'cara-memilih-kursus-di-kampung-inggris-pare-yang-tepat-sesuai-kebutuhan-anda',
  },
  {
    topic: 'Era digital dan teknologi',
    re: /era digital|teknologi|multimedia|audiovisual|online vs offline|pendekatan visual/i,
    keep: 'strategi-efektif-pembelajaran-bahasa-inggris-era-digital',
  },
  {
    topic: 'Rencana belajar',
    re: /rencana belajar/i,
    keep: 'rencana-belajar-bahasa-inggris-yang-tepat-di-kampung-inggris-pare-untuk-anda',
  },
  {
    topic: 'Profesional dan karier',
    re: /pekerja dan profesional|karir|investasi pendidikan|menjadi profesional/i,
    keep: 'mengenal-program-khusus-di-kampung-inggris-pare-untuk-pekerja-dan-profesional',
  },
  {
    topic: 'Program intensif',
    re: /program intensive|intensif|waktu singkat|dalam 3 bulan/i,
    keep: 'program-intensive-di-kampung-inggris-pare-solusi-cepat-untuk-menguasai-bahasa-in',
  },
  {
    topic: 'Program kursus',
    re: /program kursus|program belajar|program bahasa inggris|kenali program|apa yang bisa anda pelajari/i,
    keep: 'mengenal-program-kursus-yang-ditawarkan-di-kampung-inggris-pare',
  },
  {
    topic: 'Metode dan sistem belajar',
    re: /sistem belajar|metode|keunggulan|gaya belajar|pendekatan|efektif daripada|lebih efektif|kunci untuk mempercepat|belajar lebih cepat|cepat dan efektif|cara belajar/i,
    keep: 'mengenal-sistem-belajar-di-kampung-inggris-pare-yang-membuat-anda-cepat-fasih',
  },
  {
    topic: 'Semua usia',
    re: /semua usia/i,
    keep: 'kampung-inggris-pare-tempat-belajar-bahasa-inggris-yang-cocok-untuk-semua-usia',
  },
  {
    topic: 'Komunitas',
    re: /komunitas|berteman|lingkungan pembelajaran|lingkungan yang mendukung/i,
    keep: 'bergabung-dengan-komunitas-kampung-inggris-pare-praktik-bahasa-inggris-setiap-ha',
  },
  {
    topic: 'Pemula',
    re: /pemula|panduan lengkap mengenal|langkah pertama anda|panduan lengkap belajar|panduan lengkap kampung/i,
    keep: 'panduan-lengkap-mengenal-kampung-inggris-pare-untuk-pemula',
  },
  {
    topic: 'Lokasi Pare',
    re: /pare dimana|menemukan pare|pare kediri|kampung inggris kediri/i,
    keep: 'panduan-lengkap-mengenal-kampung-inggris-pare-untuk-pemula',
  },
  {
    topic: 'Pronunciation',
    re: /pronunciation|pengucapan/i,
    keep: 'kampung-inggris-pare-tempat-yang-tepat-untuk-memperbaiki-pronunciation-bahasa-in',
  },
  {
    topic: 'Olahraga dan bahasa Inggris',
    /*
     * Six articles all arguing "sport helps you learn English", including one
     * titled "Olahraga Populer Meningkatkan Kosakata…". Placed BEFORE Kosakata
     * on purpose: that title contains "kosakata", so the vocabulary cluster
     * would otherwise claim it and split the group across two targets.
     */
    re: /olahraga|atlet|berolahraga|siaran olahraga|olahraga tim/i,
    keep: 'meningkatkan-kemampuan-bahasa-inggris-melalui-olahraga',
  },
  {
    /*
     * Kosakata sits BEFORE Speaking because several vocabulary titles contain
     * the word "percakapan" ("Kosa Kata … Di Percakapan"). First match wins, so
     * the vocabulary rules must get the first say or those articles land in the
     * wrong section.
     */
    topic: 'Kosakata',
    re: /kosakata|kosa kata|menghafal|british dan american|idiom|bahasa inggrisnya|desa bahasa inggris|desa:|lemari|kata kerja bahasa inggris awalan/i,
    keep: 'kosakata-bahasa-inggris-yang-sering-digunakan-dalam-percakapan',
  },
  {
    topic: 'Speaking dan percaya diri',
    re: /speaking|percaya diri|fasih|fluent|berbicara|role-play|percakapan bahasa inggris sehari|kemampuan berbicara/i,
    keep: 'menguasai-speaking-di-kampung-inggris-pare-strategi-efektif-untuk-meningkatkan-k',
  },
  {
    topic: 'Listening',
    re: /listening/i,
    keep: 'meningkatkan-kemampuan-listening-di-kampung-inggris-pare-tips-dan-strategi',
  },
  {
    topic: 'Grammar',
    re: /grammar|tenses|pengajaran grammar/i,
    keep: 'menguasai-grammar-bahasa-inggris-dengan-mudah-di-kampung-inggris-pare',
  },
  {
    topic: 'Persiapan TOEFL dan IELTS',
    re: /toefl|ielts|persiapan test|persiapan ujian/i,
    keep: 'persiapkan-diri-anda-untuk-ielts-atau-toefl-dengan-kursus-di-kampung-inggris-par',
  },
  {
    topic: 'Tips belajar umum',
    /*
     * Narrowed to "belajar". A blanket `/tips|strategi/` also caught vocabulary
     * titles ("Strategi Efektif Menambah Kosakata"), which belong to Kosakata.
     */
    re: /tips (belajar|memilih|english booster)|rahasia sukses|mengoptimalkan|memanfaatkan waktu|menumbuhkan semangat|motivasi belajar/i,
    keep: 'strategi-efektif-pembelajaran-bahasa-inggris-era-digital',
  },
  {
    // Catch-all: every remaining variant of "why choose Pare". Kept LAST on
    // purpose — it matches everything, so anything more specific must be tested
    // first. Without it, ~50 mechanical titles would each become a thin page.
    topic: 'Mengapa memilih Pare',
    re: /.*/,
    keep: 'kampung-inggris-pare-mengapa-ini-menjadi-pilihan-utama-untuk-belajar-bahasa-ingg',
  },
];

/* ------------------------------------------------------------------ */
/* Protect load-bearing articles                                       */
/* ------------------------------------------------------------------ */

const existingSrc = existsSync(join(process.cwd(), 'src', 'lib', 'redirects.ts'))
  ? readFileSync(join(process.cwd(), 'src', 'lib', 'redirects.ts'), 'utf8')
  : '';
const priorTargets = new Set(
  [...existingSrc.matchAll(/'([^']+)':\s*\n\s*'([^']+)'/g)].map((m) => m[2]),
);

/*
 * Explicit consolidation list — the ONE way a content-bearing article may be
 * redirected.
 *
 * The blanket rule below ("never redirect an article with a body") is right for
 * anything derived automatically, because a wrong guess deletes a real page. But
 * some articles are genuinely interchangeable: the old site generated them from a
 * template, and 24 of them say "learn English fast at Kampung Inggris" in
 * different words. Leaving them live splits the ranking signal 24 ways.
 *
 * So consolidation is allowed, but only when named here one by one. That keeps it
 * a reviewed decision rather than a side effect of a regex, and it is auditable:
 * every entry below has a line in content/archive/MERGE_MAP.json recording where
 * its body went.
 *
 * Each key was checked against `content/posts/` first — anything with a Markdown
 * source is hand-written and must never appear here. The one article that
 * tripped that check (`menguasai-bahasa-inggris-dengan-cepat-di-kampung-inggris`)
 * is excluded for exactly that reason.
 */
const MERGE_WITH_BODY = {
  // Six "kursus/pelatihan percakapan intensif" variants.
  'kursus-bahasa-inggris-percakapan-belajar-cepat-dan-efektif':
    'menguasai-speaking-di-kampung-inggris-pare-strategi-efektif-untuk-meningkatkan-k',
  'kursus-bahasa-inggris-percakapan-intensif-cepat':
    'menguasai-speaking-di-kampung-inggris-pare-strategi-efektif-untuk-meningkatkan-k',
  'kursus-percakapan-bahasa-inggris-intensif-tingkatkan-kemampuan-berbicara':
    'menguasai-speaking-di-kampung-inggris-pare-strategi-efektif-untuk-meningkatkan-k',
  'kursus-percakapan-bahasa-inggris-intensif-untuk-percaya-diri':
    'menguasai-speaking-di-kampung-inggris-pare-strategi-efektif-untuk-meningkatkan-k',
  'pelatihan-bahasa-inggris-intensif-tingkatkan-percakapan-anda':
    'menguasai-speaking-di-kampung-inggris-pare-strategi-efektif-untuk-meningkatkan-k',
  'pelatihan-bahasa-inggris-percakapan-untuk-pemula-meningkatkan-keterampilan':
    'menguasai-speaking-di-kampung-inggris-pare-strategi-efektif-untuk-meningkatkan-k',

  // Seven "Kampung Inggris is the best/fastest place" variants.
  'booster-kemampuan-bahasa-inggris-di-kampung-inggris':
    'kampung-inggris-pare-mengapa-ini-menjadi-pilihan-utama-untuk-belajar-bahasa-ingg',
  'kampung-inggris-booster-pembelajaran-bahasa-inggris-yang-efektif':
    'kampung-inggris-pare-mengapa-ini-menjadi-pilihan-utama-untuk-belajar-bahasa-ingg',
  'kampung-inggris-booster-tips-sukses-bahasa-inggris':
    'kampung-inggris-pare-mengapa-ini-menjadi-pilihan-utama-untuk-belajar-bahasa-ingg',
  'cara-cepat-meningkatkan-bahasa-inggris-di-kampung-inggris':
    'kampung-inggris-pare-mengapa-ini-menjadi-pilihan-utama-untuk-belajar-bahasa-ingg',
  'kampung-inggris-pilihan-utama-belajar-bahasa-inggris-di-indonesia':
    'kampung-inggris-pare-mengapa-ini-menjadi-pilihan-utama-untuk-belajar-bahasa-ingg',
  'kampung-inggris-solusi-tepat-mempercepat-kemajuan-bahasa-inggris':
    'kampung-inggris-pare-mengapa-ini-menjadi-pilihan-utama-untuk-belajar-bahasa-ingg',
  'kampung-inggris-tempat-belajar-bahasa-inggris-paling-efektif':
    'kampung-inggris-pare-mengapa-ini-menjadi-pilihan-utama-untuk-belajar-bahasa-ingg',

  // One career-angle variant, which belongs with the professional audience.
  'booster-di-kampung-inggris-meningkatkan-karier-anda':
    'mengenal-program-khusus-di-kampung-inggris-pare-untuk-pekerja-dan-profesional',

  // Five "sport helps you learn English" variants.
  '5-kata-kunci-bahasa-inggris-untuk-atlet':
    'meningkatkan-kemampuan-bahasa-inggris-melalui-olahraga',
  'belajar-bahasa-inggris-dengan-olahraga-meningkatkan-motivasi':
    'meningkatkan-kemampuan-bahasa-inggris-melalui-olahraga',
  'berkomunikasi-efektif-dalam-olahraga-tim-dengan-bahasa-inggris':
    'meningkatkan-kemampuan-bahasa-inggris-melalui-olahraga',
  'buat-jadwal-olahraga-harian-pemula-dengan-baik':
    'meningkatkan-kemampuan-bahasa-inggris-melalui-olahraga',
  'meningkatkan-bahasa-inggris-dengan-menonton-siaran-olahraga':
    'meningkatkan-kemampuan-bahasa-inggris-melalui-olahraga',

  // Five "English basics for beginners, fast" variants.
  'belajar-bahasa-inggris-dasar-dengan-cepat-dan-mudah':
    'panduan-lengkap-mengenal-kampung-inggris-pare-untuk-pemula',
  'pelajari-bahasa-inggris-dengan-mudah-dalam-1-bulan':
    'panduan-lengkap-mengenal-kampung-inggris-pare-untuk-pemula',
  'pelatihan-bahasa-inggris-pemula-dengan-langkah-mudah':
    'panduan-lengkap-mengenal-kampung-inggris-pare-untuk-pemula',
  'pelatihan-bahasa-inggris-pemula-mudah-sehari-hari':
    'panduan-lengkap-mengenal-kampung-inggris-pare-untuk-pemula',
  'belajar-bahasa-inggris-dengan-sistem-booster-di-kampung':
    'panduan-lengkap-mengenal-kampung-inggris-pare-untuk-pemula',
};

/** An article that carries a body and is already canonical for others. */
const loadBearing = new Set(
  rows.filter((r) => hasBody.get(r.slug) && priorTargets.has(r.slug)).map((r) => r.slug),
);

const bySlug = new Map(rows.map((r) => [r.slug, r]));
const map = new Map();
const groupCount = new Map();
const kept = new Set();
const protectedSkips = [];
const mergedWithBody = [];

/* Consolidation first: it is explicit, so it outranks the automatic rules. */
for (const [from, to] of Object.entries(MERGE_WITH_BODY)) {
  if (!bySlug.has(from)) {
    console.error(`MERGE_WITH_BODY menunjuk slug yang tidak ada di D1: ${from}`);
    process.exit(1);
  }
  map.set(from, to);
  mergedWithBody.push(from);
  groupCount.set('Konsolidasi eksplisit', (groupCount.get('Konsolidasi eksplisit') ?? 0) + 1);
}

for (const row of rows) {
  // Already decided by the explicit consolidation list — do not let a regex
  // override a reviewed choice.
  if (map.has(row.slug)) continue;

  const cluster = CLUSTERS.find((c) => c.re.test(row.title));
  if (!cluster) continue;

  // Canonical target is decided by the cluster table, not by the row.
  if (row.slug === cluster.keep) {
    kept.add(row.slug);
    continue;
  }

  /*
   * THE RULE THAT MATTERS MOST: an article with a body is never redirected.
   *
   * A body means someone decided this page is worth publishing — either it was
   * written by hand, or it is already the canonical destination of other
   * redirects. Merging it away would delete live content to save a duplicate
   * that may not even be one.
   *
   * This is deliberately blunt. A cleverer rule ("redirect only when the target
   * is strictly better") needs a quality signal this script does not have, and
   * getting it wrong costs a real page. Being conservative here only means a
   * borderline duplicate survives, which is the cheaper mistake.
   */
  if (hasBody.get(row.slug)) {
    protectedSkips.push(row.slug);
    kept.add(row.slug);
    continue;
  }

  map.set(row.slug, cluster.keep);
  groupCount.set(cluster.topic, (groupCount.get(cluster.topic) ?? 0) + 1);
}

/* ------------------------------------------------------------------ */
/* Note on "load-bearing" articles                                     */
/* ------------------------------------------------------------------ */

/*
 * The blanket "never redirect an article with a body" rule above subsumes the
 * narrower load-bearing case, so an earlier pass that re-pointed sections at
 * these articles was removed.
 *
 * Keeping it would have made the map order-dependent in a way that is hard to
 * reason about: the same input could produce different canonical targets
 * depending on iteration order, and the "better canonical" judgment it encoded
 * is not something this script can actually measure. Simpler rule, predictable
 * output.
 */

/* ---------------------------------------------------------------- */
/* Validate before writing — a bad redirect is worse than none      */
/* ---------------------------------------------------------------- */

const errors = [];
for (const [from, to] of map) {
  if (!bySlug.has(to)) errors.push(`target tidak ada di D1: ${from} → ${to}`);
  if (map.has(to)) errors.push(`rantai redirect: ${from} → ${to} (target juga dialihkan)`);
  if (from === to) errors.push(`self-redirect: ${from}`);

  /*
   * A 301 must land on a page that exists *with content*.
   *
   * The previous check only forbade "body redirects to empty", which let 1,700
   * empty duplicates redirect to an empty canonical and pass — a redirect
   * straight into a 404, the single worst outcome for a URL with any inbound
   * history. Every target, whatever its source, must have a body.
   */
  if (!hasBody.get(to)) {
    errors.push(`target masih kosong (301 akan berakhir 404): ${from} → ${to}`);
  }

  /*
   * A body may only be discarded through the explicit list.
   *
   * Without this, a future edit to a CLUSTERS regex could quietly swallow a
   * hand-written article: the map would look valid, the build would pass, and the
   * page would simply stop existing. The explicit list is the only door.
   */
  if (hasBody.get(from) && !(from in MERGE_WITH_BODY)) {
    errors.push(`artikel berisi dialihkan tanpa izin eksplisit: ${from} → ${to}`);
  }
}
if (errors.length) {
  console.error('Validasi gagal:');
  for (const e of errors.slice(0, 25)) console.error('  •', e);
  if (errors.length > 25) console.error(`  … dan ${errors.length - 25} lainnya`);
  process.exit(1);
}

console.log(`\nSumber          : D1 produksi (semua artikel)`);
console.log(`Artikel total   : ${rows.length}`);
console.log(`Kanonik (keep)  : ${kept.size}`);
console.log(`Dialihkan (301) : ${map.size}`);
console.log(`Dilindungi      : ${protectedSkips.length} (berisi + kanonik)\n`);
console.log('Distribusi per topik:');
for (const [topic, n] of [...groupCount].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(n).padStart(3)}  ${topic}`);
}

if (dryRun) {
  console.log('\n[dry-run] tidak menulis berkas.');
  process.exit(0);
}

/* ---------------------------------------------------------------- */
/* Emit the TypeScript module                                       */
/* ---------------------------------------------------------------- */

const body = [...map]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([from, to]) => `  '${from}':\n    '${to}',`)
  .join('\n');

/*
 * The old site served articles at `/<slug>`; the new one serves `/blog/<slug>`.
 * Middleware needs both the surviving slugs and the slugs swallowed by the 301
 * map to repair those links, so they are emitted alongside the redirect table.
 */
const legacySlugs = [
  ...new Set([
    ...rows.filter((r) => hasBody.get(r.slug)).map((r) => r.slug),
    ...map.keys(),
  ]),
].sort((a, b) => a.localeCompare(b));
const legacyList = legacySlugs.map((slug) => `  '${slug}',`).join('\n');

const file = `/**
 * Redirect map for duplicate articles merged into a canonical version.
 *
 * GENERATED by \`scripts/build-redirects.mjs\` — do not edit by hand. Re-run that
 * script after changing the cluster rules there.
 *
 * WHY: the old site produced two families of duplicate title.
 *
 *   1. 100 articles titled around "Kampung Inggris Pare", all stamped with the
 *      same publication date (2024-12-17) — a migration artifact.
 *   2. ~70 articles following the template "Kampung Inggris Pare: <selling
 *      point>", generated mechanically and saying the same thing in different
 *      words.
 *
 * Publishing both families as-is is textbook duplicate content: a search engine
 * picks one URL, ignores the rest, and the ranking signal each earned is
 * divided among them. Merging with a 301 is the fix — every target is a real
 * article with a body, and any inbound link or indexing history pointing at an
 * old URL is transferred rather than lost.
 *
 * Contract: keys are old slugs (without \`/blog/\`), values are canonical slugs
 * that exist in D1 and have a body. Never chain — \`scripts/check-links.mjs\`
 * fails the build if a target is missing, empty, or itself redirected.
 */
export const ARTICLE_REDIRECTS: Record<string, string> = {
${body}
};

/**
 * Resolves a path to its canonical redirect target, or \`null\` when no redirect
 * applies so the caller can fall through to normal rendering.
 */
export function resolveRedirect(pathname: string): string | null {
  const match = pathname.match(/^\\/blog\\/([^/]+)\\/?$/);
  if (!match) return null;

  const slug = decodeURIComponent(match[1]);
  const target = ARTICLE_REDIRECTS[slug];
  if (!target || target === slug) return null;

  return \`/blog/\${target}\`;
}

/**
 * Every article slug the site has ever published: current canonical pages plus
 * the URLs absorbed by the 301 map. The pre-Cloudflare site served articles at
 * \`/<slug>\` (sometimes \`/<word>/<slug>\`), so this table lets middleware
 * recover those links without a database read on every request.
 */
export const LEGACY_ARTICLE_SLUGS: readonly string[] = [
${legacyList}
];

const LEGACY_SKIP_PREFIXES = [
  '/api', '/admin', '/blog', '/program', '/pendaftaran', '/tentang', '/galeri',
  '/kontak', '/kebijakan-privasi', '/images', '/assets', '/og',
];
const LEGACY_SKIP_EXACT = new Set([
  '/', '/favicon.ico', '/robots.txt', '/sitemap.xml', '/404', '/index.html',
]);
const LEGACY_PREFIX_MIN = 60;
const LEGACY_PREFIX_KEYS = Object.keys(ARTICLE_REDIRECTS)
  .filter((key) => key.length >= LEGACY_PREFIX_MIN)
  .sort((a, b) => b.length - a.length);
const LEGACY_CANONICAL = new Set(LEGACY_ARTICLE_SLUGS);

function canonicalSlugFor(segment: string): string | null {
  const direct = ARTICLE_REDIRECTS[segment] ?? (LEGACY_CANONICAL.has(segment) ? segment : null);
  if (direct) return direct;
  if (segment.length < LEGACY_PREFIX_MIN) return null;

  for (const key of LEGACY_PREFIX_KEYS) {
    if (key.startsWith(segment) || segment.startsWith(key)) return ARTICLE_REDIRECTS[key];
  }
  for (const slug of LEGACY_ARTICLE_SLUGS) {
    if (slug.length >= LEGACY_PREFIX_MIN && (slug.startsWith(segment) || segment.startsWith(slug))) {
      return slug;
    }
  }
  return null;
}

/**
 * Repairs old root-level article URLs. Static routes are skipped explicitly,
 * then each path segment is checked against the known slug table. A two-level
 * path such as \`/ideal/<slug>\` therefore resolves from its article segment
 * rather than from the generated category word.
 */
export function resolveLegacyRedirect(pathname: string): string | null {
  if (LEGACY_SKIP_EXACT.has(pathname)) return null;
  if (LEGACY_SKIP_PREFIXES.some((p) => pathname === p || pathname.startsWith(\`\${p}/\`))) {
    return null;
  }

  const segments = pathname
    .split('/')
    .filter(Boolean)
    .map((segment) => {
      try {
        return decodeURIComponent(segment);
      } catch {
        return segment;
      }
    });

  for (const segment of segments) {
    const canonical = canonicalSlugFor(segment);
    if (canonical) return \`/blog/\${canonical}\`;
  }
  return null;
}
`;

writeFileSync(join(process.cwd(), 'src', 'lib', 'redirects.ts'), file, 'utf8');
console.log(`\n✓ src/lib/redirects.ts ditulis (${map.size} pengalihan)\n`);
