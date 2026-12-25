-- ============================================================
-- English Booster — Cloudflare D1 schema
-- Run:  npm run db:init          (local)
--       npm run db:init:remote   (production)
-- ============================================================

DROP TABLE IF EXISTS posts;
DROP TABLE IF EXISTS users;
DROP TABLE IF EXISTS leads;
DROP TABLE IF EXISTS settings;
DROP TABLE IF EXISTS payments;

-- ------------------------------------------------------------
-- Admin users
-- ------------------------------------------------------------
-- Login throttling shared by every Worker isolate. Only hashed IPs are stored.
-- Rows are cleaned up opportunistically by the login route.
CREATE TABLE login_attempts (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  ip_hash TEXT NOT NULL,
  ts      INTEGER NOT NULL
);
CREATE INDEX idx_login_attempts_ip_ts ON login_attempts(ip_hash, ts);

CREATE TABLE users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL DEFAULT 'Admin',
  password_hash TEXT NOT NULL,
  -- Sessions issued before this timestamp are invalid (password changed).
  password_changed_at TEXT,
  role          TEXT NOT NULL DEFAULT 'admin',
  created_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- ------------------------------------------------------------
-- Blog posts
-- ------------------------------------------------------------
CREATE TABLE posts (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  slug            TEXT NOT NULL UNIQUE,
  title           TEXT NOT NULL,
  excerpt         TEXT NOT NULL DEFAULT '',
  content         TEXT NOT NULL DEFAULT '',   -- Markdown
  cover_url       TEXT,
  cover_alt       TEXT,
  category        TEXT NOT NULL DEFAULT 'Tips Belajar',
  tags            TEXT NOT NULL DEFAULT '',   -- comma separated
  status          TEXT NOT NULL DEFAULT 'draft', -- draft | published
  author          TEXT NOT NULL DEFAULT 'English Booster',
  seo_title       TEXT,
  seo_description TEXT,
  seo_keywords    TEXT NOT NULL DEFAULT '', -- comma separated; editorial only
  featured        INTEGER NOT NULL DEFAULT 0,
  -- Set only when status = 'scheduled'. Public queries hide the row until this
  -- UTC timestamp passes; published_at stays NULL until it is actually published.
  scheduled_at    TEXT,
  -- Editor can hide an article from search without taking it offline (e.g. expired news).
  noindex         INTEGER NOT NULL DEFAULT 0,
  views           INTEGER NOT NULL DEFAULT 0,
  published_at    TEXT,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_posts_status_date ON posts (status, published_at DESC);
CREATE INDEX idx_posts_category    ON posts (category);
CREATE UNIQUE INDEX idx_posts_slug ON posts (slug);

-- ------------------------------------------------------------
-- Contact / registration leads
-- ------------------------------------------------------------
CREATE TABLE leads (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT NOT NULL,
  phone      TEXT NOT NULL,
  email      TEXT,
  program    TEXT,
  message    TEXT,
  source     TEXT NOT NULL DEFAULT 'contact-form',
  status     TEXT NOT NULL DEFAULT 'new',  -- new | contacted | enrolled
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX idx_leads_created ON leads (created_at DESC);

-- ------------------------------------------------------------
-- Payments (Midtrans)
-- ------------------------------------------------------------
-- `gross_amount` is stored as INTEGER rupiah. Never float: Midtrans hashes the
-- exact `gross_amount` string from the notification, so a value that round-trips
-- through a float (195000.00 → 195000.0) breaks signature verification.
CREATE TABLE payments (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id         TEXT NOT NULL UNIQUE,     -- our order id, sent to Midtrans
  lead_id          INTEGER,                  -- optional link to registrations
  program_slug     TEXT,
  customer_name    TEXT NOT NULL DEFAULT '',
  customer_email   TEXT,
  customer_phone   TEXT,
  gross_amount     INTEGER NOT NULL,         -- whole rupiah
  kind             TEXT NOT NULL DEFAULT 'dp',  -- dp | full
  status           TEXT NOT NULL DEFAULT 'pending',
                   -- pending | paid | failed | expired | refunded
  transaction_status TEXT,                   -- raw Midtrans value
  fraud_status     TEXT,
  payment_type     TEXT,                     -- qris | bank_transfer | gopay | …
  snap_token       TEXT,
  snap_redirect    TEXT,
  raw_notification TEXT,                     -- last verified payload, for audit
  paid_at          TEXT,
  invoice_id       INTEGER,
  participant_id   INTEGER,
  total_amount     INTEGER,
  remaining_amount INTEGER,
  due_date         TEXT,
  created_at       TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at       TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (lead_id) REFERENCES leads (id) ON DELETE SET NULL
);

CREATE INDEX idx_payments_status  ON payments (status, created_at DESC);
CREATE INDEX idx_payments_order   ON payments (order_id);
CREATE INDEX idx_payments_created ON payments (created_at DESC);

-- ------------------------------------------------------------
-- ------------------------------------------------------------
-- Unique article readers
-- ------------------------------------------------------------
-- `posts.views` used to be incremented on every GET, including crawlers and the
-- owner's own refreshes. This table makes counting honest: one row per
-- (article, visitor, UTC day), enforced by the UNIQUE constraint. A new row is
-- the only event allowed to bump `posts.views`.
CREATE TABLE article_views (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id     INTEGER NOT NULL,
  visitor_key TEXT NOT NULL,
  day         TEXT NOT NULL,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (post_id, visitor_key, day)
);
CREATE INDEX idx_article_views_post_day ON article_views(post_id, day);

-- Editable site settings (key/value)
-- ------------------------------------------------------------
CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Kontak & sosial media sengaja TIDAK di-seed di sini: nilai publik dibaca dari
-- src/lib/site.ts agar halaman bisa diprerender sebagai HTML statis. Tabel ini
-- hanya menyimpan konfigurasi runtime (kredensial integrasi yang bisa diubah
-- lewat panel admin tanpa deploy ulang).
INSERT INTO settings (key, value) VALUES
  ('imagekit_folder', '/english-booster/blog'),
  ('midtrans_is_production', '0'),
  ('midtrans_dp_percent', '30');


-- Kolom operasional yang ditambah runtime secara aditif juga dicatat di sini
-- agar restore skema tidak berbeda dari database live.
-- ops_invoices.registration_key TEXT + unique index parsial dibuat ensureOps().
