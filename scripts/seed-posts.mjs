#!/usr/bin/env node
/**
 * Seed starter blog articles into D1.
 *
 *   node scripts/seed-posts.mjs             # local
 *   node scripts/seed-posts.mjs --remote    # production
 *
 * Article bodies live in scripts/content/*.md so they stay readable and can be
 * edited without touching this script. Re-running is safe: posts are upserted
 * by slug.
 */
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';

const remote = process.argv.includes('--remote');
const dbName = 'english-booster-db';

const contentDir = new URL('./content/', import.meta.url);
const manifest = JSON.parse(readFileSync(new URL('posts.json', contentDir), 'utf8'));

/** Escape a value for a single-quoted SQL string literal. */
const q = (value) => `'${String(value).replace(/'/g, "''")}'`;

const rows = manifest.posts.map((post, index) => {
  const body = readFileSync(new URL(post.file, contentDir), 'utf8').trim();
  const published = new Date(Date.now() - post.daysAgo * 86_400_000)
    .toISOString()
    .slice(0, 19)
    .replace('T', ' ');

  return `(
    ${q(post.slug)}, ${q(post.title)}, ${q(post.excerpt)}, ${q(body)},
    ${q(post.category)}, ${q(post.tags)}, 'published',
    'Tim Akademik English Booster', ${index === 0 ? 1 : 0}, ${q(published)},
    ${q(post.cover ?? '')}, ${q(post.coverAlt ?? '')}
  )`;
});

const sql = `
INSERT INTO posts
  (slug, title, excerpt, content, category, tags, status, author, featured, published_at,
   cover_url, cover_alt)
VALUES
  ${rows.join(',\n  ')}
ON CONFLICT(slug) DO UPDATE SET
  title = excluded.title,
  excerpt = excluded.excerpt,
  content = excluded.content,
  category = excluded.category,
  tags = excluded.tags,
  status = excluded.status,
  cover_url = excluded.cover_url,
  cover_alt = excluded.cover_alt,
  updated_at = datetime('now');
`;

const wranglerBin = fileURLToPath(new URL('../node_modules/wrangler/bin/wrangler.js', import.meta.url));

console.log(`→ Menulis ${rows.length} artikel ke D1 (${remote ? 'remote' : 'local'})…`);

try {
  execFileSync(
    process.execPath,
    [wranglerBin, 'd1', 'execute', dbName, remote ? '--remote' : '--local', '--command', sql],
    { stdio: 'inherit' },
  );
  console.log(`\n✔ ${rows.length} artikel siap. Buka /blog untuk melihatnya.`);
} catch {
  console.error('\n✖ Gagal menulis artikel. Pastikan tabel sudah dibuat (npm run db:init).');
  process.exit(1);
}
