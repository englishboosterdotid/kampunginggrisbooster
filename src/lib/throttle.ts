/**
 * Shared login throttle backed by D1.
 *
 * An in-memory Map only throttles one Worker isolate; an attacker spreads requests
 * across instances and walks straight through. The counter lives in D1 so every
 * isolate sees the same attempts. Only a hash of the key is stored — no raw IP.
 */
const WINDOW_MS = 10 * 60 * 1000;
const MAX_ATTEMPTS = 8;

async function hash(key: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 32);
}

/** Returns true when this attempt should be refused with 429. */
export async function recordAttempt(db: D1Database, key: string): Promise<boolean> {
  const hashed = await hash(key);
  const cutoff = Date.now() - WINDOW_MS;

  const row = await db
    .prepare(`SELECT COUNT(*) AS n FROM login_attempts WHERE ip_hash = ? AND ts > ?`)
    .bind(hashed, cutoff)
    .first<{ n: number }>();
  const count = row?.n ?? 0;

  await db
    .prepare(`INSERT INTO login_attempts (ip_hash, ts) VALUES (?, ?)`)
    .bind(hashed, Date.now())
    .run();

  if (count === 0 && Math.random() < 0.05) {
    await db.prepare(`DELETE FROM login_attempts WHERE ts < ?`).bind(cutoff).run().catch(() => {});
  }
  return count >= MAX_ATTEMPTS;
}

export async function clearAttempts(db: D1Database, key: string): Promise<void> {
  await db.prepare(`DELETE FROM login_attempts WHERE ip_hash = ?`).bind(await hash(key)).run();
}
