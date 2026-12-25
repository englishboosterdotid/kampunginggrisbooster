import type { APIContext } from 'astro';

export type PostRow = {
  id: number;
  slug: string;
  title: string;
  excerpt: string;
  content: string;
  cover_url: string | null;
  cover_alt: string | null;
  category: string;
  tags: string;
  status: 'draft' | 'published';
  author: string;
  seo_title: string | null;
  seo_description: string | null;
  seo_keywords: string;
  /** Set when status = 'scheduled'. Public queries only reveal the post once this
   * timestamp has passed; no cron job or status flip is required. */
  scheduled_at: string | null;
  noindex: number;
  featured: number;
  views: number;
  published_at: string | null;
  created_at: string;
  updated_at: string;
};

export type Post = Omit<PostRow, 'tags'> & { tags: string[] };

/**
 * A post without its body.
 *
 * The admin list never renders article bodies, so selecting `content` would mean
 * transferring ~388 KB of Markdown to produce a table of 25 rows. The type makes
 * that omission explicit rather than accidental.
 */
export type PostSummary = Omit<Post, 'content'>;

export type PostPage = {
  posts: PostSummary[];
  total: number;
  page: number;
  perPage: number;
  totalPages: number;
};

/** Returns the D1 binding, throwing a helpful error when it is not configured. */
export function getDb(locals: App.Locals): D1Database {
  const db = locals.runtime?.env?.DB;
  if (!db) {
    throw new Error(
      'D1 binding "DB" is not available. Check wrangler.jsonc and run `npm run db:init`.',
    );
  }
  return db;
}

function hydrate(row: PostRow): Post {
  return {
    ...row,
    tags: row.tags ? row.tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
  };
}

/*
 * One predicate for everything a visitor can see.
 *
 * Cloudflare Pages has no cron trigger, so "scheduled" is implemented as a state
 * that becomes visible on its own: the row keeps status='scheduled', and every
 * public query accepts it once scheduled_at has passed. Nothing has to run at
 * midnight, and an article cannot leak early even if no request arrives for days.
 *
 * Every public query MUST use this constant — missing one would make a scheduled
 * article appear in (say) related posts before its time.
 */
/* A scheduled post whose time has passed is publicly "published" in every way
 * that matters, even though the stored status has not been flipped yet. */
export const DUE_SCHEDULED =
  `(status = 'scheduled' AND scheduled_at IS NOT NULL AND scheduled_at <= datetime('now'))`;

export const PUBLIC_POST = `(status = 'published' OR ${DUE_SCHEDULED})`;

/*
 * A `noindex` article is deliberately still reachable by direct URL — it carries
 * an archive notice for readers who already have the link — but it must not be
 * handed to crawlers through blog listings, related posts, RSS, or the sitemap.
 * Keeping this separate from PUBLIC_POST is what makes that possible: direct
 * lookups use PUBLIC_POST; discovery surfaces use INDEXABLE_POST.
 */
export const INDEXABLE_POST = `${PUBLIC_POST} AND noindex = 0`;

/**
 * Settles a due scheduled post into a normal published one.
 *
 * Called once, fire-and-forget, when the article is actually opened. The WHERE
 * guard makes it idempotent: after the first request the row is `published`, so
 * no further writes happen. This gives the admin truthful status and a real
 * `published_at` without a cron job or a write on every page view.
 */
export async function settleScheduled(db: D1Database, id: number) {
  await db
    .prepare(
      `UPDATE posts
          SET status = 'published', published_at = scheduled_at, updated_at = datetime('now')
        WHERE id = ? AND ${DUE_SCHEDULED}`,
    )
    .bind(id)
    .run();
}

export async function getPublishedPosts(db: D1Database, limit = 20, offset = 0): Promise<Post[]> {
  const { results } = await db
    .prepare(
      // `length(trim(content)) > 0` keeps bodyless articles out of the public
      // list and the sitemap. The bulk CSV import publishes posts on their real
      // date before the AI fill step has run, and an empty article page is thin
      // content — it should be invisible until it has a body.
      `SELECT * FROM posts
       WHERE ${INDEXABLE_POST} AND length(trim(content)) > 0
       ORDER BY COALESCE(published_at, created_at) DESC
       LIMIT ? OFFSET ?`,
    )
    .bind(limit, offset)
    .all<PostRow>();
  return (results ?? []).map(hydrate);
}

export async function countPublishedPosts(db: D1Database): Promise<number> {
  const row = await db
    .prepare(
      // Must match getPublishedPosts, or the blog index would paginate against a
      // larger number than it can actually render (empty pages at the end).
      `SELECT COUNT(*) AS n FROM posts
       WHERE ${INDEXABLE_POST} AND length(trim(content)) > 0`,
    )
    .first<{ n: number }>();
  return row?.n ?? 0;
}

export async function getPostBySlug(db: D1Database, slug: string): Promise<Post | null> {
  const row = await db
    .prepare(
      // Same guard as the list: a published-but-empty post must not be reachable
      // by direct URL either, or search engines would index a blank page.
      `SELECT * FROM posts
       WHERE slug = ? AND ${PUBLIC_POST} AND length(trim(content)) > 0
       LIMIT 1`,
    )
    .bind(slug)
    .first<PostRow>();
  return row ? hydrate(row) : null;
}

export async function getPostById(db: D1Database, id: number): Promise<Post | null> {
  const row = await db.prepare(`SELECT * FROM posts WHERE id = ? LIMIT 1`).bind(id).first<PostRow>();
  return row ? hydrate(row) : null;
}

export async function getRelatedPosts(
  db: D1Database,
  category: string,
  excludeId: number,
  limit = 3,
): Promise<Post[]> {
  /*
   * The window ROTATES with the article's own id.
   *
   * The previous query was `ORDER BY (category = ?) DESC, date DESC LIMIT 3`,
   * which returns the same three newest articles in the category for every post.
   * The effect compounds: the newest three collect every "Artikel terkait" link
   * on the site, and every older article in a busy category gets none — it
   * becomes an orphan that only the sitemap can reach. With 31 articles in "Info
   * Kampung Inggris" that starved 28 of them permanently.
   *
   * Offsetting by `excludeId` spreads the window across the category, so over
   * the whole site each article is surfaced by some sibling. The modulo keeps
   * the offset inside the category's own row count, and `MAX(1, …)` prevents a
   * negative or zero divisor in a category with `limit` or fewer articles.
   *
   * Still one statement — the subquery is scalar and D1 evaluates it in place.
   */
  const { results } = await db
    .prepare(
      // `length(trim(content)) > 0` matters here as much as on the listing
      // queries: an empty post is served as a 404, so without this filter the
      // "Artikel terkait" block would render internal links straight at a 404 —
      // the worst kind of internal link, since it also wastes crawl budget.
      `SELECT * FROM posts
       WHERE ${INDEXABLE_POST}
         AND length(trim(content)) > 0
         AND id != ?
       ORDER BY (category = ?) DESC, COALESCE(published_at, created_at) DESC
       LIMIT ?
       OFFSET (
         ? % MAX(1, (
           SELECT COUNT(*) FROM posts
           WHERE ${INDEXABLE_POST}
             AND length(trim(content)) > 0
             AND category = ?
         ) - ?)
       )`,
    )
    .bind(excludeId, category, limit, excludeId, category, limit)
    .all<PostRow>();
  return (results ?? []).map(hydrate);
}

export async function getAllPosts(
  db: D1Database,
  opts: {
    status?: string;
    q?: string;
    page?: number;
    perPage?: number;
  } = {},
): Promise<PostPage> {
  const perPage = Math.min(Math.max(Math.trunc(opts.perPage ?? 25), 1), 100);
  const requested = Math.max(Math.trunc(opts.page ?? 1) || 1, 1);

  const where: string[] = [];
  const binds: unknown[] = [];

  if (opts.status === 'active') {
    /* The default admin view. `status = 'published'` alone also counts the 145
     * emptied merge remnants that now only serve as 301 targets. Due scheduled
     * posts are already live for visitors, so they belong here too. */
    where.push(`${PUBLIC_POST} AND length(trim(content)) > 0`);
  } else if (opts.status === 'scheduled') {
    /* Only the ones still waiting. Showing already-live posts here is exactly
     * the confusion this filter exists to prevent. */
    where.push(`status = 'scheduled' AND scheduled_at > datetime('now')`);
  } else if (opts.status === 'redirected') {
    where.push(`status = 'published' AND length(trim(content)) = 0`);
  } else if (opts.status && opts.status !== 'all') {
    where.push('status = ?');
    binds.push(opts.status);
  }
  if (opts.q) {
    where.push('(title LIKE ? OR excerpt LIKE ? OR category LIKE ?)');
    const like = `%${opts.q.slice(0, 40)}%`; // D1 menolak pola LIKE panjang
    binds.push(like, like, like);
  }

  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';

  // Count first, then clamp `page`, then select.
  //
  // The order is deliberate: an out-of-range page (someone deletes a post and
  // then reloads page 9 of 9) must fall back to the last real page. Clamping
  // after the select instead would render an empty table with no explanation.
  // D1 has no window functions available here, so two statements is the honest
  // cost of getting that fallback right.
  const countStmt = db.prepare(`SELECT COUNT(*) AS n FROM posts ${clause}`);
  const countBound = binds.length ? countStmt.bind(...binds) : countStmt;
  const countRow = await countBound.first<{ n: number }>();
  const total = countRow?.n ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / perPage));
  const page = Math.min(requested, totalPages);

  const sql = `SELECT id, slug, title, excerpt, cover_url, cover_alt, category, tags,
                      status, author, seo_title, seo_description, featured, views,
                      published_at, scheduled_at, created_at, updated_at
               FROM posts ${clause}
               ORDER BY COALESCE(published_at, created_at) DESC
               LIMIT ? OFFSET ?`;
  const stmt = db.prepare(sql).bind(...binds, perPage, (page - 1) * perPage);
  const { results } = await stmt.all<Omit<PostRow, 'content'>>();

  return {
    posts: (results ?? []).map((row) => ({
      ...row,
      tags: row.tags ? row.tags.split(',').map((t) => t.trim()).filter(Boolean) : [],
    })),
    total,
    page,
    perPage,
    totalPages,
  };
}

export async function getCategories(db: D1Database): Promise<{ category: string; n: number }[]> {
  const { results } = await db
    .prepare(
      `SELECT category, COUNT(*) AS n FROM posts
       WHERE ${INDEXABLE_POST} AND length(trim(content)) > 0
       GROUP BY category ORDER BY n DESC`,
    )
    .all<{ category: string; n: number }>();
  return results ?? [];
}

/**
 * Records one unique reader for an article, or nothing at all.
 *
 * The old `incrementViews()` fired on every GET — crawlers, link previews, and the
 * owner's own refreshes all counted as "reads", which is why the admin dashboard
 * showed numbers that bore no relation to actual interest.
 *
 * Two filters:
 *   1. Cloudflare's verified-bot header and a conservative UA pattern list.
 *   2. A UNIQUE(post_id, visitor_key, day) row: the counter only moves when a
 *      brand-new row is inserted, so one person counts once per article per day.
 *
 * The visitor key is a one-way hash of IP + UA + UTC day. No raw IP or UA is
 * stored, so this adds no personal data to the database.
 *
 * Counting must never affect the response: all errors are swallowed.
 */
const BOT_UA =
  /bot|crawler|spider|crawling|slurp|preview|monitor|curl|wget|python-requests|headless|googlebot|bingbot|facebook|twitter|whatsapp|telegram|slack|discord/i;

export async function recordView(db: D1Database, id: number, request: Request) {
  try {
    const ua = request.headers.get('user-agent') ?? '';
    if (request.headers.get('cf-verified-bot') || BOT_UA.test(ua)) return;

    const ip = request.headers.get('cf-connecting-ip') ?? 'unknown';
    const day = new Date().toISOString().slice(0, 10);
    const bytes = new TextEncoder().encode(`${ip}|${ua}|${day}`);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const visitorKey = Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('')
      .slice(0, 32);

    const inserted = await db
      .prepare(
        `INSERT OR IGNORE INTO article_views (post_id, visitor_key, day) VALUES (?, ?, ?)`,
      )
      .bind(id, visitorKey, day)
      .run();

    if (inserted.meta.changes > 0) {
      await db.prepare(`UPDATE posts SET views = views + 1 WHERE id = ?`).bind(id).run();
    }
  } catch {
    /* A failed view count is not a failed article. */
  }
}

export async function getSettings(db: D1Database): Promise<Record<string, string>> {
  try {
    const { results } = await db.prepare(`SELECT key, value FROM settings`).all<{
      key: string;
      value: string;
    }>();
    return Object.fromEntries((results ?? []).map((r) => [r.key, r.value]));
  } catch {
    return {};
  }
}

export async function saveSetting(db: D1Database, key: string, value: string) {
  await db
    .prepare(
      `INSERT INTO settings (key, value, updated_at) VALUES (?, ?, datetime('now'))
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')`,
    )
    .bind(key, value)
    .run();
}

/** Convenience for pages: returns db + settings in one call. */
export async function siteData(locals: APIContext['locals']) {
  const db = getDb(locals);
  const [settings, latestPosts] = await Promise.all([
    getSettings(db),
    getPublishedPosts(db, 3).catch(() => []),
  ]);
  return { db, settings, latestPosts };
}

/* ------------------------------------------------------------------ */
/* Payments                                                            */
/* ------------------------------------------------------------------ */

export type PaymentRow = {
  id: number;
  order_id: string;
  lead_id: number | null;
  program_slug: string | null;
  customer_name: string;
  customer_email: string | null;
  customer_phone: string | null;
  gross_amount: number;
  /** Total biaya program dan sisa setelah pembayaran ini (DP offline). */
  total_amount?: number | null;
  remaining_amount?: number | null;
  /** Batas pelunasan sisa DP (YYYY-MM-DD). */
  due_date?: string | null;
  kind: 'dp' | 'full';
  status: 'pending' | 'paid' | 'failed' | 'expired' | 'refunded';
  transaction_status: string | null;
  fraud_status: string | null;
  payment_type: string | null;
  snap_token: string | null;
  snap_redirect: string | null;
  raw_notification: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
};

export async function createPayment(
  db: D1Database,
  input: {
    orderId: string;
    leadId?: number | null;
    programSlug?: string | null;
    customerName: string;
    customerEmail?: string | null;
    customerPhone?: string | null;
    grossAmount: number;
    totalAmount?: number | null;
    remainingAmount?: number | null;
    dueDate?: string | null;
    kind: 'dp' | 'full';
  },
): Promise<void> {
  // Kolom DP ditambah aditif bila belum ada (database live lama).
  const { results } = await db.prepare(`PRAGMA table_info(payments)`).all<{ name: string }>();
  const existing = new Set((results ?? []).map((r) => r.name));
  for (const [column, definition] of [
    ['total_amount', 'INTEGER'],
    ['remaining_amount', 'INTEGER'],
    ['due_date', 'TEXT'],
  ] as const) {
    if (!existing.has(column)) {
      try {
        await db.prepare(`ALTER TABLE payments ADD COLUMN ${column} ${definition}`).run();
      } catch {
        /* Balapan request bersamaan: kolom sudah ditambah request lain. */
      }
    }
  }
  await db
    .prepare(
      `INSERT INTO payments
         (order_id, lead_id, program_slug, customer_name, customer_email, customer_phone,
          gross_amount, total_amount, remaining_amount, due_date, kind)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      input.orderId,
      input.leadId ?? null,
      input.programSlug ?? null,
      input.customerName,
      input.customerEmail ?? null,
      input.customerPhone ?? null,
      input.grossAmount,
      input.totalAmount ?? input.grossAmount,
      input.remainingAmount ?? 0,
      input.dueDate ?? null,
      input.kind,
    )
    .run();
}

export async function getPaymentByOrderId(
  db: D1Database,
  orderId: string,
): Promise<PaymentRow | null> {
  return db
    .prepare(`SELECT * FROM payments WHERE order_id = ? LIMIT 1`)
    .bind(orderId)
    .first<PaymentRow>();
}

export async function updatePaymentSnap(
  db: D1Database,
  orderId: string,
  token: string,
  redirect: string,
): Promise<void> {
  await db
    .prepare(
      `UPDATE payments SET snap_token = ?, snap_redirect = ?, updated_at = datetime('now')
       WHERE order_id = ?`,
    )
    .bind(token, redirect, orderId)
    .run();
}

/**
 * Applies a verified Midtrans notification.
 *
 * Idempotent by design: Midtrans retries the same notification up to five times,
 * so this always overwrites rather than accumulating. Safe to call repeatedly.
 */
export async function applyNotification(
  db: D1Database,
  input: {
    orderId: string;
    status: PaymentRow['status'];
    transactionStatus: string;
    fraudStatus?: string | null;
    paymentType?: string | null;
    raw: string;
  },
): Promise<void> {
  await db
    .prepare(
      `UPDATE payments SET
         status = CASE
           WHEN status = 'refunded' THEN status
           WHEN status = 'paid' AND ? NOT IN ('paid', 'refunded') THEN status
           ELSE ?
         END,
         transaction_status = CASE
           WHEN status = 'refunded' THEN transaction_status
           WHEN status = 'paid' AND ? NOT IN ('paid', 'refunded') THEN transaction_status
           ELSE ?
         END,
         fraud_status = ?,
         payment_type = ?,
         raw_notification = ?,
         paid_at = CASE WHEN ? = 'paid' THEN COALESCE(paid_at, datetime('now')) ELSE paid_at END,
         updated_at = datetime('now')
       WHERE order_id = ?`,
    )
    .bind(
      input.status,
      input.status,
      input.status,
      input.transactionStatus,
      input.fraudStatus ?? null,
      input.paymentType ?? null,
      input.raw,
      input.status,
      input.orderId,
    )
    .run();
}

export async function listPayments(db: D1Database, limit = 100): Promise<PaymentRow[]> {
  const { results } = await db
    .prepare(`SELECT * FROM payments ORDER BY created_at DESC LIMIT ?`)
    .bind(limit)
    .all<PaymentRow>();
  return results ?? [];
}

export async function getPaymentStats(
  db: D1Database,
): Promise<{ paidCount: number; paidTotal: number; pendingCount: number }> {
  const row = await db
    .prepare(
      `SELECT
         SUM(CASE WHEN status = 'paid' THEN 1 ELSE 0 END) AS paidCount,
         SUM(CASE WHEN status = 'paid' THEN gross_amount ELSE 0 END) AS paidTotal,
         SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END) AS pendingCount
       FROM payments`,
    )
    .first<{ paidCount: number | null; paidTotal: number | null; pendingCount: number | null }>();

  return {
    paidCount: row?.paidCount ?? 0,
    paidTotal: row?.paidTotal ?? 0,
    pendingCount: row?.pendingCount ?? 0,
  };
}
