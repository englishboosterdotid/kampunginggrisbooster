#!/usr/bin/env node
/**
 * check-css.mjs — fails the build if the stylesheet is missing or unlinked.
 *
 * WHY THIS EXISTS: this exact failure shipped to production. `astro build` dropped
 * the stylesheet, emitted prerendered HTML with no `<link rel="stylesheet">`, exited
 * 0, and every existing check stayed green — because none of them looked at CSS.
 * The site went live as unstyled HTML and nobody noticed until someone opened it.
 *
 * A build that succeeds is not evidence the site works. This asserts the three
 * things that must hold, in the order they can break:
 *
 *   1. the compiled file exists and is not a stub
 *   2. the manifest points at that exact file
 *   3. a real prerendered page actually links it
 *
 * Exit 1 on any failure so it can gate a deploy.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const root = process.cwd();
const problems = [];

/* 1. compiled stylesheet */
const cssDir = join(root, 'public', 'styles');
const cssFiles = existsSync(cssDir) ? readdirSync(cssDir).filter((f) => /^site\.[a-f0-9]+\.css$/.test(f)) : [];

if (!cssFiles.length) {
  problems.push('public/styles/site.<hash>.css tidak ada — jalankan `npm run css:build`');
} else if (cssFiles.length > 1) {
  problems.push(`lebih dari satu stylesheet ber-hash (harus dipangkas): ${cssFiles.join(', ')}`);
}

let cssName = null;
if (cssFiles.length) {
  cssName = cssFiles[0];
  const size = statSync(join(cssDir, cssName)).size;
  const css = readFileSync(join(cssDir, cssName), 'utf8');
  if (size < 20_000) problems.push(`${cssName} hanya ${(size / 1024).toFixed(1)} KB — kemungkinan hanya preflight`);
  if (!css.includes('#site-header')) problems.push(`${cssName} tidak memuat aturan komponen (Header)`);
}

/* 2. manifest agrees with the file on disk */
const manifestPath = join(root, 'src', 'lib', 'css-manifest.ts');
if (!existsSync(manifestPath)) {
  problems.push('src/lib/css-manifest.ts tidak ada');
} else if (cssName) {
  const m = readFileSync(manifestPath, 'utf8').match(/SITE_CSS\s*=\s*"([^"]+)"/);
  if (!m) problems.push('css-manifest.ts tidak mengekspor SITE_CSS');
  else if (m[1] !== `/styles/${cssName}`) {
    problems.push(`manifest menunjuk ${m[1]}, berkas sebenarnya /styles/${cssName}`);
  }
}

/* 3. a prerendered page links it */
const candidates = ['dist/tentang.html', 'dist/kontak.html', 'dist/404.html'];
const page = candidates.find((p) => existsSync(join(root, p)));
if (!page) {
  problems.push('tidak ada HTML hasil build untuk diperiksa (sudah `astro build`?)');
} else if (cssName) {
  const html = readFileSync(join(root, page), 'utf8');
  if (!html.includes(`/styles/${cssName}`)) {
    problems.push(`${page} tidak menautkan /styles/${cssName} — halaman akan tampil tanpa gaya`);
  }
}

console.log('\nPemeriksaan CSS');
if (cssName) console.log(`  berkas   : ${cssName} (${(statSync(join(cssDir, cssName)).size / 1024).toFixed(1)} KB)`);
if (page) console.log(`  halaman  : ${page}`);

if (problems.length) {
  console.log('');
  for (const p of problems) console.log(`  ✗ ${p}`);
  console.log('\n→ deploy dibatalkan: situs akan tampil tanpa CSS.\n');
  process.exit(1);
}

console.log('  ✓ stylesheet ada, manifest cocok, halaman menautkannya\n');
