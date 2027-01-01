// Cloudflare Pages _routes.json: max 100 combined rules, no overlapping
// splats. The Astro adapter lists every public file (49 OG cards etc.) as its
// own exclude rule, exhausting the limit before prerendered program pages —
// they then fall into the SSR worker and 404. Compact excludes to wildcard
// trees + prerendered page paths after each build.
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// fileURLToPath (not .pathname) — .pathname yields "/D:/..." on Windows drives.
const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const routesPath = path.join(dist, '_routes.json');
const routes = JSON.parse(readFileSync(routesPath, 'utf8'));

const trees = ['/_astro/*', '/images/*', '/downloads/*', '/styles/*', '/logo/*'];
const underTree = (p) => trees.some((t) => p.startsWith(t.slice(0, -1)));

// Prerendered pages in dist (file format: tentang.html -> /tentang).
const pages = [];
const walk = (dir, prefix) => {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      if (!['_astro', 'images', 'downloads', 'styles', 'logo'].includes(name)) walk(full, `${prefix}/${name}`);
    } else if (name.endsWith('.html')) {
      pages.push(`${prefix}/${name.slice(0, -5)}`);
    }
  }
};
walk(dist, '');

const keep = new Set([...trees, ...pages]);
for (const rule of routes.exclude ?? []) {
  if (!underTree(rule) && !rule.includes('*')) keep.add(rule);
}
// Drop rules already covered by a wildcard tree or duplicated by a page rule.
const exclude = [...keep].filter(
  (rule) => trees.includes(rule) || !underTree(rule),
).sort();

const out = { version: 1, include: ['/*'], exclude };
if (out.include.length + out.exclude.length > 100) {
  throw new Error(`_routes.json still over limit: ${out.include.length + out.exclude.length}`);
}
writeFileSync(routesPath, JSON.stringify(out, null, 2) + '\n');
console.log(`_routes.json compacted: ${out.include.length} include, ${out.exclude.length} exclude`);
