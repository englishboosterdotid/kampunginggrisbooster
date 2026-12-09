export const prerender = false;

import type { APIRoute } from 'astro';
import { getDb } from '../../lib/db';

/**
 * `/api/health` — one endpoint an uptime monitor can poll.
 *
 * WHY: every failure on this site has been invisible until a human noticed. The
 * stylesheet incident is the clearest case — the site was unstyled for hours and
 * every check stayed green because nothing watched the deployed result.
 *
 * This answers two questions a monitor cares about:
 *   1. is the Worker alive and responding
 *   2. is D1 reachable (a broken binding otherwise looks like "slow page")
 *
 * Returns 200 when both hold, 503 when the database is unreachable — so a monitor
 * can alert on status code alone, without parsing the body.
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

  try {
    const db = getDb(locals);

    /* Touching `posts` proves the binding resolves and the schema is there —
     * a bare `SELECT 1` would pass even with a missing table.
     *
     * The count uses the same predicate as `getPublishedPosts`, so it reports what
     * visitors can actually reach (48) rather than every published row (193, most
     * of them emptied by the duplicate merge). A monitor watching this number
     * should see it match the blog, not the database. */
    const row = await db
      .prepare(
        `SELECT COUNT(*) AS n FROM posts WHERE status = 'published' AND length(trim(content)) > 0`,
      )
      .first<{ n: number }>();

    return json({
      ok: true,
      db: 'ok',
      published: row?.n ?? 0,
      latency_ms: Date.now() - started,
      time: new Date().toISOString(),
    });
  } catch (err) {
    console.error(
      JSON.stringify({
        level: 'error',
        event: 'health_check_failed',
        message: err instanceof Error ? err.message : String(err),
        latency_ms: Date.now() - started,
      }),
    );

    return json(
      {
        ok: false,
        db: 'error',
        message: 'Database tidak dapat dihubungi.',
        latency_ms: Date.now() - started,
        time: new Date().toISOString(),
      },
      503,
    );
  }
};
