#!/usr/bin/env node
/**
 * check-og.mjs — is every published article's share card present, and is every
 * card backed by a published article?
 *
 * Written after the OG set silently drifted 37 articles behind: cards had been
 * generated against an older database, so `og:image` pointed at files for empty
 * articles while real articles fell back to a generic default. Nothing failed —
 * the files existed, the pages rendered — which is exactly why it was invisible
 * for so long.
 *
 * Two directions are checked because both are defects:
 *   - a published article with no card  → shares a generic image, losing CTR
 *   - a card with no published article  → dead weight, and a stale 404 risk
 *
 * Exit code 1 on any mismatch so it can gate a deploy.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

function loadEnvFile(name) {
  if (!existsSync(name)) return;
  for (const line of readFileSync(name, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/i);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}
loadEnvFile('.env.cloudflare');

const args = process.argv.slice(2);
const local = args.includes('--local');

/*
 * `--manifest-only` skips the D1 comparison and checks just the one failure that
 * actually breaks a page: a manifest entry with no PNG behind it, which makes
 * `og:image` point at a 404.
 *
 * The two directions are not equally severe, so they gate differently:
 *   - manifest → missing file  = broken image, must block a deploy
 *   - article  → missing card  = falls back to the article's cover, degrades
 *                                gracefully, so it belongs in the content audit
 *                                but must not block shipping unrelated changes.
 * An article added through the admin panel lands in D1 immediately; it should not
 * freeze deploys until someone re-runs the generator.
 */
const manifestOnly = args.includes('--manifest-only');

const wranglerBin = join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const published = new Set();
if (!manifestOnly) {
  const out = execFileSync(
    process.execPath,
    [
      wranglerBin,
      'd1',
      'execute',
      'DB',
      local ? '--local' : '--remote',
      '--json',
      '--command',
      "SELECT slug FROM posts WHERE status = 'published' AND length(trim(content)) > 0",
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  for (const r of JSON.parse(out.slice(out.indexOf('[')))[0].results ?? []) {
    published.add(r.slug);
  }
}

const ogDir = join(process.cwd(), 'public', 'images', 'og');
const cards = new Set(
  existsSync(ogDir)
    ? readdirSync(ogDir)
        .filter((f) => f.endsWith('.png'))
        .map((f) => f.replace(/\.png$/, ''))
    : [],
);

const missing = [...published].filter((s) => !cards.has(s)).sort();
const orphan = [...cards].filter((s) => !published.has(s)).sort();

/*
 * Third direction: the manifest that `src/lib/og.ts` actually ships.
 *
 * The PNGs can be perfectly correct on disk while the manifest is stale — e.g.
 * cards were regenerated but the build ran against an older `og-manifest.ts`, so
 * `og:image` points at a path the Worker never advertises. Since the manifest is
 * generated (not hand-written) the only real failure mode is drift, and drift is
 * exactly what this catches.
 */
const manifestPath = join(process.cwd(), 'src', 'lib', 'og-manifest.ts');
const manifest = new Set();
if (existsSync(manifestPath)) {
  for (const m of readFileSync(manifestPath, 'utf8').matchAll(/^\s*"(.+)",\s*$/gm)) {
    manifest.add(m[1]);
  }
}
const notInManifest = [...cards].filter((s) => !manifest.has(s)).sort();
const notOnDisk = [...manifest].filter((s) => !cards.has(s)).sort();

console.log(`\nSumber    : ${manifestOnly ? 'manifest saja (tanpa D1)' : `D1 ${local ? 'lokal' : 'produksi'}`}`);
if (!manifestOnly) console.log(`Artikel   : ${published.size}`);
console.log(`Kartu OG  : ${cards.size}`);
console.log(`Manifest  : ${manifest.size}${existsSync(manifestPath) ? '' : ' (berkas tidak ada!)'}\n`);

if (!manifestOnly) {
  if (missing.length) {
    console.log(`✗ artikel tanpa kartu OG: ${missing.length}`);
    for (const s of missing) console.log(`    ${s}`);
  } else {
    console.log('✓ semua artikel punya kartu OG');
  }

  if (orphan.length) {
    console.log(`\n✗ kartu OG tanpa artikel (sisa/basi): ${orphan.length}`);
    for (const s of orphan) console.log(`    ${s}`);
  } else {
    console.log('✓ tidak ada kartu OG yatim');
  }
}

if (!existsSync(manifestPath)) {
  console.log(`\n✗ src/lib/og-manifest.ts tidak ada — og:image akan kosong di semua halaman`);
} else if (notInManifest.length || notOnDisk.length) {
  if (notInManifest.length) {
    console.log(`\n✗ kartu ada di disk tapi tidak ada di manifest: ${notInManifest.length}`);
    for (const s of notInManifest.slice(0, 10)) console.log(`    ${s}`);
  }
  if (notOnDisk.length) {
    console.log(`\n✗ manifest menyebut kartu yang tidak ada di disk: ${notOnDisk.length}`);
    for (const s of notOnDisk.slice(0, 10)) console.log(`    ${s}`);
  }
} else {
  console.log('✓ manifest selaras dengan folder');
}

/*
 * Blocking vs advisory.
 *
 * A manifest entry with no file behind it is a hard failure: the page ships an
 * `og:image` that 404s. A card that exists but is not in the manifest is softer —
 * the article simply falls back to its cover — so it only fails the full run, not
 * the deploy gate. That keeps `npm run deploy` honest about what it refuses to
 * ship without freezing releases over a cosmetic gap.
 */
const blocking =
  (existsSync(manifestPath) ? notOnDisk.length : 1) + (manifestOnly ? 0 : missing.length);
const advisory = notInManifest.length + (manifestOnly ? 0 : orphan.length);

if (blocking || advisory) {
  console.log(`\n→ jalankan: npm run og:generate  (run penuh ikut memangkas kartu yatim)\n`);
} else {
  console.log('');
}

if (blocking) {
  console.log(`✗ pemblokir deploy: ${blocking}\n`);
  process.exit(1);
}
if (advisory) {
  console.log(`! perlu dirapikan (tidak memblokir deploy): ${advisory}\n`);
  process.exit(manifestOnly ? 0 : 1);
}
process.exit(0);
