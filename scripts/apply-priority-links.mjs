#!/usr/bin/env node
/**
 * apply-priority-links.mjs — applies a reviewed set of internal links to D1.
 *
 * WHY: `suggest-links.mjs` deliberately only recommends. This script is the
 * separate, explicit "yes, add these" step for the highest-value pairs: articles
 * with zero inbound links and the programme pages readers should see next.
 *
 * It is idempotent: a link already present is never added twice, and a post with
 * no missing links is left untouched. Run with `--dry` to preview.
 *
 * Usage:
 *   node scripts/apply-priority-links.mjs --dry
 *   node scripts/apply-priority-links.mjs
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

function loadEnvFile(name) {
  if (!existsSync(name)) return;
  for (const line of readFileSync(name, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnvFile('.env.cloudflare');

const dry = process.argv.includes('--dry');
const root = process.cwd();
const wrangler = join(root, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const DB = 'english-booster-db';

/*
 * Every sentence below was chosen from docs/internal-link-map.md. They are prose,
 * not a bare link dump: the anchor sits in a sentence that says why the next
 * page is worth opening. The 2025 scholarship articles are intentionally absent.
 */
const EDITS = [
  {
    slug: 'meningkatkan-kemampuan-listening-di-kampung-inggris-pare-tips-dan-strategi',
    sentences: [
      'Kalau target spesifikmu adalah TOEFL ITP, lanjutkan dengan [strategi listening TOEFL ITP untuk pemula](/blog/strategi-listening-toefl-itp-untuk-pemula) untuk latihan yang lebih terarah.',
    ],
    links: ['/blog/strategi-listening-toefl-itp-untuk-pemula'],
  },
  {
    slug: 'persiapkan-diri-anda-untuk-ielts-atau-toefl-dengan-kursus-di-kampung-inggris-par',
    sentences: [
      'Sebelum masuk kelas, baca dulu [strategi listening TOEFL ITP untuk pemula](/blog/strategi-listening-toefl-itp-untuk-pemula) agar kamu tahu bagian mana yang paling sering menyulitkan.',
      'Untuk jalur IELTS, lihat [IELTS Preparation](/program/ielts-preparation) jika kamu ingin target band score yang terukur.',
    ],
    links: ['/blog/strategi-listening-toefl-itp-untuk-pemula', '/program/ielts-preparation'],
  },
  {
    slug: 'panduan-ielts-untuk-pemula',
    sentences: [
      'Saat mulai berlatih, [IELTS Preparation](/program/ielts-preparation) bisa membantu menyusun target band score dan jadwal latihan yang terukur.',
      'Kalau kamu juga menyiapkan TOEFL, [strategi listening TOEFL ITP untuk pemula](/blog/strategi-listening-toefl-itp-untuk-pemula) menjelaskan teknik yang berbeda dari IELTS.',
    ],
    links: ['/program/ielts-preparation', '/blog/strategi-listening-toefl-itp-untuk-pemula'],
  },
  {
    slug: 'kosakata-yang-sering-muncul-di-toefl',
    sentences: [
      'Kosakata saja tidak cukup tanpa teknik menjawab; lanjutkan dengan [strategi listening TOEFL ITP untuk pemula](/blog/strategi-listening-toefl-itp-untuk-pemula).',
      'Untuk latihan skor yang terstruktur, lihat [TOEFL ITP Preparation](/program/toefl-preparation).',
    ],
    links: ['/blog/strategi-listening-toefl-itp-untuk-pemula', '/program/toefl-preparation'],
  },
  {
    slug: 'mengenal-program-kursus-yang-ditawarkan-di-kampung-inggris-pare',
    sentences: [
      'Sebelum memilih kelas, pahami dulu nilai [sertifikat resmi dari Kampung Inggris Pare](/blog/dapatkan-sertifikat-resmi-dari-kampung-inggris-pare-dan-tingkatkan-kualifikasi-a) jika dokumen menjadi bagian dari tujuanmu.',
      'Kalau fokus utamamu berbicara, [Speaking Intensive](/program/speaking-intensive) adalah kelas yang paling langsung menjawab kebutuhan itu.',
    ],
    links: [
      '/blog/dapatkan-sertifikat-resmi-dari-kampung-inggris-pare-dan-tingkatkan-kualifikasi-a',
      '/program/speaking-intensive',
    ],
  },
  {
    slug: 'manfaat-latihan-membaca-nyaring-untuk-kemampuan-berbicara-bahasa-inggris',
    sentences: [
      'Membaca nyaring lebih terasa manfaatnya ketika digabung dengan latihan berbicara rutin; [Speaking Intensive](/program/speaking-intensive) menyediakan ruang praktik itu dari hari pertama.',
    ],
    links: ['/program/speaking-intensive'],
  },
  {
    slug: 'cara-meningkatkan-speaking-tanpa-partner',
    sentences: [
      'Latihan mandiri punya batas; bila ingin umpan balik langsung, [Speaking Intensive](/program/speaking-intensive) memberi partner bicara dan koreksi dari pengajar.',
      'Teknik [membaca nyaring](/blog/manfaat-latihan-membaca-nyaring-untuk-kemampuan-berbicara-bahasa-inggris) bisa dipakai sebagai pemanasan sebelum sesi itu.',
    ],
    links: ['/program/speaking-intensive', '/blog/manfaat-latihan-membaca-nyaring-untuk-kemampuan-berbicara-bahasa-inggris'],
  },
  {
    slug: 'menguasai-speaking-di-kampung-inggris-pare-strategi-efektif-untuk-meningkatkan-k',
    sentences: [
      'Strategi ini paling cepat berubah hasilnya saat praktik dibimbing; lihat [Speaking Intensive](/program/speaking-intensive) untuk latihan dengan koreksi langsung.',
      'Perhatikan juga [tempat yang tepat untuk memperbaiki pronunciation](/blog/kampung-inggris-pare-tempat-yang-tepat-untuk-memperbaiki-pronunciation-bahasa-in) agar kejelasan ucapan ikut naik.',
    ],
    links: [
      '/program/speaking-intensive',
      '/blog/kampung-inggris-pare-tempat-yang-tepat-untuk-memperbaiki-pronunciation-bahasa-in',
    ],
  },
  {
    slug: 'memahami-16-tenses-tanpa-menghafal',
    sentences: [
      'Setelah peta ini mudah dibaca, [Grammar Fundamental](/program/grammar-fundamental) membantu melatih pola yang sama sampai otomatis dalam kalimat.',
    ],
    links: ['/program/grammar-fundamental'],
  },
  {
    slug: 'menguasai-grammar-bahasa-inggris-dengan-mudah-di-kampung-inggris-pare',
    sentences: [
      'Untuk memperkuat fondasi ini dengan latihan terarah, lihat [Grammar Fundamental](/program/grammar-fundamental).',
    ],
    links: ['/program/grammar-fundamental'],
  },
  {
    slug: 'mengenal-program-khusus-di-kampung-inggris-pare-untuk-pekerja-dan-profesional',
    sentences: [
      'Kalau kebutuhanmu adalah email, rapat, dan presentasi kerja, [Business English](/program/business-english) membahas konteks profesional itu secara khusus.',
    ],
    links: ['/program/business-english'],
  },
  {
    slug: 'strategi-efektif-pembelajaran-bahasa-inggris-era-digital',
    sentences: [
      'Versi yang lebih spesifik untuk lensa kampung Inggris ada di [keuntungan kursus bahasa Inggris di era digital](/blog/keuntungan-mengikuti-kursus-bahasa-inggris-di-kampung-inggris-pare-di-era-digita).',
      'Ingin membandingkan kelasnya? Lihat [daftar program English Booster](/program).',
    ],
    links: [
      '/blog/keuntungan-mengikuti-kursus-bahasa-inggris-di-kampung-inggris-pare-di-era-digita',
      '/program',
    ],
  },
  {
    slug: 'meningkatkan-kemampuan-bahasa-inggris-melalui-olahraga',
    sentences: [
      'Supaya kosakatanya langsung pakai, baca juga [istilah olahraga dalam bahasa Inggris untuk percakapan](/blog/istilah-olahraga-dalam-bahasa-inggris-untuk-percakapan).',
    ],
    links: ['/blog/istilah-olahraga-dalam-bahasa-inggris-untuk-percakapan'],
  },
  {
    slug: 'menguasai-bahasa-inggris-dengan-cepat-di-kampung-inggris',
    sentences: [
      'Cara belajarnya lebih mudah dipahami kalau kamu mengenal [visi dan misi Kampung Inggris Pare](/blog/mengenal-visi-dan-misi-kampung-inggris-pare-dalam-membentuk-pembelajar-bahasa-in).',
    ],
    links: ['/blog/mengenal-visi-dan-misi-kampung-inggris-pare-dalam-membentuk-pembelajar-bahasa-in'],
  },
  {
    slug: 'kampung-inggris-pare-mengapa-ini-menjadi-pilihan-utama-untuk-belajar-bahasa-ingg',
    sentences: [
      'Untuk gambaran hasil yang bisa kamu capai, baca [menguasai bahasa Inggris dengan cepat di Kampung Inggris](/blog/menguasai-bahasa-inggris-dengan-cepat-di-kampung-inggris).',
    ],
    links: ['/blog/menguasai-bahasa-inggris-dengan-cepat-di-kampung-inggris'],
  },
  {
    slug: 'panduan-mendaftar-kursus-di-kampung-inggris-pare-langkah-demi-langkah',
    sentences: [
      'Sebelum mendaftar, samakan dulu tujuanmu dengan [rencana belajar yang tepat](/blog/rencana-belajar-bahasa-inggris-yang-tepat-di-kampung-inggris-pare-untuk-anda).',
      'Pilihan kelasnya bisa dibandingkan di [daftar program English Booster](/program).',
    ],
    links: [
      '/blog/rencana-belajar-bahasa-inggris-yang-tepat-di-kampung-inggris-pare-untuk-anda',
      '/program',
    ],
  },
  {
    slug: 'daftar-harga-kursus-bahasa-inggris-terbaik-dan-terjangkau-untuk-semua-level',
    sentences: [
      'Harga lebih mudah dinilai setelah kamu melihat [daftar program English Booster](/program) dan menyesuaikannya dengan targetmu.',
    ],
    links: ['/program'],
  },
  {
    slug: 'contoh-schedule-kegiatan-sehari-hari-dalam-bahasa-inggris',
    sentences: [
      'Agar jadwal ini lebih mudah dipraktikkan, pasangkan dengan [kosakata bahasa Inggris sehari-hari dan artinya](/blog/kosakata-bahasa-inggris-sehari-hari-dan-artinya).',
    ],
    links: ['/blog/kosakata-bahasa-inggris-sehari-hari-dan-artinya'],
  },
  {
    slug: 'tips-menghafal-kosakata-bahasa-inggris-tanpa-menghafal',
    sentences: [
      'Kesalahan yang paling sering muncul setelah itu ada di [kesalahan umum penggunaan kosakata](/blog/kesalahan-umum-dalam-menggunakan-kosakata-bahasa-inggris-dan-cara-menghindarinya).',
    ],
    links: ['/blog/kesalahan-umum-dalam-menggunakan-kosakata-bahasa-inggris-dan-cara-menghindarinya'],
  },
];

const slugs = [...new Set(EDITS.map((e) => e.slug))];
const quoted = slugs.map((s) => `'${s.replace(/'/g, "''")}'`).join(',');
const out = execFileSync(
  process.execPath,
  [
    wrangler,
    'd1',
    'execute',
    DB,
    '--remote',
    '--json',
    '--command',
    `SELECT id, slug, content FROM posts WHERE slug IN (${quoted})`,
  ],
  { encoding: 'utf8', env: process.env, maxBuffer: 64 * 1024 * 1024 },
);
const rows = JSON.parse(out.slice(out.indexOf('[')))[0].results ?? [];
const bySlug = new Map(rows.map((r) => [r.slug, r]));

const missing = slugs.filter((s) => !bySlug.has(s));
if (missing.length) {
  console.error('Slug tidak ditemukan di D1:', missing.join(', '));
  process.exit(1);
}

const sqlStatements = [];
let changed = 0;
let addedLinks = 0;

for (const edit of EDITS) {
  const row = bySlug.get(edit.slug);
  const content = String(row.content ?? '');
  const missingLinks = edit.links.filter((href) => !content.includes(`](${href})`));
  if (!missingLinks.length) {
    console.log(`skip  ${edit.slug} (sudah punya semua tautan)`);
    continue;
  }

  const missingSet = new Set(missingLinks);
  const sentences = edit.sentences.filter((sentence) =>
    edit.links.some((href) => missingSet.has(href) && sentence.includes(`](${href})`)),
  );
  const marker = '## Bacaan lanjutan';
  const section = sentences.join('\n\n');
  const next = content.includes(marker)
    ? `${content.trimEnd()}\n\n${section}\n`
    : `${content.trimEnd()}\n\n${marker}\n\n${section}\n`;

  const esc = (s) => String(s).replace(/'/g, "''");
  sqlStatements.push(
    `UPDATE posts SET content = '${esc(next)}', updated_at = datetime('now') WHERE id = ${row.id} AND slug = '${esc(edit.slug)}';`,
  );
  changed += 1;
  addedLinks += missingLinks.length;
  console.log(`${dry ? 'dry   ' : 'ubah  '}${edit.slug} → +${missingLinks.length} tautan`);
}

console.log(`\n${changed} artikel berubah, ${addedLinks} tautan baru.`);

if (dry) {
  console.log('Mode dry-run: tidak ada yang ditulis ke D1.');
  process.exit(0);
}
if (!sqlStatements.length) process.exit(0);

const backupDir = join(root, 'backups');
const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 12);
const sqlPath = join(backupDir, `priority-links-${stamp}.sql`);
writeFileSync(sqlPath, `${sqlStatements.join('\n')}\n`, 'utf8');

execFileSync(process.execPath, [wrangler, 'd1', 'execute', DB, '--remote', `--file=${sqlPath}`], {
  stdio: 'inherit',
  env: process.env,
});
console.log(`\nSelesai. Log SQL: ${sqlPath}`);
