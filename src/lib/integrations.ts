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
import { midtransConfig, type MidtransConfig, type MidtransEnv } from './midtrans';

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


export function midtransEnvFrom(
  env: MidtransEnv,
  settings: Record<string, string>,
): MidtransEnv {
  const settingsComplete = Boolean(settings.midtrans_server_key?.trim() && settings.midtrans_client_key?.trim());
  const envComplete = Boolean(
    (env.midtrans_server_key || env.MIDTRANS_SERVER_KEY)?.trim() &&
      (env.midtrans_client_key || env.MIDTRANS_CLIENT_KEY)?.trim(),
  );
  // Satu sumber utuh agar environment tidak tercampur: settings admin yang
  // lengkap menang; bila belum lengkap, pasangan key Cloudflare dipakai utuh.
  // Ini mencegah seed midtrans_is_production='0' menimpa env production.
  if (settingsComplete || !envComplete) {
    return {
      midtrans_server_key: settings.midtrans_server_key || env.midtrans_server_key || env.MIDTRANS_SERVER_KEY,
      midtrans_client_key: settings.midtrans_client_key || env.midtrans_client_key || env.MIDTRANS_CLIENT_KEY,
      midtrans_is_production: settingsComplete
        ? settings.midtrans_is_production
        : settings.midtrans_is_production || env.midtrans_is_production || env.MIDTRANS_IS_PRODUCTION,
    };
  }
  return {
    MIDTRANS_SERVER_KEY: env.midtrans_server_key || env.MIDTRANS_SERVER_KEY,
    MIDTRANS_CLIENT_KEY: env.midtrans_client_key || env.MIDTRANS_CLIENT_KEY,
    MIDTRANS_IS_PRODUCTION: env.midtrans_is_production || env.MIDTRANS_IS_PRODUCTION,
  };
}

/** Settings admin menang; environment Cloudflare menjadi fallback. */
export async function resolveMidtrans(locals: APIContext['locals']): Promise<MidtransConfig> {
  const settings = await getSettings(getDb(locals));
  return midtransConfig(midtransEnvFrom(locals.runtime?.env ?? {}, settings));
}

export function resolveMidtransFromSettings(
  locals: APIContext['locals'],
  settings: Record<string, string>,
): MidtransConfig {
  return midtransConfig(midtransEnvFrom(locals.runtime?.env ?? {}, settings));
}

export function canonicalOrigin(locals: APIContext['locals'], fallback: string): string {
  const configured = (locals.runtime?.env?.SITE_URL ?? '').trim().replace(/\/$/, '');
  return configured.startsWith('https://') ? configured : fallback;
}
