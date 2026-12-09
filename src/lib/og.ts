/**
 * Maps an article slug to its generated social card, if one exists.
 *
 * `scripts/generate-og.mjs` writes `public/images/og/<slug>.png` and then writes
 * the slug list to `./og-manifest.ts`. This module only reads that list — it
 * never touches the filesystem, which matters because the Pages Worker has no
 * disk and the build must stay deterministic.
 *
 * Why a generated manifest instead of `import.meta.glob('/public/…')`:
 * Vite expands a publicDir glob into specifiers like
 * `../../../../../d:/…/public/images/og/x.png?url` on Windows, and Rollup fails
 * to resolve every one of them — the build reports only the first, so it reads
 * like a single missing image when the entire set is unresolvable. An imported
 * array of strings has no resolution step and cannot fail that way.
 *
 * The manifest is a build artifact, not a source file: regenerate it with
 * `npm run og:generate` after adding or removing articles.
 */
import { OG_SLUGS } from './og-manifest';

/** slug → public path, e.g. `beasiswa-lpdp` → `/images/og/beasiswa-lpdp.png` */
const bySlug = new Map<string, string>(
  OG_SLUGS.map((slug) => [slug, `/images/og/${slug}.png`]),
);

/**
 * Returns the generated card path for a slug, or an empty string.
 *
 * Callers fall back to the article's own cover when this is empty, so a post
 * added after the last generator run still gets a usable `og:image` instead of
 * a broken one.
 */
export function ogImageForSlug(slug: string | null | undefined): string {
  if (!slug) return '';
  return bySlug.get(slug) ?? '';
}

/** How many cards are available — handy for build-time diagnostics. */
export const ogImageCount = bySlug.size;
