import { defineConfig } from 'astro/config';
import cloudflare from '@astrojs/cloudflare';

// https://astro.build/config
export default defineConfig({
  site: 'https://kampunginggrisbooster.com',

  // Marketing pages are prerendered (fast + SEO friendly).
  // Pages that read D1 (home, blog, admin, api) opt out with `export const prerender = false`.
  output: 'static',

  adapter: cloudflare({
    // ImageKit already handles optimisation for blog covers, so we keep the
    // build lean and avoid shipping sharp / Cloudflare Images bindings.
    imageService: 'passthrough',
    // _routes.json has a 100-rule Cloudflare limit; the many OG image files
    // exhaust the automatic exclude list before prerendered program pages.
    // Extended excludes are always kept, so pin static trees + program pages.
    routes: {
      extend: {
        exclude: [
          { pattern: '/program/*' },
          { pattern: '/images/*' },
          { pattern: '/downloads/*' },
          { pattern: '/styles/*' },
          { pattern: '/logo/*' },
          { pattern: '/sekolah' },
          { pattern: '/biaya-jadwal' },
          { pattern: '/cek-level' },
          { pattern: '/legalitas' },
          { pattern: '/galeri' },
          { pattern: '/tentang' },
          { pattern: '/kontak' },
        ],
      },
    },
  }),

  /*
   * No Tailwind Vite plugin here on purpose.
   *
   * Astro's CSS pipeline was silently dropping the stylesheet: prerendered HTML
   * shipped with no `<link rel="stylesheet">` and no `<style>` block, while the
   * build still exited 0. A minimal test page importing only `global.css`
   * reproduced it, so it was not the Tailwind plugin's doing — but the practical
   * result was the same: a completely unstyled site behind a green build.
   *
   * `npm run css:build` (scripts/css-build.mjs) now compiles Tailwind straight to
   * `public/styles/site.css`, which Astro copies as an ordinary static asset and
   * the layout links by a fixed path. If that step fails it fails loudly, before
   * the Astro build, instead of quietly producing no CSS.
   */

  build: {
    /*
     * `format: 'file'` writes `dist/tentang.html` instead of `dist/tentang/index.html`.
     *
     * WHY: with the default ('directory'), Cloudflare Pages serves the directory
     * form and 308-redirects `/tentang` → `/tentang/`. But the SSR pages (/blog,
     * /pendaftaran) answer at the no-slash URL, and the sitemap and every
     * `<link rel="canonical">` are generated without a trailing slash. So the site
     * shipped two URL shapes at once, and its own canonical tag pointed at a URL
     * that redirected — 11 prerendered pages each cost a needless hop.
     *
     * 'file' gives every page the same shape: no trailing slash, no redirect, and
     * the sitemap/canonical values already in place become literally correct.
     */
    format: 'file',
  },

  compressHTML: true,
});
