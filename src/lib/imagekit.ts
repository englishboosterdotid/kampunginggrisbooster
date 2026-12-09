/**
 * ImageKit integration.
 *
 * Uploads are done **directly from the browser** using ImageKit's signature
 * auth scheme. The private key never leaves the Worker; it is only used to
 * compute a short-lived HMAC signature.
 *
 * Docs: https://imagekit.io/docs/api-reference/upload-file/upload-file
 */

export type ImageKitEnv = {
  IMAGEKIT_PUBLIC_KEY?: string;
  IMAGEKIT_PRIVATE_KEY?: string;
  IMAGEKIT_URL_ENDPOINT?: string;
  IMAGEKIT_FOLDER?: string;
};

/**
 * Template values shipped in `.dev.vars.example` are non-empty strings, so a
 * plain truthiness check would treat them as real credentials and surface a
 * confusing 403 from ImageKit. Detect them and fall back to the setup notice.
 */
function looksLikePlaceholder(...values: string[]): boolean {
  return values.some((v) => /x{6,}/i.test(v) || /your[_-]?imagekit/i.test(v));
}

export function imageKitConfig(env: ImageKitEnv) {
  const urlEndpoint = (env.IMAGEKIT_URL_ENDPOINT ?? '').replace(/\/+$/, '');
  const publicKey = env.IMAGEKIT_PUBLIC_KEY ?? '';
  const privateKey = env.IMAGEKIT_PRIVATE_KEY ?? '';
  return {
    publicKey,
    privateKey,
    urlEndpoint,
    folder: env.IMAGEKIT_FOLDER ?? '/english-booster/blog',
    configured:
      Boolean(publicKey && privateKey && urlEndpoint) &&
      !looksLikePlaceholder(publicKey, privateKey, urlEndpoint),
  };
}

async function hmacSha1Hex(key: string, message: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(key),
    { name: 'HMAC', hash: 'SHA-1' },
    false,
    ['sign'],
  );
  const sig = await crypto.subtle.sign('HMAC', cryptoKey, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Build the three values ImageKit expects on a direct upload.
 * token / expire / signature are single-use and valid for `ttlSeconds`.
 */
export async function createUploadAuth(privateKey: string, ttlSeconds = 60 * 30) {
  const token = crypto.randomUUID().replace(/-/g, '');
  const expire = Math.floor(Date.now() / 1000) + ttlSeconds;
  const signature = await hmacSha1Hex(privateKey, token + expire);
  return { token, expire, signature };
}

/**
 * Append ImageKit transformation params to a stored URL.
 * Used to serve correctly sized, auto-format (AVIF/WebP) covers.
 */
export function ikTransform(url: string | null | undefined, width: number, height?: number): string {
  if (!url) return '';
  if (!url.includes('ik.imagekit.io')) return url;
  const tr = ['f-auto', `w-${width}`];
  if (height) tr.push(`h-${height}`, 'c-maintain_ratio');
  tr.push('q-82');
  const separator = url.includes('?') ? '&' : '?';
  return `${url}${separator}tr=${tr.join(',')}`;
}

/** List recently uploaded files (server-side, uses private key). */
export async function listImageKitFiles(
  privateKey: string,
  limit = 40,
  folder?: string,
): Promise<{ url: string; thumbnail: string; name: string; fileId: string; size: number; createdAt: string }[]> {
  const params = new URLSearchParams({ limit: String(limit), sort: 'DESC_CREATED' });
  if (folder) params.set('path', folder);

  const res = await fetch(`https://api.imagekit.io/v1/files?${params}`, {
    headers: {
      Authorization: `Basic ${btoa(`${privateKey}:`)}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) throw new Error(`ImageKit list failed (${res.status}): ${await res.text()}`);

  const files = (await res.json()) as any[];
  return files
    .filter((f) => f.type === 'image')
    .map((f) => ({
      fileId: f.fileId,
      name: f.name,
      url: f.url,
      thumbnail: f.thumbnail ?? f.url,
      size: f.size,
      createdAt: f.createdAt,
    }));
}

/** Delete a file by its ImageKit fileId. */
export async function deleteImageKitFile(privateKey: string, fileId: string): Promise<boolean> {
  const res = await fetch(`https://api.imagekit.io/v1/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Basic ${btoa(`${privateKey}:`)}` },
  });
  return res.ok;
}
