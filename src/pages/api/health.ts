export const prerender = false;

import type { APIRoute } from 'astro';
import { alertFailure } from '../../lib/alert';
import { getDb } from '../../lib/db';
import { resolveMidtrans } from '../../lib/integrations';

/**
 * `/api/health` — one endpoint an uptime monitor can poll.
 *
 * WHY: every failure on this site has been invisible until a human noticed. The
 * stylesheet incident is the clearest case — the site was unstyled for hours and
 * every check stayed green because nothing watched the deployed result.
 *
 * This answers two questions a monitor cares about:
 *   1. is the Worker alive and responding
 *   2. is D1 reachable and still serving the public article set
 *
 * Returns 200 when both hold, 503 when the database is unreachable or the public
 * article count collapses — so a monitor can alert on status code alone, without
 * parsing the body. `HEALTH_MIN_PUBLISHED` (default 1) sets the floor.
 */
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      // Never cache: a stale "ok" is worse than no health check.
      'cache-control': 'no-store',
    },
  });

export const GET: APIRoute = async ({ locals }) => {
  const started = Date.now();
  const env = (locals as { runtime?: { env?: Record<string, unknown> } })?.runtime?.env;
  const waitUntil = (locals as { runtime?: { ctx?: { waitUntil?: (p: Promise<unknown>) => void } } })
    ?.runtime?.ctx?.waitUntil;

  const fail = (payload: Record<string, unknown>, status = 503) => {
    console.error(JSON.stringify({ level: 'error', event: 'health_check_failed', ...payload }));
    alertFailure(env, waitUntil, { event: 'health_check_failed', path: '/api/health', ...payload });
    return json({ ok: false, ...payload, latency_ms: Date.now() - started, time: new Date().toISOString() }, status);
  };

  try {
    const db = getDb(locals);

    /* Touching `posts` proves the binding resolves and the schema is there —
     * a bare `SELECT 1` would pass even with a missing table.
     *
     * The count uses the same predicate as `getPublishedPosts`, so it reports what
     * visitors and crawlers can actually reach rather than every published row.
     * `noindex` archive articles stay reachable by direct URL, but are excluded
     * from the discovery set on purpose. */
    const row = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM posts
          WHERE (status = 'published'
                 OR (status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= datetime('now')))
            AND noindex = 0
            AND length(trim(content)) > 0`,
      )
      .first<{ n: number }>();

    const published = row?.n ?? 0;
    const configuredMin = Number(env?.HEALTH_MIN_PUBLISHED ?? 1);
    const minimum = Number.isFinite(configuredMin) && configuredMin >= 0 ? configuredMin : 1;

    if (published < minimum) {
      return fail({
        db: 'ok',
        reason: 'too_few_published',
        message: `Artikel publik hanya ${published}; batas minimum ${minimum}.`,
        published,
        minimum,
      });
    }

    const midtrans = await resolveMidtrans(locals).catch(() => null);
    return json({
      ok: true,
      db: 'ok',
      payments: {
        midtrans_configured: Boolean(midtrans?.configured),
        midtrans_environment: midtrans?.isProduction ? 'production' : 'sandbox',
        server_key_present: Boolean(midtrans?.serverKeyPresent),
        client_key_present: Boolean(midtrans?.clientKeyPresent),
        placeholder: Boolean(midtrans?.placeholder),
      },
      published,
      minimum,
      latency_ms: Date.now() - started,
      time: new Date().toISOString(),
    });
  } catch (err) {
    return fail({
      db: 'error',
      reason: 'database_unreachable',
      message: err instanceof Error ? err.message : String(err),
    });
  }
};
