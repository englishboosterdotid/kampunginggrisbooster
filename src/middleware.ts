import { defineMiddleware } from 'astro:middleware';
import { alertFailure } from './lib/alert';
import { sessionCookie, verifySessionToken } from './lib/auth';
import { getDb } from './lib/db';
import { resolveLegacyRedirect, resolveRedirect } from './lib/redirects';

/** Routes that never require a session. */
const PUBLIC_API = new Set([
  '/api/auth/login',
  '/api/contact',
  '/api/setup',
  '/api/health',
  '/api/imagekit/webhook',
  // Midtrans calls this unauthenticated; the SHA-512 signature is the
  // authentication mechanism (verified inside the route).
  '/api/payments/notification',
  // Checkout must work for visitors who are not logged in.
  '/api/payments/create',
  '/api/registration',
  // Invitee has no account yet; the invite token hash is the credential
  // (verified inside the route, single-use, expiring).
  '/api/ops/invites/accept',
  // First-run owner setup from /admin/setup; the route itself only allows
  // it while setup is still permitted.
  '/api/auth/first-setup',
]);

/**
 * Public invoice endpoints (`/api/public/*`) are reached from the payment
 * link shared with the customer; the unguessable public_code in the path is
 * the access key and the route only returns payer-safe fields.
 */
function isPublicApi(path: string): boolean {
  return PUBLIC_API.has(path) || path.startsWith('/api/public/');
}

/**
 * Cloudflare Pages appends a trailing slash to directory-style URLs
 * (`/admin/login` → `/admin/login/`). Guards must compare against the
 * normalised form, otherwise `/admin/login/` is not recognised as the login
 * page and the redirect loops forever.
 */
function normalizePath(pathname: string): string {
  if (pathname.length > 1 && pathname.endsWith('/')) {
    return pathname.replace(/\/+$/, '') || '/';
  }
  return pathname;
}

export const onRequest = defineMiddleware(async (context, next) => {
  const { url, cookies, locals, request } = context;
  const path = normalizePath(url.pathname);
  const env = (locals as { runtime?: { env?: Record<string, unknown> } })?.runtime?.env;
  const waitUntil = (locals as { runtime?: { ctx?: { waitUntil?: (p: Promise<unknown>) => void } } })
    ?.runtime?.ctx?.waitUntil;

  locals.user = null;
  locals.session = null;

  /*
   * 301 for merged articles. Runs before anything else because it applies to a
   * public route and must answer with a redirect rather than a rendered page.
   * `Astro.redirect()` cannot be used from middleware, so the response is built
   * by hand. 301 (not 302) is deliberate: the merge is permanent, and only a
   * permanent redirect transfers the old URL's indexing signals.
   */
  /*
   * The pre-Cloudflare site served articles from `/<slug>`, while the current
   * site serves `/blog/<slug>`. The generic merge redirect above handles the
   * new path; this one recovers the old root-level and two-level shapes found
   * in the Search Console Coverage exports.
   */
  const redirectTo = resolveRedirect(path) ?? resolveLegacyRedirect(path);
  if (redirectTo && request.method === 'GET') {
    return new Response(null, {
      status: 301,
      headers: {
        location: `${redirectTo}${url.search}`,
        'cache-control': 'public, max-age=3600',
      },
    });
  }

  // Only admin + API routes need an authenticated user. Public pages are
  // prerendered at build time, where cookies cannot be read (they live on
  // `request.headers`), so touching them there is both meaningless and noisy.
  // `/bayar/[code]` is a public payment page, never an admin route.
  const isBayar = path === '/bayar' || path.startsWith('/bayar/');
  const needsAuth =
    !isBayar && (path === '/admin' || path.startsWith('/admin/') || path.startsWith('/api'));

  if (needsAuth) {
    // --- Resolve the current admin user (if any) -----------------------
    const secret = locals.runtime?.env?.SESSION_SECRET ?? '';
    const token = cookies.get(sessionCookie.name)?.value;

    if (token && secret) {
      const payload = await verifySessionToken(token, secret);
      if (payload) {
        locals.session = payload;
        try {
          const db = getDb(locals);
          const user = await db
            .prepare(
              `SELECT id, email, name, role, password_changed_at FROM users WHERE id = ? LIMIT 1`,
            )
            .bind(payload.uid)
            .first<{
              id: number;
              email: string;
              name: string;
              role: string;
              password_changed_at: string | null;
            }>();
          if (user) {
            /* A token minted before the last password change is stale, even if
             * its signature and expiry are still valid. This is what actually
             * revokes other devices when the owner changes the password. */
            const changed = user.password_changed_at
              ? Date.parse(`${user.password_changed_at.replace(' ', 'T')}Z`) / 1000
              : 0;
            if (!Number.isNaN(changed) && changed > (payload.iat ?? 0)) {
              locals.session = null;
            } else {
              locals.user = user;
            }
          }
        } catch {
          // DB unavailable — treat as logged out rather than crashing the page.
        }
      }
    }
  }

  // --- Guard /admin ----------------------------------------------------
  if (path.startsWith('/admin')) {
    const isLogin = path === '/admin/login';
    // First-run setup / invite acceptance must be reachable without a
    // session; the page itself decides whether setup is still allowed.
    const isSetup = path === '/admin/setup';

    if (!locals.user && !isLogin && !isSetup) {
      return context.redirect(`/admin/login?next=${encodeURIComponent(path + url.search)}`, 302);
    }

    if (locals.user && isLogin) {
      return context.redirect('/admin', 302);
    }

    // Both `/admin/login` and `/admin/login/` are rendered as-is. Redirecting
    // one form to the other produced a meta-refresh document that dropped the
    // `next` query, so the page is served directly instead.
  }

  // --- Guard mutating /api routes --------------------------------------
  if (path.startsWith('/api') && !isPublicApi(path)) {
    if (!locals.user && request.method !== 'GET') {
      return new Response(JSON.stringify({ error: 'Unauthorized' }), {
        status: 401,
        headers: { 'content-type': 'application/json' },
      });
    }
  }

  /*
   * Run the route, and make failure loud.
   *
   * Without this, an exception inside a route becomes a bare 500 with a stack in
   * the Worker log — which is the same as no signal at all. Both paths (thrown and
   * returned 5xx) are logged as one-line JSON so they can be searched, and pushed
   * to a webhook when one is configured.
   */
  let response: Response;
  try {
    response = await next();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(
      JSON.stringify({ level: 'error', event: 'unhandled_exception', path, method: request.method, message }),
    );
    alertFailure(env, waitUntil, { event: 'unhandled_exception', path, method: request.method, message });

    return new Response('Terjadi kesalahan pada server.', {
      status: 500,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' },
    });
  }

  if (response.status >= 500) {
    console.error(
      JSON.stringify({ level: 'error', event: 'server_error', path, method: request.method, status: response.status }),
    );
    alertFailure(env, waitUntil, {
      event: 'server_error',
      path,
      method: request.method,
      status: response.status,
    });
  }

  // --- Baseline security headers ---------------------------------------
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('X-Frame-Options', 'SAMEORIGIN');
  response.headers.set('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');

  // Admin pages — and public invoice pages, which show a name and an
  // amount — must never be indexed or cached.
  if (path.startsWith('/admin') || isBayar) {
    response.headers.set('X-Robots-Tag', 'noindex, nofollow, noarchive');
    response.headers.set('Cache-Control', 'private, no-store');
  }

  return response;
});
