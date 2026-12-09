#!/usr/bin/env node
/**
 * sync-files-from-d1.mjs — makes content/posts/*.md mirror the live article body.
 *
 * WHY: the admin panel writes to D1, not to Markdown files. After an editorial
 * edit made in the browser, `npm run audit:content` correctly reports the file as
 * STALE — the file is a backup of an older body, not the article the public sees.
 * This script copies D1's body back into the file while leaving frontmatter alone.
 *
 * It never creates or deletes articles, and never touches frontmatter fields.
 * Run with `--dry` to see which files would change.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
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
const dir = join(root, 'content', 'posts');

const out = execFileSync(
  process.execPath,
  [
    wrangler,
    'd1',
    'execute',
    'english-booster-db',
    '--remote',
    '--json',
    '--command',
    `SELECT slug, content FROM posts WHERE length(trim(content)) > 0`,
  ],
  { encoding: 'utf8', env: process.env, maxBuffer: 64 * 1024 * 1024 },
);
const rows = JSON.parse(out.slice(out.indexOf('[')))[0].results ?? [];
const bySlug = new Map(rows.map((r) => [r.slug, String(r.content ?? '')]));

/** Same extraction as sync-report.mjs, so CRLF alone is not treated as stale. */
function bodyOf(raw) {
  const parts = raw.replace(/^\uFEFF/, '').split(/^---\s*$/m);
  return parts.length >= 3 ? parts.slice(2).join('---').trim() : raw.trim();
}

/** Keep the frontmatter block byte-for-byte; replace only the body after it. */
function rewriteBody(raw, content) {
  const lines = raw.replace(/^\uFEFF/, '').split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return `${content.trim()}\n`;
  const end = lines.findIndex((line, i) => i > 0 && line.trim() === '---');
  if (end === -1) return `${content.trim()}\n`;
  const front = lines.slice(0, end + 1).join('\n');
  return `${front}\n\n${content.trim()}\n`;
}

let changed = 0;
for (const file of readdirSync(dir).filter((f) => f.endsWith('.md'))) {
  const slug = file.replace(/\.md$/, '');
  if (!bySlug.has(slug)) continue;
  const path = join(dir, file);
  const current = readFileSync(path, 'utf8');
  const liveBody = bySlug.get(slug).trim();
  if (bodyOf(current) === liveBody) continue;
  const next = rewriteBody(current, liveBody);
  changed += 1;
  console.log(`${dry ? 'dry   ' : 'ubah  '}${slug}`);
  if (!dry) writeFileSync(path, next, 'utf8');
}

console.log(`\n${changed} berkas ${dry ? 'akan diperbarui' : 'diperbarui'} dari D1.`);
if (dry) console.log('Mode dry-run: tidak ada yang ditulis.');
