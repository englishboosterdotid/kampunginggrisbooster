#!/usr/bin/env node
/**
 * Generates a unique 1200×630 social/thumbnail image for each article.
 *
 * WHY: every imported post pointed its cover at
 * `https://tse1.mm.bing.net/th?q=<judul>` — a stock Bing thumbnail. Google
 * treats those as stock imagery and gives them no image-search value, and every
 * article ends up looking interchangeable. Nothing here is served to visitors at
 * runtime; this renders final PNGs that are committed to `public/images/og/` and
 * served as ordinary static assets from Cloudflare's edge.
 *
 * Render.com would work for this too, but it is the wrong tool: this is a batch
 * job (run once, re-run when articles change), not a request-time service. A
 * free Render service sleeps after 15 minutes and takes ~1 minute to wake, and
 * its filesystem is ephemeral, so the output would have to be pushed elsewhere
 * anyway. Running locally with `sharp` costs nothing and is deterministic.
 *
 * Design mirrors the site: navy ground, grid pattern, crimson/brand glow, the
 * article title in large type, a category chip, and the white logo lockup.
 *
 * Usage:
 *   node scripts/generate-og.mjs                    # all posts with a Bing cover
 *   node scripts/generate-og.mjs --limit 5          # try a few
 *   node scripts/generate-og.mjs --slug=<slug>      # one article
 *   node scripts/generate-og.mjs --all              # every published post
 *   node scripts/generate-og.mjs --local            # read from local D1
 */
import { execFileSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

/*
 * Remote D1 access needs CLOUDFLARE_API_TOKEN, which this repo keeps in
 * `.env.cloudflare` rather than the shell. Loaded by hand (no dotenv dependency)
 * so `node scripts/generate-og.mjs` works with no preamble. A token already in
 * the real environment always wins.
 */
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
loadEnvFile('.dev.vars');

const args = process.argv.slice(2);
const flag = (n) => args.some((a) => a === `--${n}` || a.startsWith(`--${n}=`));
const opt = (n, d = '') => {
  // Supports both `--slug value` and `--slug=value`. The `=` form is what
  // people actually type for slugs, and missing it silently widened the query
  // to every post instead of failing loudly.
  const eq = args.find((a) => a.startsWith(`--${n}=`));
  if (eq) return eq.slice(n.length + 3);
  const i = args.indexOf(`--${n}`);
  return i !== -1 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d;
};

const OUT_DIR = join(process.cwd(), 'public', 'images', 'og');
const W = 1200;
const H = 630;
const dbName = 'english-booster-db';
const local = flag('local');
const limit = Number(opt('limit', '0')) || 0;
const onlySlug = opt('slug', '');
const all = flag('all');

/* ------------------------------------------------------------------ */
/* Palette — kept in sync with the site's Tailwind theme               */
/* ------------------------------------------------------------------ */
const NAVY = '#0E1F43';
const NAVY_DEEP = '#0A1730';
const CRIMSON = '#C8102E';
const BRAND = '#2563EB';
const WHITE = '#FFFFFF';

/* ------------------------------------------------------------------ */
/* Read posts from D1                                                  */
/* ------------------------------------------------------------------ */

function query(sql) {
  const out = execFileSync(
    process.execPath,
    [
      join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
      'd1',
      'execute',
      dbName,
      local ? '--local' : '--remote',
      '--command',
      sql,
      '--json',
    ],
    { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
  );
  const start = out.indexOf('[');
  try {
    return JSON.parse(out.slice(start))[0]?.results ?? [];
  } catch {
    console.error('Gagal membaca D1:', out.slice(0, 300));
    process.exit(1);
  }
}

const where = onlySlug
  ? `slug = '${onlySlug.replace(/'/g, "''")}'`
  : all
    ? `status = 'published' AND length(trim(content)) > 0`
    : `status = 'published' AND length(trim(content)) > 0 AND cover_url LIKE '%bing.net%'`;

const posts = query(
  `SELECT slug, title, category, cover_url FROM posts WHERE ${where} ORDER BY published_at DESC LIMIT 500`,
);

if (limit > 0) posts.length = Math.min(posts.length, limit);

console.log(`\nSumber : ${local ? 'D1 lokal' : 'D1 produksi'}`);
console.log(`Target : ${posts.length} artikel\n`);

if (posts.length === 0) {
  console.log('Tidak ada artikel yang perlu diproses.\n');
  process.exit(0);
}

if (!existsSync(OUT_DIR)) mkdirSync(OUT_DIR, { recursive: true });

/* ------------------------------------------------------------------ */
/* Text helpers                                                        */
/* ------------------------------------------------------------------ */

const esc = (s) =>
  String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');

/**
 * Wraps a title into lines that fit the canvas.
 *
 * Done by hand rather than with SVG auto-wrap because the result must be stable:
 * the same title has to produce the same line breaks every run, otherwise the
 * generated file changes for no reason on a re-run.
 */
function wrap(text, maxChars, maxLines) {
  const words = String(text).split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';

  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (candidate.length > maxChars && line) {
      lines.push(line);
      line = word;
      if (lines.length === maxLines) break;
    } else {
      line = candidate;
    }
  }

  if (lines.length < maxLines && line) lines.push(line);

  // Signal truncation rather than silently dropping words.
  const consumed = lines.join(' ').split(/\s+/).length;
  if (consumed < words.length) {
    const last = lines[maxLines - 1] ?? '';
    lines[maxLines - 1] = `${last.replace(/[\s.,;:]+$/, '')}…`;
  }

  return lines;
}

/**
 * Picks a font size and wrap width so the title fills the text column.
 *
 * `chars` is derived from the real text column (1200 − 88 − 88 = 1024px) divided
 * by the measured average advance of this font at weight 800 (~0.52em). The
 * first pass used a flat guess that only filled ~55% of the column and left the
 * right half of every card empty.
 */
const TEXT_WIDTH = W - 88 * 2;

function titleMetrics(title) {
  const len = title.length;
  const plan =
    len <= 40
      ? { size: 72, lines: 3 }
      : len <= 70
        ? { size: 62, lines: 3 }
        : len <= 110
          ? { size: 52, lines: 4 }
          : { size: 44, lines: 4 };
  // 0.52em average advance, minus a small safety margin so a word is never
  // pushed flush against the right edge.
  const chars = Math.floor(TEXT_WIDTH / (plan.size * 0.52)) - 2;
  return { ...plan, chars };
}

/* ------------------------------------------------------------------ */
/* Build the SVG                                                       */
/* ------------------------------------------------------------------ */

const logoPath = join(process.cwd(), 'public', 'logo', 'eb-horizontal-white.png');
const logoBase64 = readFileSync(logoPath).toString('base64');

function buildSvg(post) {
  const { size, chars, lines } = titleMetrics(post.title);
  const wrapped = wrap(post.title, chars, lines);

  const titleTop = 250;
  const lineHeight = Math.round(size * 1.22);
  const titleSpans = wrapped
    .map(
      (line, i) =>
        `<tspan x="88" dy="${i === 0 ? 0 : lineHeight}">${esc(line)}</tspan>`,
    )
    .join('');

  const chipText = esc((post.category || 'Tips Belajar').toUpperCase());
  const chipWidth = Math.max(150, chipText.length * 13 + 44);

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="ground" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${NAVY}"/>
      <stop offset="1" stop-color="${NAVY_DEEP}"/>
    </linearGradient>
    <pattern id="grid" width="44" height="44" patternUnits="userSpaceOnUse">
      <path d="M44 0H0V44" fill="none" stroke="#ffffff" stroke-opacity="0.05" stroke-width="1"/>
    </pattern>
    <radialGradient id="glowA" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${CRIMSON}" stop-opacity="0.55"/>
      <stop offset="1" stop-color="${CRIMSON}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="glowB" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="${BRAND}" stop-opacity="0.45"/>
      <stop offset="1" stop-color="${BRAND}" stop-opacity="0"/>
    </radialGradient>
    <linearGradient id="accent" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="${CRIMSON}"/>
      <stop offset="1" stop-color="#F0613F"/>
    </linearGradient>
  </defs>

  <rect width="${W}" height="${H}" fill="url(#ground)"/>
  <rect width="${W}" height="${H}" fill="url(#grid)"/>
  <circle cx="1080" cy="70" r="300" fill="url(#glowA)"/>
  <circle cx="120" cy="600" r="280" fill="url(#glowB)"/>

  <!-- accent bar -->
  <rect x="88" y="150" width="86" height="8" rx="4" fill="url(#accent)"/>

  <!-- category chip -->
  <g transform="translate(88, 180)">
    <rect width="${chipWidth}" height="42" rx="21" fill="#ffffff" fill-opacity="0.12"/>
    <text x="${chipWidth / 2}" y="27" text-anchor="middle"
      font-family="'Plus Jakarta Sans', 'Segoe UI', Arial, sans-serif"
      font-size="17" font-weight="700" letter-spacing="1.6" fill="#ffffff" fill-opacity="0.85">${chipText}</text>
  </g>

  <!-- title -->
  <text x="88" y="${titleTop + size * 0.78}"
    font-family="'Plus Jakarta Sans', 'Segoe UI', Arial, sans-serif"
    font-size="${size}" font-weight="800" fill="${WHITE}" letter-spacing="-1">${titleSpans}</text>

  <!-- footer rule -->
  <rect x="88" y="${H - 120}" width="${W - 176}" height="1" fill="#ffffff" fill-opacity="0.14"/>

  <!-- logo -->
  <image x="88" y="${H - 96}" width="206" height="48" preserveAspectRatio="xMinYMid meet"
    href="data:image/png;base64,${logoBase64}"/>

  <!-- site label -->
  <text x="${W - 88}" y="${H - 62}" text-anchor="end"
    font-family="'Plus Jakarta Sans', 'Segoe UI', Arial, sans-serif"
    font-size="21" font-weight="600" fill="#ffffff" fill-opacity="0.55">kampunginggrisbooster.com</text>
</svg>`;
}

/* ------------------------------------------------------------------ */
/* Render                                                             */
/* ------------------------------------------------------------------ */

/**
 * Composites the SVG over a subtly transformed photo.
 *
 * The source thumbnail is kept but treated — grayscale, darkened, blurred — so
 * the card is clearly derived from the article yet visually distinct from the
 * original stock image. Without that, the output would just be the Bing photo
 * with text on top, which is exactly the "duplicate stock image" signal we are
 * trying to avoid.
 *
 * `position: 'attention'` lets sharp pick the most interesting crop region
 * instead of blindly centring.
 */
async function render(post) {
  const svg = Buffer.from(buildSvg(post));
  const outPath = join(OUT_DIR, `${post.slug}.png`);

  let base = null;
  const cover = String(post.cover_url ?? '').trim();

  // Only a remote source photo is worth treating. Once a post already points at
  // a generated `/images/og/…png`, re-reading it would feed the card back into
  // itself and the image would get darker on every run.
  const usable = /^https?:\/\//i.test(cover) && !cover.includes('/images/og/');

  if (usable) {
    try {
      const res = await fetch(cover, { signal: AbortSignal.timeout(15000) });
      if (res.ok) {
        const buf = Buffer.from(await res.arrayBuffer());
        base = await sharp(buf)
          .resize(W, H, { fit: 'cover', position: 'attention' })
          .grayscale()
          .blur(1.2)
          .modulate({ brightness: 0.55 })
          .toBuffer();
      }
    } catch {
      /* fall through to the plain ground */
    }
  }

  if (!base) {
    base = await sharp({
      create: { width: W, height: H, channels: 3, background: NAVY },
    })
      .png()
      .toBuffer();
  }

  await sharp(base)
    .composite([{ input: svg, top: 0, left: 0 }])
    .png({ compressionLevel: 9, palette: true })
    .toFile(outPath);

  return outPath;
}

let ok = 0;
const failed = [];

for (const [i, post] of posts.entries()) {
  const label = `[${i + 1}/${posts.length}] ${post.slug}`;
  try {
    await render(post);
    ok++;
    if ((i + 1) % 10 === 0 || posts.length <= 20) console.log(`${label} ✓`);
  } catch (err) {
    failed.push({ slug: post.slug, error: err instanceof Error ? err.message : String(err) });
    console.log(`${label} ✗ ${err instanceof Error ? err.message : err}`);
  }
}

console.log(`\n──────────── ringkasan ────────────`);
console.log(`  dibuat : ${ok}`);
console.log(`  gagal  : ${failed.length}`);

/*
 * Prune cards whose article no longer renders (deleted, unpublished, or still
 * empty). Only safe on a full run — with `--limit` or `--slug` `posts` is a
 * subset, so pruning would wipe every card not in that subset.
 */
if (!limit && !onlySlug) {
  const live = new Set(posts.map((p) => `${p.slug}.png`));
  const removed = [];
  for (const file of readdirSync(OUT_DIR)) {
    if (!file.endsWith('.png') || live.has(file)) continue;
    unlinkSync(join(OUT_DIR, file));
    removed.push(file);
  }
  if (removed.length) {
    const preview = removed.slice(0, 3).join(', ') + (removed.length > 3 ? ', …' : '');
    console.log(`  dibuang: ${removed.length} (${preview})`);
  }
}

console.log(`  folder : public/images/og/`);

/*
 * Write the slug manifest that `src/lib/og.ts` imports.
 *
 * This used to be `import.meta.glob('/public/images/og/*.png', { query: '?url' })`
 * inside `og.ts`. That form is broken on Windows: Vite expands a publicDir glob
 * into specifiers like `../../../../../d:/…/public/images/og/x.png?url`, and
 * Rollup cannot resolve any of them — the build dies on the first entry it
 * reports, which makes it look like one bad PNG when the whole set fails.
 *
 * A generated plain array removes the resolution step entirely: the build just
 * bundles a list of strings. It is also the honest source of truth, because it
 * is read from the folder *after* pruning — a slug only appears if its card
 * actually exists on disk.
 *
 * Written even on `--limit`/`--slug` runs (where pruning is skipped) so the
 * manifest never goes stale relative to the folder.
 */
const manifestSlugs = readdirSync(OUT_DIR)
  .filter((f) => f.endsWith('.png'))
  .map((f) => f.slice(0, -'.png'.length))
  .sort();

const manifestPath = join(process.cwd(), 'src', 'lib', 'og-manifest.ts');
const manifestLines = [
  '// AUTO-GENERATED by scripts/generate-og.mjs — do not edit by hand.',
  '// Regenerate with `npm run og:generate`.',
  '//',
  '// Every slug below has a real card at public/images/og/<slug>.png.',
  '// `scripts/check-og.mjs` fails if this list and the folder disagree.',
  'export const OG_SLUGS: readonly string[] = [',
  ...manifestSlugs.map((s) => `  ${JSON.stringify(s)},`),
  '];',
  '',
];
writeFileSync(manifestPath, manifestLines.join('\n'), 'utf8');
console.log(`  manifest: src/lib/og-manifest.ts (${manifestSlugs.length} slug)`);

if (failed.length) {
  for (const f of failed.slice(0, 10)) console.log(`   • ${f.slug} — ${f.error}`);
  process.exitCode = 1;
}
console.log('');
