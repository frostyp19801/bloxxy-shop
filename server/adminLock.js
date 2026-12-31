/**
 * Owner lock.
 *
 * Who may open the admin desk is decided by two salted values stored in
 * `server/admin-lock.json`:
 *   • emailHash — SHA-256 of the owner's email address
 *   • hash/salt — PBKDF2-HMAC-SHA256 of the admin secret key
 *
 * Neither the email nor the key is stored anywhere in this project. Rotate
 * them with `node server/set-admin-key.js`.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "./config.js";

export const LOCK_ITERATIONS = 120000;
export const LOCK_FILE = process.env.ADMIN_LOCK_FILE || path.join(ROOT, "server", "admin-lock.json");

export const normaliseEmail = (email) => String(email ?? "").trim().toLowerCase();

/** Keys are compared without spaces and without regard to letter case. */
export const normaliseKey = (key) => String(key ?? "").replace(/\s+/g, "").toUpperCase();

export const hashEmail = (email) => crypto.createHash("sha256").update(normaliseEmail(email)).digest("hex");

/** Build a lock record from a plaintext key + owner email. Used by the CLI and tests. */
export function buildLock({ key, email, iterations = LOCK_ITERATIONS }) {
  const salt = crypto.randomBytes(16);
  const hash = crypto.pbkdf2Sync(normaliseKey(key), salt, iterations, 32, "sha256");
  return {
    iterations,
    salt: salt.toString("base64"),
    hash: hash.toString("base64"),
    emailHash: hashEmail(email),
  };
}

function load() {
  try {
    const raw = JSON.parse(fs.readFileSync(LOCK_FILE, "utf8"));
    if (raw && raw.salt && raw.hash && /^[a-f0-9]{64}$/.test(raw.emailHash) && Number(raw.iterations) >= 10000) {
      return { iterations: Number(raw.iterations), salt: raw.salt, hash: raw.hash, emailHash: raw.emailHash };
    }
  } catch {
    /* not configured yet */
  }
  return null;
}

export const adminLock = load();
export const adminLockReady = Boolean(adminLock);

/** Is this the owner's email? Constant-time comparison of hashes. */
export function isOwnerEmail(email) {
  if (!adminLock) return false;
  const a = Buffer.from(hashEmail(email), "hex");
  const b = Buffer.from(adminLock.emailHash, "hex");
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

/** Does this key open the admin desk? Constant-time comparison of derived keys. */
export function verifyAdminKey(key) {
  if (!adminLock) return false;
  const candidate = normaliseKey(key);
  if (candidate.length < 8 || candidate.length > 200) return false;
  const expected = Buffer.from(adminLock.hash, "base64");
  const derived = crypto.pbkdf2Sync(
    candidate,
    Buffer.from(adminLock.salt, "base64"),
    adminLock.iterations,
    expected.length,
    "sha256",
  );
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}
