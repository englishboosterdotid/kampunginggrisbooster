export const prerender = false;

import type { APIRoute } from 'astro';
import { getDb, getPublishedPosts } from '../lib/db';
import { programs } from '../data/programs';
import { site } from '../lib/site';

const STATIC_ROUTES: { path: string; changefreq: string; priority: string }[] = [
  { path: '/', changefreq: 'weekly', priority: '1.0' },
  { path: '/program', changefreq: 'monthly', priority: '0.9' },
  { path: '/pendaftaran', changefreq: 'monthly', priority: '0.9' },
  { path: '/intake-11-januari-2027', changefreq: 'weekly', priority: '0.9' },
  { path: '/tentang', changefreq: 'yearly', priority: '0.7' },
  { path: '/blog', changefreq: 'daily', priority: '0.8' },
  { path: '/galeri', changefreq: 'monthly', priority: '0.6' },
  { path: '/kontak', changefreq: 'yearly', priority: '0.7' },
  { path: '/sekolah', changefreq: 'monthly', priority: '0.8' },
  { path: '/biaya-jadwal', changefreq: 'monthly', priority: '0.9' },
  { path: '/cek-level', changefreq: 'monthly', priority: '0.9' },
  { path: '/legalitas', changefreq: 'yearly', priority: '0.6' },
  { path: '/syarat-ketentuan', changefreq: 'monthly', priority: '0.5' },
  { path: '/kebijakan-privasi', changefreq: 'yearly', priority: '0.2' },
];

const escape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const GET: APIRoute = async ({ locals }) => {
  /*
   * Static routes used to carry `today`, which meant every marketing page
   * claimed "modified today" on every single build. A `<lastmod>` that is always
   * today carries no information — Google's own guidance is to omit it when it
   * cannot be accurate, and mass-identical values train crawlers to ignore the
   * field on the whole site, including the article dates that DO matter.
   *
   * The marketing pages are edited by hand and rarely; dropping `<lastmod>` is
   * more honest than faking freshness. Article entries below keep their real
   * timestamps, which is where the signal actually helps.
   */
  const entries: string[] = STATIC_ROUTES.map(
    (r) => `  <url>
    <loc>${site.url}${r.path === '/' ? '/' : r.path}</loc>
    <changefreq>${r.changefreq}</changefreq>
    <priority>${r.priority}</priority>
  </url>`,
  );

  for (const program of programs) {
    entries.push(`  <url>
    <loc>${site.url}/program/${program.slug}</loc>
    <changefreq>monthly</changefreq>
    <priority>0.8</priority>
  </url>`);
  }

  try {
    const posts = await getPublishedPosts(getDb(locals), 500);
    for (const post of posts) {
      const lastmod = (post.updated_at || post.published_at || post.created_at).slice(0, 10);
      entries.push(`  <url>
    <loc>${site.url}/blog/${post.slug}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>monthly</changefreq>
    <priority>0.7</priority>
  </url>`);
    }
  } catch {
    // Database not ready — still return the static portion of the sitemap.
  }

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries.join('\n')}
</urlset>`;

  return new Response(xml, {
    headers: {
      'content-type': 'application/xml; charset=utf-8',
      'cache-control': 'public, max-age=3600',
    },
  });
};
