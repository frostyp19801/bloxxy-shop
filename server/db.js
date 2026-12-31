import Database from "better-sqlite3";
import crypto from "node:crypto";
import { config, ensureDataDir } from "./config.js";
import { CATALOG } from "./catalog.js";

ensureDataDir();

export const db = new Database(config.dbFile);
db.pragma("journal_mode = WAL");
db.pragma("foreign_keys = ON");

db.exec(`
CREATE TABLE IF NOT EXISTS products (
  id          TEXT PRIMARY KEY,
  name        TEXT NOT NULL,
  price_inr   INTEGER NOT NULL CHECK (price_inr >= 0),
  category    TEXT NOT NULL,
  active      INTEGER NOT NULL DEFAULT 1,
  updated_at  TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS orders (
  id                 TEXT PRIMARY KEY,
  receipt            TEXT NOT NULL,
  razorpay_order_id  TEXT UNIQUE,
  status             TEXT NOT NULL,
  amount_paise       INTEGER NOT NULL,
  subtotal_paise     INTEGER,
  platform_fee_paise INTEGER NOT NULL DEFAULT 0,
  currency           TEXT NOT NULL,
  mode               TEXT NOT NULL,
  items_json         TEXT NOT NULL,
  customer_name      TEXT,
  customer_email     TEXT,
  customer_contact   TEXT,
  roblox_username    TEXT,
  note               TEXT,
  failure_reason     TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL,
  paid_at            TEXT
);
CREATE INDEX IF NOT EXISTS idx_orders_rzp ON orders(razorpay_order_id);
CREATE INDEX IF NOT EXISTS idx_orders_created ON orders(created_at DESC);

CREATE TABLE IF NOT EXISTS payments (
  id                 TEXT PRIMARY KEY,
  order_id           TEXT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  razorpay_order_id  TEXT,
  amount_paise       INTEGER,
  currency           TEXT,
  method             TEXT,
  status             TEXT,
  captured           INTEGER NOT NULL DEFAULT 0,
  signature          TEXT,
  signature_verified INTEGER NOT NULL DEFAULT 0,
  card_network       TEXT,
  card_last4         TEXT,
  bank               TEXT,
  wallet             TEXT,
  vpa                TEXT,
  email              TEXT,
  contact            TEXT,
  fee_paise          INTEGER,
  tax_paise          INTEGER,
  refund_status      TEXT,
  error_code         TEXT,
  error_description  TEXT,
  error_reason       TEXT,
  error_source       TEXT,
  error_step         TEXT,
  raw_json           TEXT,
  created_at         TEXT NOT NULL,
  updated_at         TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);

CREATE TABLE IF NOT EXISTS payment_events (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id    TEXT,
  payment_id  TEXT,
  type        TEXT NOT NULL,
  detail_json TEXT,
  created_at  TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_events_order ON payment_events(order_id);

CREATE TABLE IF NOT EXISTS webhook_events (
  event_id     TEXT PRIMARY KEY,
  event        TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  processed_at TEXT NOT NULL
);
`);

// Migration for databases created before the platform charge existed.
{
  const columns = db.prepare("PRAGMA table_info(orders)").all().map((c) => c.name);
  if (!columns.includes("subtotal_paise")) db.exec("ALTER TABLE orders ADD COLUMN subtotal_paise INTEGER");
  if (!columns.includes("platform_fee_paise")) {
    db.exec("ALTER TABLE orders ADD COLUMN platform_fee_paise INTEGER NOT NULL DEFAULT 0");
  }
}

const now = () => new Date().toISOString();

/* ------------------------------------------------------------------ products */

const upsertProduct = db.prepare(`
  INSERT INTO products (id, name, price_inr, category, active, updated_at)
  VALUES (@id, @name, @priceInr, @category, 1, @updatedAt)
  ON CONFLICT(id) DO NOTHING
`);

const seedProducts = db.transaction(() => {
  for (const [id, item] of Object.entries(CATALOG)) {
    upsertProduct.run({ id, ...item, updatedAt: now() });
  }
});
seedProducts();

export const listProducts = () =>
  db.prepare("SELECT id, name, price_inr AS priceInr, category, active FROM products ORDER BY rowid").all();

export const getProduct = (id) =>
  db.prepare("SELECT id, name, price_inr AS priceInr, category, active FROM products WHERE id = ?").get(id);

export function setProductPrice(id, priceInr) {
  const info = db
    .prepare("UPDATE products SET price_inr = ?, updated_at = ? WHERE id = ?")
    .run(priceInr, now(), id);
  return info.changes > 0;
}

export function addProduct({ id, name, priceInr, category }) {
  db.prepare(
    "INSERT INTO products (id, name, price_inr, category, active, updated_at) VALUES (?, ?, ?, ?, 1, ?)",
  ).run(id, name, priceInr, category, now());
  return getProduct(id);
}

export function setProductActive(id, active) {
  return (
    db.prepare("UPDATE products SET active = ?, updated_at = ? WHERE id = ?").run(active ? 1 : 0, now(), id)
      .changes > 0
  );
}

/* -------------------------------------------------------------------- orders */

export function newOrderId() {
  return `BX-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(3).toString("hex").toUpperCase()}`;
}

export const insertOrder = db.prepare(`
  INSERT INTO orders (
    id, receipt, razorpay_order_id, status, amount_paise, subtotal_paise,
    platform_fee_paise, currency, mode,
    items_json, customer_name, customer_email, customer_contact, roblox_username,
    note, created_at, updated_at
  ) VALUES (
    @id, @receipt, @razorpayOrderId, @status, @amountPaise, @subtotalPaise,
    @platformFeePaise, @currency, @mode,
    @itemsJson, @customerName, @customerEmail, @customerContact, @robloxUsername,
    @note, @createdAt, @updatedAt
  )
`);

export function createOrder(row) {
  const stamp = now();
  const platformFeePaise = row.platformFeePaise ?? 0;
  insertOrder.run({
    ...row,
    platformFeePaise,
    subtotalPaise: row.subtotalPaise ?? row.amountPaise - platformFeePaise,
    createdAt: stamp,
    updatedAt: stamp,
  });
  return getOrder(row.id);
}

export const getOrder = (id) => db.prepare("SELECT * FROM orders WHERE id = ?").get(id);
export const getOrderByRazorpayId = (rzpId) =>
  db.prepare("SELECT * FROM orders WHERE razorpay_order_id = ?").get(rzpId);

export function attachRazorpayOrder(id, rzpId) {
  db.prepare("UPDATE orders SET razorpay_order_id = ?, updated_at = ? WHERE id = ?").run(rzpId, now(), id);
}

/**
 * Terminal-safe status writer. `paid` is only reachable from the verified
 * signature path or a signature-validated webhook — never from the client.
 */
export function setOrderStatus(id, status, extra = {}) {
  const current = getOrder(id);
  if (!current) return null;
  // Never downgrade a paid order because a late failure event arrived.
  if (current.status === "paid" && status !== "paid" && status !== "refunded") return current;
  db.prepare(
    `UPDATE orders SET status = ?, failure_reason = COALESCE(?, failure_reason),
       paid_at = CASE WHEN ? = 'paid' AND paid_at IS NULL THEN ? ELSE paid_at END,
       updated_at = ? WHERE id = ?`,
  ).run(status, extra.failureReason ?? null, status, now(), now(), id);
  return getOrder(id);
}

export const listOrders = (limit = 60) =>
  db.prepare("SELECT * FROM orders ORDER BY created_at DESC LIMIT ?").all(limit);

/* ------------------------------------------------------------------ payments */

export function recordPayment(orderId, data) {
  const stamp = now();
  db.prepare(
    `INSERT INTO payments (
       id, order_id, razorpay_order_id, amount_paise, currency, method, status,
       captured, signature, signature_verified, card_network, card_last4, bank,
       wallet, vpa, email, contact, fee_paise, tax_paise, refund_status,
       error_code, error_description, error_reason, error_source, error_step,
       raw_json, created_at, updated_at
     ) VALUES (
       @id, @orderId, @razorpayOrderId, @amountPaise, @currency, @method, @status,
       @captured, @signature, @signatureVerified, @cardNetwork, @cardLast4, @bank,
       @wallet, @vpa, @email, @contact, @feePaise, @taxPaise, @refundStatus,
       @errorCode, @errorDescription, @errorReason, @errorSource, @errorStep,
       @rawJson, @createdAt, @updatedAt
     )
     ON CONFLICT(id) DO UPDATE SET
       status = excluded.status,
       captured = excluded.captured,
       method = COALESCE(excluded.method, payments.method),
       signature = COALESCE(excluded.signature, payments.signature),
       signature_verified = MAX(payments.signature_verified, excluded.signature_verified),
       card_network = COALESCE(excluded.card_network, payments.card_network),
       card_last4 = COALESCE(excluded.card_last4, payments.card_last4),
       bank = COALESCE(excluded.bank, payments.bank),
       wallet = COALESCE(excluded.wallet, payments.wallet),
       vpa = COALESCE(excluded.vpa, payments.vpa),
       fee_paise = COALESCE(excluded.fee_paise, payments.fee_paise),
       tax_paise = COALESCE(excluded.tax_paise, payments.tax_paise),
       refund_status = COALESCE(excluded.refund_status, payments.refund_status),
       error_code = COALESCE(excluded.error_code, payments.error_code),
       error_description = COALESCE(excluded.error_description, payments.error_description),
       error_reason = COALESCE(excluded.error_reason, payments.error_reason),
       error_source = COALESCE(excluded.error_source, payments.error_source),
       error_step = COALESCE(excluded.error_step, payments.error_step),
       raw_json = COALESCE(excluded.raw_json, payments.raw_json),
       updated_at = excluded.updated_at`,
  ).run({
    id: data.id,
    orderId,
    razorpayOrderId: data.razorpayOrderId ?? null,
    amountPaise: data.amountPaise ?? null,
    currency: data.currency ?? null,
    method: data.method ?? null,
    status: data.status ?? null,
    captured: data.captured ? 1 : 0,
    signature: data.signature ?? null,
    signatureVerified: data.signatureVerified ? 1 : 0,
    cardNetwork: data.cardNetwork ?? null,
    cardLast4: data.cardLast4 ?? null,
    bank: data.bank ?? null,
    wallet: data.wallet ?? null,
    vpa: data.vpa ?? null,
    email: data.email ?? null,
    contact: data.contact ?? null,
    feePaise: data.feePaise ?? null,
    taxPaise: data.taxPaise ?? null,
    refundStatus: data.refundStatus ?? null,
    errorCode: data.errorCode ?? null,
    errorDescription: data.errorDescription ?? null,
    errorReason: data.errorReason ?? null,
    errorSource: data.errorSource ?? null,
    errorStep: data.errorStep ?? null,
    rawJson: data.raw ? JSON.stringify(data.raw) : null,
    createdAt: stamp,
    updatedAt: stamp,
  });
}

export const listPaymentsForOrder = (orderId) =>
  db.prepare("SELECT * FROM payments WHERE order_id = ? ORDER BY created_at DESC").all(orderId);

export function logEvent(orderId, paymentId, type, detail) {
  db.prepare(
    "INSERT INTO payment_events (order_id, payment_id, type, detail_json, created_at) VALUES (?, ?, ?, ?, ?)",
  ).run(orderId ?? null, paymentId ?? null, type, detail ? JSON.stringify(detail) : null, now());
}

export const listEventsForOrder = (orderId) =>
  db.prepare("SELECT * FROM payment_events WHERE order_id = ? ORDER BY id ASC").all(orderId);

/* ------------------------------------------------------------------ webhooks */

/** Returns true the first time an event id is seen (idempotency guard). */
export function claimWebhookEvent(eventId, event, payload) {
  try {
    db.prepare(
      "INSERT INTO webhook_events (event_id, event, payload_json, processed_at) VALUES (?, ?, ?, ?)",
    ).run(eventId, event, JSON.stringify(payload), now());
    return true;
  } catch (error) {
    if (String(error.message).includes("UNIQUE")) return false;
    throw error;
  }
}

/* -------------------------------------------------------------- presentation */

export function orderView(order) {
  if (!order) return null;
  return {
    id: order.id,
    receipt: order.receipt,
    razorpayOrderId: order.razorpay_order_id,
    status: order.status,
    amountPaise: order.amount_paise,
    amountInr: order.amount_paise / 100,
    subtotalInr: (order.subtotal_paise ?? order.amount_paise - (order.platform_fee_paise ?? 0)) / 100,
    platformFeeInr: (order.platform_fee_paise ?? 0) / 100,
    platformFeePercent: (order.platform_fee_paise ?? 0) > 0 ? config.platformFeePercent : 0,
    currency: order.currency,
    mode: order.mode,
    items: JSON.parse(order.items_json),
    customer: {
      name: order.customer_name,
      email: order.customer_email,
      contact: order.customer_contact,
      robloxUsername: order.roblox_username,
    },
    note: order.note,
    failureReason: order.failure_reason,
    createdAt: order.created_at,
    updatedAt: order.updated_at,
    paidAt: order.paid_at,
    payments: listPaymentsForOrder(order.id).map((p) => ({
      id: p.id,
      status: p.status,
      method: p.method,
      captured: Boolean(p.captured),
      signatureVerified: Boolean(p.signature_verified),
      amountInr: p.amount_paise == null ? null : p.amount_paise / 100,
      cardNetwork: p.card_network,
      cardLast4: p.card_last4,
      bank: p.bank,
      wallet: p.wallet,
      vpa: p.vpa,
      errorCode: p.error_code,
      errorDescription: p.error_description,
      createdAt: p.created_at,
    })),
  };
}

/* ------------------------------------------------------------------ accounts */

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id            TEXT PRIMARY KEY,
  email         TEXT NOT NULL UNIQUE,
  name          TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  password_salt TEXT NOT NULL,
  created_at    TEXT NOT NULL,
  last_login_at TEXT
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at  TEXT NOT NULL,
  expires_at  TEXT NOT NULL,
  admin_until TEXT
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON sessions(user_id);
`);

export const getUserByEmail = (email) => db.prepare("SELECT * FROM users WHERE email = ?").get(email);
export const getUserById = (id) => db.prepare("SELECT * FROM users WHERE id = ?").get(id);

export function createUser({ email, name, passwordHash, passwordSalt }) {
  const id = `U-${crypto.randomBytes(8).toString("hex").toUpperCase()}`;
  db.prepare(
    `INSERT INTO users (id, email, name, password_hash, password_salt, created_at, email_verified_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, email, name, passwordHash, passwordSalt, now(), now());
  return getUserById(id);
}

export function touchUserLogin(id) {
  db.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").run(now(), id);
}

/** Only the SHA-256 of a session token is ever stored. */
export function createSession({ tokenHash, userId, expiresAt, adminUntil = null }) {
  db.prepare(
    "INSERT INTO sessions (token_hash, user_id, created_at, expires_at, admin_until) VALUES (?, ?, ?, ?, ?)",
  ).run(tokenHash, userId, now(), expiresAt, adminUntil);
}

export const getSessionWithUser = (tokenHash) =>
  db
    .prepare(
      `SELECT s.expires_at, s.admin_until, u.id, u.email, u.name
         FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ?`,
    )
    .get(tokenHash);

export function deleteSession(tokenHash) {
  db.prepare("DELETE FROM sessions WHERE token_hash = ?").run(tokenHash);
}

export function setSessionAdminUntil(tokenHash, until) {
  db.prepare("UPDATE sessions SET admin_until = ? WHERE token_hash = ?").run(until, tokenHash);
}

export function purgeExpiredSessions() {
  db.prepare("DELETE FROM sessions WHERE expires_at < ?").run(now());
}

/* ------------------------------------------------------ email verification */

db.exec(`
CREATE TABLE IF NOT EXISTS pending_signups (
  id              TEXT PRIMARY KEY,
  email           TEXT NOT NULL,
  name            TEXT NOT NULL,
  password_hash   TEXT NOT NULL,
  password_salt   TEXT NOT NULL,
  code_hash       TEXT NOT NULL,
  code_expires_at TEXT NOT NULL,
  attempts        INTEGER NOT NULL DEFAULT 0,
  sends           INTEGER NOT NULL DEFAULT 1,
  last_sent_at    TEXT NOT NULL,
  created_at      TEXT NOT NULL,
  expires_at      TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_pending_email ON pending_signups(email);

CREATE TABLE IF NOT EXISTS mail_log (
  id      INTEGER PRIMARY KEY AUTOINCREMENT,
  email   TEXT NOT NULL,
  kind    TEXT NOT NULL,
  sent_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_mail_log_email ON mail_log(email, sent_at);
`);

// Accounts created from now on record when their email was verified.
if (!db.prepare("PRAGMA table_info(users)").all().some((c) => c.name === "email_verified_at")) {
  db.exec("ALTER TABLE users ADD COLUMN email_verified_at TEXT");
}

/** A sign-up waiting for its emailed code. `id` is known only to the browser that signed up. */
export function createPendingSignup({ email, name, passwordHash, passwordSalt, expiresAt }) {
  const id = crypto.randomBytes(24).toString("base64url");
  const stamp = now();
  db.prepare(
    `INSERT INTO pending_signups
       (id, email, name, password_hash, password_salt, code_hash, code_expires_at, attempts, sends, last_sent_at, created_at, expires_at)
     VALUES (?, ?, ?, ?, ?, '', ?, 0, 1, ?, ?, ?)`,
  ).run(id, email, name, passwordHash, passwordSalt, stamp, stamp, stamp, expiresAt);
  return getPendingSignup(id);
}

export const getPendingSignup = (id) => db.prepare("SELECT * FROM pending_signups WHERE id = ?").get(id);

export const listPendingSignupsForEmail = (email) =>
  db
    .prepare("SELECT * FROM pending_signups WHERE email = ? AND expires_at > ? ORDER BY created_at DESC, rowid DESC")
    .all(email, now());

const PENDING_COLUMNS = {
  codeHash: "code_hash",
  codeExpiresAt: "code_expires_at",
  attempts: "attempts",
  sends: "sends",
  lastSentAt: "last_sent_at",
};

export function updatePendingSignup(id, patch) {
  const keys = Object.keys(patch).filter((key) => PENDING_COLUMNS[key]);
  if (keys.length === 0) return;
  db.prepare(`UPDATE pending_signups SET ${keys.map((key) => `${PENDING_COLUMNS[key]} = ?`).join(", ")} WHERE id = ?`).run(
    ...keys.map((key) => patch[key]),
    id,
  );
}

export function deletePendingSignup(id) {
  db.prepare("DELETE FROM pending_signups WHERE id = ?").run(id);
}

export function deletePendingSignupsForEmail(email) {
  db.prepare("DELETE FROM pending_signups WHERE email = ?").run(email);
}

/** Keep only the newest `keep` attempts for an address. */
export function trimPendingSignups(email, keep) {
  for (const row of listPendingSignupsForEmail(email).slice(keep)) deletePendingSignup(row.id);
}

export function purgeExpiredPendingSignups() {
  db.prepare("DELETE FROM pending_signups WHERE expires_at < ?").run(now());
  db.prepare("DELETE FROM mail_log WHERE sent_at < ?").run(new Date(Date.now() - 86400_000).toISOString());
}

export function logMail(email, kind) {
  db.prepare("INSERT INTO mail_log (email, kind, sent_at) VALUES (?, ?, ?)").run(email, kind, now());
}

/** How many emails went to this address in the last `seconds`. */
export const countRecentMail = (email, seconds) =>
  db
    .prepare("SELECT COUNT(*) AS n FROM mail_log WHERE email = ? AND sent_at > ?")
    .get(email, new Date(Date.now() - seconds * 1000).toISOString()).n;
