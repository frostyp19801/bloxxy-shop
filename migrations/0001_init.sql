/* BLOXXY SHOP database for Cloudflare D1. */
/* Safe to run more than once: nothing is dropped or overwritten. */

CREATE TABLE IF NOT EXISTS users (
  id                TEXT PRIMARY KEY,
  email             TEXT NOT NULL UNIQUE,
  name              TEXT NOT NULL,
  password_hash     TEXT NOT NULL,
  password_salt     TEXT NOT NULL,
  created_at        TEXT NOT NULL,
  email_verified_at TEXT NOT NULL,
  last_login_at     TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  admin_until TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);

CREATE TABLE IF NOT EXISTS pending_signups (
  id              TEXT PRIMARY KEY,
  email           TEXT NOT NULL,
  name            TEXT NOT NULL,
  password_hash   TEXT NOT NULL,
  password_salt   TEXT NOT NULL,
  code_hash       TEXT NOT NULL,
  code_expires_at TEXT NOT NULL,
  attempts        INTEGER NOT NULL DEFAULT 0,
  last_sent_at    TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  expires_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pending_email ON pending_signups(email);

CREATE TABLE IF NOT EXISTS rate_limits (
  key      TEXT PRIMARY KEY,
  count    INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS shop_state (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shop_images (
  id         TEXT PRIMARY KEY,
  type       TEXT NOT NULL,
  data       TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS shop_orders (
  id                 TEXT PRIMARY KEY,
  token_hash         TEXT NOT NULL,
  user_id            TEXT,
  status             TEXT NOT NULL,
  amount_paise       INTEGER NOT NULL,
  subtotal_paise     INTEGER NOT NULL,
  platform_fee_paise INTEGER NOT NULL,
  items_json         TEXT NOT NULL,
  customer_name      TEXT NOT NULL,
  customer_email     TEXT NOT NULL,
  roblox_username    TEXT NOT NULL,
  note               TEXT NOT NULL,
  payment_ref        TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  paid_at            TEXT
);
CREATE INDEX IF NOT EXISTS idx_orders_created ON shop_orders(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_orders_user ON shop_orders(user_id);
/* One live order per payment: the same transaction ID cannot pay for two. */
CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_payment_ref ON shop_orders(payment_ref)
  WHERE payment_ref IS NOT NULL AND status <> 'cancelled';

CREATE TABLE IF NOT EXISTS enquiries (
  id         TEXT PRIMARY KEY,
  status     TEXT NOT NULL,
  data_json  TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_enquiries_created ON enquiries(created_at DESC);
