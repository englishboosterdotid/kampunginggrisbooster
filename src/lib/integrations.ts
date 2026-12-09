/**
 * Runtime integration config.
 *
 * Credentials can come from two places:
 *   1. Environment variables / `wrangler secret put` — per deployment.
 *   2. The admin panel, stored in the D1 `settings` table.
 *
 * Values saved from the admin panel win, so a non-technical owner can rotate
 * keys without touching Cloudflare. Environment variables stay supported as a
 * fallback for CI/production provisioning.
 */
import type { APIContext } from 'astro';
import { getDb, getSettings } from './db';
import { imageKitConfig, type ImageKitEnv } from './imagekit';

export function imageKitEnvFrom(
  env: ImageKitEnv,
  settings: Record<string, string>,
): ImageKitEnv {
  return {
    IMAGEKIT_PUBLIC_KEY: settings.imagekit_public_key || env.IMAGEKIT_PUBLIC_KEY,
    IMAGEKIT_PRIVATE_KEY: settings.imagekit_private_key || env.IMAGEKIT_PRIVATE_KEY,
    IMAGEKIT_URL_ENDPOINT: settings.imagekit_url_endpoint || env.IMAGEKIT_URL_ENDPOINT,
    IMAGEKIT_FOLDER: settings.imagekit_folder || env.IMAGEKIT_FOLDER,
  };
}

/** Resolves the effective ImageKit config for the current request. */
export async function resolveImageKit(locals: APIContext['locals']) {
  const settings = await getSettings(getDb(locals));
  return imageKitConfig(imageKitEnvFrom(locals.runtime?.env ?? {}, settings));
}
