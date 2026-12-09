#!/usr/bin/env node
/**
 * Audits internal links inside article bodies.
 *
 * WHY: internal linking is only worth having if it is *correct*. With 159 titles
 * imported from a spreadsheet, the easy mistake is to link to an article that is
 * still empty — every one of those renders as a 404, which wastes crawl budget
 * and tells Google the site is broken. This script catches that before deploy.
 *
 * It checks, per article:
 *   1. Every `/blog/<slug>` target exists AND has a body (non-empty).
 *   2. Outgoing internal link count is within a healthy band.
 *   3. Whether the article is orphaned (nobody links to it).
 *
 * The orphan check is the interesting one: an article that no other article links
 * to is reachable only from /blog listings and the sitemap, so it receives far
 * less of the site's internal PageRank.
 *
 * Usage:
 *   node scripts/check-links.mjs              # audit production D1
 *   node scripts/check-links.mjs --local      # audit local D1
 *   node scripts/check-links.mjs --min 2 --max 8
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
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
const local = args.includes('--local');
const opt = (n, d) => {
  const i = args.indexOf(`--${n}`);
  return i !== -1 && args[i + 1] ? Number(args[i + 1]) : d;
};
// 2–8 outgoing links per article is the band where a link still reads as a
// recommendation rather than as link spam.
const MIN = opt('min', 2);
const MAX = opt('max', 8);

function wrangler(argv) {
  const candidates = [
    join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler-dist.mjs'),
    join(process.cwd(), 'node_modules', 'wrangler', 'bin', 'wrangler.js'),
  ];
  const entry = candidates.find(existsSync);
  return execFileSync(process.execPath, [entry, ...argv], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    maxBuffer: 64 * 1024 * 1024,
  });
}

const out = wrangler([
  'd1',
  'execute',
  'english-booster-db',
  local ? '--local' : '--remote',
  '--command',
  /* `noindex` archives are intentionally excluded: discovery surfaces must not
   * point crawlers at them. A link that does point at one is reported below. */
  `SELECT id, slug, title, category, content, status, published_at, created_at
   FROM posts WHERE status = 'published' AND noindex = 0`,
  '--json',
]);
const rows = JSON.parse(out.slice(out.indexOf('[')))[0].results ?? [];

const filled = new Map(
  rows.filter((r) => (r.content ?? '').trim().length > 0).map((r) => [r.slug, r]),
);
const empty = rows.filter((r) => !(r.content ?? '').trim().length);

/* ------------------------------------------------------------------ */
/* Parse links out of Markdown                                         */
/* ------------------------------------------------------------------ */

/** Markdown inline links `[text](/blog/slug)` plus bare `<a href>` if any slip in. */
function extractLinks(md) {
  const found = [];
  const mdRe = /\[([^\]]*)\]\(\s*(\/[^)\s]*)\s*(?:"[^"]*")?\s*\)/g;
  let m;
  while ((m = mdRe.exec(md))) found.push({ text: m[1], href: m[2] });
  const htmlRe = /<a\s[^>]*href=["']([^"']+)["']/gi;
  while ((m = htmlRe.exec(md))) found.push({ text: '', href: m[1] });
  return found;
}

const inbound = new Map();
const issues = { broken: [], emptyTarget: [], tooFew: [], tooMany: [], orphans: [] };

for (const [slug, post] of filled) {
  const links = extractLinks(post.content).filter((l) => l.href.startsWith('/'));

  for (const link of links) {
    const target = link.href.replace(/^\/blog\//, '').replace(/[#?].*$/, '').replace(/\/$/, '');

    if (link.href.startsWith('/blog/')) {
      if (!rows.some((r) => r.slug === target)) {
        issues.broken.push({ from: slug, href: link.href, reason: 'slug tidak ada' });
        continue;
      }
      if (!filled.has(target)) {
        issues.emptyTarget.push({ from: slug, href: link.href });
        continue;
      }
      inbound.set(target, (inbound.get(target) ?? 0) + 1);
    }
  }

  if (links.length < MIN) issues.tooFew.push({ slug, n: links.length });
  if (links.length > MAX) issues.tooMany.push({ slug, n: links.length });
}

/*
 * Related-posts block: 3 inbound links the audit used to ignore.
 *
 * `src/pages/blog/[slug].astro` renders `getRelatedPosts(db, category, id, 3)`
 * on every article, which is a real internal link in the delivered HTML. Counting
 * only Markdown links made the orphan figure overstated — 35 "orphans" when most
 * of them were already receiving three links each from that block.
 *
 * This mirrors that query exactly, including the id-based OFFSET that rotates
 * the window. Mirroring rather than approximating matters: the rotation is what
 * decides whether an older article is ever surfaced, so an audit that assumed
 * "3 newest" would certify a link the page no longer renders — or miss the
 * starvation the rotation was introduced to fix.
 */
const relatedInbound = new Map();
const pool = [...filled.values()];

const byCategory = new Map();
for (const p of pool) {
  if (!byCategory.has(p.category)) byCategory.set(p.category, 0);
  byCategory.set(p.category, byCategory.get(p.category) + 1);
}

for (const post of pool) {
  const inCategory = byCategory.get(post.category) ?? 0;
  const span = Math.max(1, inCategory - 3);
  const offset = Math.abs(Number(post.id) || 0) % span;

  const picks = pool
    .filter((p) => p.id !== post.id)
    .sort((a, b) => {
      const aCat = a.category === post.category ? 1 : 0;
      const bCat = b.category === post.category ? 1 : 0;
      if (aCat !== bCat) return bCat - aCat;
      const aDate = String(a.published_at ?? a.created_at ?? '');
      const bDate = String(b.published_at ?? b.created_at ?? '');
      return bDate.localeCompare(aDate);
    })
    .slice(offset, offset + 3);

  for (const p of picks) {
    relatedInbound.set(p.slug, (relatedInbound.get(p.slug) ?? 0) + 1);
  }
}

for (const slug of filled.keys()) {
  // Orphan only if nothing links to it in prose AND no related block surfaces it.
  if (!inbound.has(slug) && !relatedInbound.has(slug)) {
    issues.orphans.push({ slug, related: relatedInbound.get(slug) ?? 0 });
  }
}

/* ------------------------------------------------------------------ */
/* Report                                                             */
/* ------------------------------------------------------------------ */

const total = filled.size;
console.log(`\nSumber : ${local ? 'D1 lokal' : 'D1 produksi'}`);
console.log(`Artikel berisi : ${total}`);
console.log(`Artikel kosong : ${empty.length}\n`);

const LIMIT = args.some((a) => a === '--all') ? Infinity : 12;
const section = (label, list, fmt) => {
  if (!list.length) {
    console.log(`✓ ${label}: 0`);
    return;
  }
  console.log(`✗ ${label}: ${list.length}`);
  for (const item of list.slice(0, LIMIT)) console.log(`    ${fmt(item)}`);
  if (list.length > LIMIT) console.log(`    … dan ${list.length - LIMIT} lainnya (pakai --all)`);
};

section('link rusak (slug tidak ada)', issues.broken, (i) => `${i.from} → ${i.href} (${i.reason})`);
section('link ke artikel kosong (jadi 404)', issues.emptyTarget, (i) => `${i.from} → ${i.href}`);
section(`artikel dengan < ${MIN} link keluar`, issues.tooFew, (i) => `${i.slug} (${i.n})`);
section(`artikel dengan > ${MAX} link keluar`, issues.tooMany, (i) => `${i.slug} (${i.n})`);
section('artikel yatim (tidak ada yang menautkan)', issues.orphans, (i) => i.slug);

const blocking = issues.broken.length + issues.emptyTarget.length;
console.log(
  `\n──────────── ringkasan ────────────\n  masalah yang memblokir deploy : ${blocking}\n  total tautan internal         : ${[...inbound.values()].reduce((a, b) => a + b, 0)}\n`,
);

if (blocking > 0) process.exitCode = 1;
