/**
 * Accounts, email verification, sessions and the admin lock.
 *
 *   • Passwords are hashed with scrypt and a per-user random salt.
 *   • Signing up does not create an account. It stores a pending sign-up and
 *     emails a 6-digit code; the account exists only after that code is
 *     entered. Each code is tied to the sign-up attempt it was sent for, so a
 *     code triggered by someone else can never activate their password.
 *   • A session is a random 256-bit token held in an HttpOnly cookie; only its
 *     SHA-256 is stored, so a database leak cannot be replayed as a login.
 *   • The admin desk needs BOTH: a session for the owner's email (so the
 *     correct password was given) and the admin secret key.
 */
import crypto from "node:crypto";
import { promisify } from "node:util";
import express from "express";
import { config } from "./config.js";
import { isOwnerEmail, normaliseEmail, verifyAdminKey } from "./adminLock.js";
import { mailDelivery, sendVerificationEmail } from "./mailer.js";
import {
  countRecentMail,
  createPendingSignup,
  createSession,
  createUser,
  deletePendingSignup,
  deletePendingSignupsForEmail,
  deleteSession,
  getPendingSignup,
  getSessionWithUser,
  getUserByEmail,
  listPendingSignupsForEmail,
  logMail,
  purgeExpiredPendingSignups,
  purgeExpiredSessions,
  setSessionAdminUntil,
  touchUserLogin,
  trimPendingSignups,
  updatePendingSignup,
} from "./db.js";

const scrypt = promisify(crypto.scrypt);
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1 };
const KEY_LENGTH = 64;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function fail(status, code, message) {
  const err = new Error(message);
  err.statusCode = status;
  err.code = code;
  return err;
}

async function hashPassword(password, salt = crypto.randomBytes(16)) {
  const derived = await scrypt(password, salt, KEY_LENGTH, SCRYPT_OPTIONS);
  return { hash: derived.toString("base64"), salt: salt.toString("base64") };
}

async function verifyPassword(password, saltB64, hashB64) {
  const expected = Buffer.from(hashB64, "base64");
  const derived = await scrypt(password, Buffer.from(saltB64, "base64"), expected.length, SCRYPT_OPTIONS);
  return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
}

// Spent on unknown emails so response time does not reveal which accounts exist.
const DUMMY = await hashPassword(crypto.randomBytes(18).toString("base64"));

const hashToken = (token) => crypto.createHash("sha256").update(token).digest("hex");

function readCookie(req, name) {
  const header = req.headers.cookie;
  if (!header) return "";
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i !== -1 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return "";
}

function writeCookie(req, res, token, maxAgeSeconds) {
  const attrs = [`${config.cookieName}=${token}`, "Path=/", "HttpOnly", "SameSite=Lax", `Max-Age=${maxAgeSeconds}`];
  if (config.cookieSecure || req.secure) attrs.push("Secure");
  res.append("Set-Cookie", attrs.join("; "));
}

const publicUser = (row) => ({
  id: row.id,
  email: row.email,
  name: row.name,
  // "isAdmin" means: this account is the owner's and may be asked for the secret key.
  isAdmin: isOwnerEmail(row.email),
});

const adminUntil = () => new Date(Date.now() + config.adminUnlockHours * 3600_000).toISOString();
const fromNow = (ms) => new Date(Date.now() + ms).toISOString();
const secondsUntil = (time) => Math.max(0, Math.ceil((new Date(time).getTime() - Date.now()) / 1000));

function startSession(req, res, user, { unlockAdmin = false } = {}) {
  const token = crypto.randomBytes(32).toString("base64url");
  const maxAge = config.sessionDays * 86400;
  createSession({
    tokenHash: hashToken(token),
    userId: user.id,
    expiresAt: fromNow(maxAge * 1000),
    adminUntil: unlockAdmin ? adminUntil() : null,
  });
  writeCookie(req, res, token, maxAge);
}

/* ------------------------------------------------------ email verification */

const newCode = () => crypto.randomInt(0, 1_000_000).toString().padStart(6, "0");

/** Stored instead of the code. Salted with the attempt id, so codes are not interchangeable. */
const hashCode = (pendingId, code) => crypto.createHash("sha256").update(`${pendingId}:${code}`).digest("hex");

const resendWait = (pending) =>
  secondsUntil(new Date(pending.last_sent_at).getTime() + config.verifyResendSeconds * 1000);

const findPending = (id) => {
  const pending = /^[A-Za-z0-9_-]{20,60}$/.test(id) ? getPendingSignup(id) : undefined;
  return pending && new Date(pending.expires_at) > new Date() ? pending : null;
};

/** What the browser needs to show the "enter your code" step. Never includes the code. */
function pendingView(pending, delivery) {
  return {
    ok: true,
    status: "verify",
    pendingId: pending.id,
    email: pending.email,
    resendIn: resendWait(pending),
    expiresIn: secondsUntil(pending.code_expires_at),
    delivery,
  };
}

/** Issue a fresh code for this attempt and email it. */
async function sendCode(pending, { first = false } = {}) {
  // Stops this endpoint being used to flood someone's inbox.
  if (countRecentMail(pending.email, 3600) >= config.verifyEmailsPerHour) {
    throw fail(
      429,
      "EMAIL_RATE_LIMITED",
      "Too many verification emails were requested for this address. Try again in an hour.",
    );
  }

  const code = newCode();
  let delivery;
  try {
    delivery = await sendVerificationEmail({ to: pending.email, name: pending.name, code });
  } catch (error) {
    console.error("[mail] could not send the verification email:", error?.message || error);
    throw fail(502, "EMAIL_SEND_FAILED", "We could not send the verification email. Please try again in a moment.");
  }

  logMail(pending.email, "verify");
  updatePendingSignup(pending.id, {
    codeHash: hashCode(pending.id, code),
    codeExpiresAt: fromNow(config.verifyCodeMinutes * 60_000),
    attempts: 0,
    sends: first ? 1 : pending.sends + 1,
    lastSentAt: new Date().toISOString(),
  });
  return delivery;
}

/** Attaches `req.auth` when the request carries a live session cookie. */
export function loadSession(req, _res, next) {
  req.auth = null;
  const token = readCookie(req, config.cookieName);
  if (token && /^[A-Za-z0-9_-]{30,80}$/.test(token)) {
    const tokenHash = hashToken(token);
    const row = getSessionWithUser(tokenHash);
    if (row && new Date(row.expires_at) > new Date()) {
      const user = publicUser(row);
      req.auth = {
        tokenHash,
        user,
        adminUnlocked: user.isAdmin && Boolean(row.admin_until) && new Date(row.admin_until) > new Date(),
      };
    } else if (row) {
      deleteSession(tokenHash);
    }
  }
  next();
}

export function createAuthRouter({ rateLimit }) {
  const router = express.Router();

  router.get("/me", (req, res) => {
    res.json({ ok: true, user: req.auth?.user ?? null, adminUnlocked: Boolean(req.auth?.adminUnlocked) });
  });

  // Step 1 of 2 — store a pending sign-up and email the code. No account, no session.
  router.post("/signup", rateLimit({ windowMs: 600_000, max: 10 }), async (req, res, next) => {
    try {
      const name = String(req.body?.name ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
      const email = normaliseEmail(req.body?.email);
      const password = String(req.body?.password ?? "");

      if (name.length < 2) throw fail(400, "BAD_NAME", "Enter your name.");
      if (!EMAIL.test(email) || email.length > 160) throw fail(400, "BAD_EMAIL", "Enter a valid email address.");
      if (password.length < 8) throw fail(400, "WEAK_PASSWORD", "Use at least 8 characters for your password.");
      if (password.length > 128) throw fail(400, "BAD_PASSWORD", "That password is too long.");

      // The owner's address cannot be claimed by anyone who lacks the secret key.
      const owner = isOwnerEmail(email);
      if (owner && !verifyAdminKey(req.body?.adminKey)) {
        throw fail(
          403,
          "ADMIN_KEY_REQUIRED",
          "This email is reserved for the shop owner. Enter the correct admin secret key to create it.",
        );
      }
      if (getUserByEmail(email)) {
        throw fail(409, "EMAIL_TAKEN", "An account with this email already exists. Log in instead.");
      }

      purgeExpiredPendingSignups();
      const { hash, salt } = await hashPassword(password);
      const pending = createPendingSignup({
        email,
        name,
        passwordHash: hash,
        passwordSalt: salt,
        expiresAt: fromNow(config.pendingSignupHours * 3600_000),
      });

      let delivery;
      try {
        delivery = await sendCode(pending, { first: true });
      } catch (error) {
        deletePendingSignup(pending.id);
        throw error;
      }
      trimPendingSignups(email, 3);
      res.status(202).json(pendingView(getPendingSignup(pending.id), delivery));
    } catch (error) {
      next(error);
    }
  });

  // Step 2 of 2 — the emailed code turns the pending sign-up into an account and logs in.
  router.post("/verify-email", rateLimit({ windowMs: 600_000, max: 30 }), (req, res, next) => {
    try {
      const pending = findPending(String(req.body?.pendingId ?? ""));
      const code = String(req.body?.code ?? "").replace(/\D/g, "");

      if (!pending) throw fail(410, "SIGNUP_EXPIRED", "This sign-up has expired. Please sign up again.");
      if (pending.attempts >= config.verifyMaxTries) {
        throw fail(429, "CODE_LOCKED", "Too many wrong codes. Request a new code.");
      }
      if (new Date(pending.code_expires_at) <= new Date()) {
        throw fail(410, "CODE_EXPIRED", "That code has expired. Request a new one.");
      }

      const expected = Buffer.from(pending.code_hash, "hex");
      const supplied = Buffer.from(hashCode(pending.id, code), "hex");
      if (code.length !== 6 || expected.length !== supplied.length || !crypto.timingSafeEqual(expected, supplied)) {
        const attempts = pending.attempts + 1;
        updatePendingSignup(pending.id, { attempts });
        const left = config.verifyMaxTries - attempts;
        throw left > 0
          ? fail(400, "BAD_CODE", `That code is not correct. ${left} ${left === 1 ? "try" : "tries"} left.`)
          : fail(429, "CODE_LOCKED", "Too many wrong codes. Request a new code.");
      }

      if (getUserByEmail(pending.email)) {
        deletePendingSignupsForEmail(pending.email);
        throw fail(409, "EMAIL_TAKEN", "This email is already verified. Log in instead.");
      }

      const user = createUser({
        email: pending.email,
        name: pending.name,
        passwordHash: pending.password_hash,
        passwordSalt: pending.password_salt,
      });
      // Any other attempts for this address (and their passwords) are discarded.
      deletePendingSignupsForEmail(pending.email);

      // The owner proved the secret key at sign-up, so the desk is open for this session.
      const owner = isOwnerEmail(user.email);
      startSession(req, res, user, { unlockAdmin: owner });
      res.status(201).json({ ok: true, user: publicUser(user), adminUnlocked: owner });
    } catch (error) {
      next(error);
    }
  });

  router.post("/resend-code", rateLimit({ windowMs: 600_000, max: 10 }), async (req, res, next) => {
    try {
      const pending = findPending(String(req.body?.pendingId ?? ""));
      if (!pending) throw fail(410, "SIGNUP_EXPIRED", "This sign-up has expired. Please sign up again.");

      const wait = resendWait(pending);
      if (wait > 0) {
        res.set("Retry-After", String(wait));
        throw fail(429, "RESEND_TOO_SOON", `You can request another code in ${wait} seconds.`);
      }
      const delivery = await sendCode(pending);
      res.json(pendingView(getPendingSignup(pending.id), delivery));
    } catch (error) {
      next(error);
    }
  });

  router.post("/login", rateLimit({ windowMs: 60_000, max: 10 }), async (req, res, next) => {
    try {
      const email = normaliseEmail(req.body?.email);
      const password = String(req.body?.password ?? "").slice(0, 256);
      const user = email ? getUserByEmail(email) : undefined;

      if (!user) {
        // Not verified yet? Proving the sign-up password resumes the code step.
        const attempts = email ? listPendingSignupsForEmail(email).slice(0, 3) : [];
        let match = null;
        for (const attempt of attempts) {
          if (await verifyPassword(password, attempt.password_salt, attempt.password_hash)) {
            match = attempt;
            break;
          }
        }
        if (attempts.length === 0) await verifyPassword(password, DUMMY.salt, DUMMY.hash);
        if (!match) throw fail(401, "BAD_CREDENTIALS", "Incorrect email or password.");

        let delivery = mailDelivery();
        if (resendWait(match) === 0) {
          try {
            delivery = await sendCode(match);
          } catch (error) {
            // Over the hourly limit: still show the code step for the last email sent.
            if (error.code !== "EMAIL_RATE_LIMITED") throw error;
          }
        }
        return res.status(403).json({
          ...pendingView(getPendingSignup(match.id), delivery),
          ok: false,
          code: "EMAIL_NOT_VERIFIED",
          error: "Your email is not verified yet. Enter the code we emailed you to finish creating your account.",
        });
      }

      if (!(await verifyPassword(password, user.password_salt, user.password_hash))) {
        throw fail(401, "BAD_CREDENTIALS", "Incorrect email or password.");
      }

      purgeExpiredSessions();
      touchUserLogin(user.id);
      // Logging in never opens the admin desk on its own — the key is asked for separately.
      startSession(req, res, user);
      res.json({ ok: true, user: publicUser(user), adminUnlocked: false });
    } catch (error) {
      next(error);
    }
  });

  router.post("/logout", (req, res) => {
    if (req.auth) deleteSession(req.auth.tokenHash);
    writeCookie(req, res, "", 0);
    res.json({ ok: true, user: null, adminUnlocked: false });
  });

  router.post("/admin/unlock", rateLimit({ windowMs: 60_000, max: 6 }), (req, res, next) => {
    try {
      if (!req.auth) throw fail(401, "NOT_SIGNED_IN", "Log in first.");
      if (!req.auth.user.isAdmin) throw fail(403, "NOT_OWNER", "This account cannot open the admin desk.");
      if (!verifyAdminKey(req.body?.key)) throw fail(401, "BAD_ADMIN_KEY", "That secret key is not correct.");
      setSessionAdminUntil(req.auth.tokenHash, adminUntil());
      res.json({ ok: true, user: req.auth.user, adminUnlocked: true });
    } catch (error) {
      next(error);
    }
  });

  router.post("/admin/lock", (req, res) => {
    if (req.auth) setSessionAdminUntil(req.auth.tokenHash, null);
    res.json({ ok: true, user: req.auth?.user ?? null, adminUnlocked: false });
  });

  return router;
}
