/**
 * Accounts, email verification, sessions and the admin lock.
 *
 *   • Passwords never reach this server. The browser stretches them with 600,000
 *     rounds of PBKDF2 and sends the result, because the free Workers plan allows
 *     only 10 ms of computing per request. What arrives is salted and hashed
 *     again before it is stored, so a leaked database cannot be used to log in
 *     and every password guess still costs the full 600,000 rounds.
 *   • Signing up only emails a 6-digit code. The account exists after it is entered.
 *   • A session is a random token in an HttpOnly cookie; only its hash is stored.
 *   • The admin desk needs the owner's session AND the admin secret key, which
 *     lives in Cloudflare's encrypted secrets and nowhere in this project.
 */
import { mailDelivery, sendVerificationEmail } from "./mail";
import { HttpError, isUniqueError, iso, limit, randomToken, same, secondsUntil, sha256, sixDigits, type Auth, type Ctx, type Env, type SessionUser } from "./util";

const EMAIL = /^[^\s@<>"',;:\\]+@[^\s@<>"',;:\\]+\.[^\s@<>"',;:\\]{2,}$/;
const COOKIE = "bloxxy_session";
const SESSION_DAYS = 30;
const ADMIN_HOURS = 8;
const CODE_MINUTES = 15;
const CODE_TRIES = 5;
const RESEND_SECONDS = 60;
const EMAILS_PER_HOUR = 5;
/** Gmail allows about 500 a day. Stay below it so the account is never blocked. */
const EMAILS_PER_DAY = 400;

interface UserRow {
  id: string;
  email: string;
  name: string;
  password_hash: string;
  password_salt: string;
}

interface PendingRow extends UserRow {
  code_hash: string;
  code_expires_at: string;
  attempts: number;
  last_sent_at: string;
}

const cleanEmail = (value: unknown) => String(value ?? "").trim().toLowerCase();
const cleanKey = (value: unknown) => String(value ?? "").replace(/\s+/g, "").toUpperCase();

const isOwner = (env: Env, email: string) => cleanEmail(env.OWNER_EMAIL) !== "" && cleanEmail(env.OWNER_EMAIL) === email;
export const adminReady = (env: Env) => cleanEmail(env.OWNER_EMAIL) !== "" && cleanKey(env.ADMIN_SECRET_KEY).length >= 12;

async function checkAdminKey(env: Env, key: unknown): Promise<boolean> {
  if (!adminReady(env)) throw new HttpError(503, "ADMIN_NOT_SET_UP", "The admin key is not set up on the server yet.");
  return same(cleanKey(key), cleanKey(env.ADMIN_SECRET_KEY));
}

const publicUser = (env: Env, row: { id: string; email: string; name: string }): SessionUser => ({
  id: row.id,
  email: row.email,
  name: row.name,
  isAdmin: isOwner(env, row.email),
});

const hashPassword = (salt: string, passwordKey: string) => sha256(`${salt}:${passwordKey}`);
const passwordMatches = async (row: UserRow, passwordKey: string) => same(row.password_hash, await hashPassword(row.password_salt, passwordKey));

function readPasswordKey(value: unknown): string {
  if (typeof value !== "string" || !/^[A-Za-z0-9+/]{43}=$/.test(value)) {
    throw new HttpError(400, "BAD_PASSWORD", "Your browser could not prepare the password. Refresh the page and try again.");
  }
  return value;
}

/* ---------------------------------------------------------------- sessions */

function setCookie(ctx: Ctx, token: string, maxAge: number) {
  const secure = new URL(ctx.req.url).protocol === "https:" ? "; Secure" : "";
  ctx.headers.append("Set-Cookie", `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`);
}

async function startSession(ctx: Ctx, userId: string, unlockAdmin: boolean) {
  const token = randomToken();
  await ctx.db
    .prepare("INSERT INTO sessions (token_hash, user_id, created_at, expires_at, admin_until) VALUES (?, ?, ?, ?, ?)")
    .bind(await sha256(token), userId, iso(), iso(Date.now() + SESSION_DAYS * 86_400_000), unlockAdmin ? iso(Date.now() + ADMIN_HOURS * 3_600_000) : null)
    .run();
  setCookie(ctx, token, SESSION_DAYS * 86_400);
}

export async function loadSession(req: Request, env: Env): Promise<Auth | null> {
  const token = req.headers.get("cookie")?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]{30,80})(?:;|$)`))?.[1];
  if (!token) return null;
  const tokenHash = await sha256(token);
  const row = await env.DB.prepare(
    `SELECT s.admin_until, u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
  )
    .bind(tokenHash, iso())
    .first<{ admin_until: string | null; id: string; email: string; name: string }>();
  if (!row) return null;
  const user = publicUser(env, row);
  return { tokenHash, user, adminUnlocked: user.isAdmin && row.admin_until !== null && row.admin_until > iso() };
}

const snapshot = (auth: Auth | null) => ({ user: auth?.user ?? null, adminUnlocked: Boolean(auth?.adminUnlocked) });
export const me = async (ctx: Ctx) => snapshot(ctx.auth);

/* ------------------------------------------------------ email verification */

const hashCode = (pendingId: string, code: string) => sha256(`${pendingId}:${code}`);
const resendIn = (row: PendingRow) => secondsUntil(Date.parse(row.last_sent_at) + RESEND_SECONDS * 1000);

const pendingView = (row: PendingRow, delivery: string) => ({ status: "verify", pendingId: row.id, email: row.email, resendIn: resendIn(row), delivery });

const findPending = async (db: D1Database, id: unknown) => {
  const row = await db.prepare("SELECT * FROM pending_signups WHERE id = ? AND expires_at > ?").bind(String(id ?? ""), iso()).first<PendingRow>();
  if (!row) throw new HttpError(410, "SIGNUP_EXPIRED", "This sign-up has expired. Please sign up again.");
  return row;
};

/** Emails a fresh code for this sign-up. The code itself is never returned. */
async function sendCode(ctx: Ctx, row: { id: string; email: string; name: string }) {
  await limit(ctx.db, `mail:${row.email}`, EMAILS_PER_HOUR, 3600, "Too many verification emails were requested for this address. Try again in an hour.", "EMAIL_RATE_LIMITED");
  await limit(ctx.db, "mail:all", EMAILS_PER_DAY, 86_400, "We cannot send more emails today. Please try again tomorrow.", "EMAIL_RATE_LIMITED");
  const code = sixDigits();
  let delivery: string;
  try {
    delivery = await sendVerificationEmail(ctx.env, row.email, row.name, code, CODE_MINUTES);
  } catch (error) {
    console.error("Could not send the verification email:", (error as Error).message);
    // A failed send should not use up the visitor's allowance.
    await ctx.db.prepare("UPDATE rate_limits SET count = count - 1 WHERE key = ?").bind(`mail:${row.email}`).run();
    throw new HttpError(502, "EMAIL_SEND_FAILED", "We could not send the verification email. Please try again in a moment.");
  }
  const updated = await ctx.db
    .prepare("UPDATE pending_signups SET code_hash = ?, code_expires_at = ?, attempts = 0, last_sent_at = ? WHERE id = ? RETURNING *")
    .bind(await hashCode(row.id, code), iso(Date.now() + CODE_MINUTES * 60_000), iso(), row.id)
    .first<PendingRow>();
  return pendingView(updated!, delivery);
}

/** Step 1 of 2: stores a pending sign-up and emails the code. No account, no session. */
export async function signup(ctx: Ctx, body: Record<string, any>) {
  await limit(ctx.db, `signup:${ctx.ip}`, 10, 600);
  const name = String(body.name ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  const email = cleanEmail(body.email);
  if (name.length < 2) throw new HttpError(400, "BAD_NAME", "Enter your name.");
  if (!EMAIL.test(email) || email.length > 160) throw new HttpError(400, "BAD_EMAIL", "Enter a valid email address.");
  const passwordKey = readPasswordKey(body.passwordKey);

  // The owner's address cannot be claimed by anyone who lacks the secret key.
  if (isOwner(ctx.env, email)) {
    await limit(ctx.db, "adminkey:signup", 10, 600);
    if (!(await checkAdminKey(ctx.env, body.adminKey))) {
      throw new HttpError(403, "ADMIN_KEY_REQUIRED", "This email is reserved for the shop owner. Enter the correct admin secret key to create it.");
    }
  }
  if (await ctx.db.prepare("SELECT 1 FROM users WHERE email = ?").bind(email).first()) {
    throw new HttpError(409, "EMAIL_TAKEN", "An account with this email already exists. Log in instead.");
  }

  const id = randomToken(24);
  const salt = randomToken(16);
  const stamp = iso();
  await ctx.db
    .prepare(
      `INSERT INTO pending_signups (id, email, name, password_hash, password_salt, code_hash, code_expires_at, last_sent_at, created_at, expires_at)
       VALUES (?1, ?2, ?3, ?4, ?5, '', ?6, ?6, ?6, ?7)`,
    )
    .bind(id, email, name, await hashPassword(salt, passwordKey), salt, stamp, iso(Date.now() + 86_400_000))
    .run();
  try {
    return await sendCode(ctx, { id, email, name });
  } catch (error) {
    await ctx.db.prepare("DELETE FROM pending_signups WHERE id = ?").bind(id).run();
    throw error;
  }
}

/** Step 2 of 2: the emailed code turns the pending sign-up into an account and logs in. */
export async function verifyEmail(ctx: Ctx, body: Record<string, any>) {
  await limit(ctx.db, `verify:${ctx.ip}`, 30, 600);
  const pending = await findPending(ctx.db, body.pendingId);
  if (pending.code_expires_at <= iso()) throw new HttpError(410, "CODE_EXPIRED", "That code has expired. Request a new one.");
  const locked = new HttpError(429, "CODE_LOCKED", "Too many wrong codes. Request a new code.");
  // Counted before checking, so parallel guesses cannot get extra tries.
  const tried = await ctx.db
    .prepare("UPDATE pending_signups SET attempts = attempts + 1 WHERE id = ? AND attempts < ? RETURNING attempts")
    .bind(pending.id, CODE_TRIES)
    .first<{ attempts: number }>();
  if (!tried) throw locked;
  if (!(await same(pending.code_hash, await hashCode(pending.id, String(body.code ?? "").replace(/\D/g, ""))))) {
    const left = CODE_TRIES - tried.attempts;
    throw left > 0 ? new HttpError(400, "BAD_CODE", `That code is not correct. ${left} ${left === 1 ? "try" : "tries"} left.`) : locked;
  }

  const id = `U-${crypto.randomUUID()}`;
  const stamp = iso();
  try {
    // Both or neither: other attempts for this address, and their passwords, are discarded.
    await ctx.db.batch([
      ctx.db
        .prepare("INSERT INTO users (id, email, name, password_hash, password_salt, created_at, email_verified_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)")
        .bind(id, pending.email, pending.name, pending.password_hash, pending.password_salt, stamp),
      ctx.db.prepare("DELETE FROM pending_signups WHERE email = ?").bind(pending.email),
    ]);
  } catch (error) {
    if (isUniqueError(error)) throw new HttpError(409, "EMAIL_TAKEN", "This email is already verified. Log in instead.");
    throw error;
  }
  // The owner proved the secret key at sign-up, so the desk is open for this session.
  const user = publicUser(ctx.env, { id, email: pending.email, name: pending.name });
  await startSession(ctx, id, user.isAdmin);
  return { user, adminUnlocked: user.isAdmin };
}

export async function resendCode(ctx: Ctx, body: Record<string, any>) {
  await limit(ctx.db, `resend:${ctx.ip}`, 10, 600);
  const pending = await findPending(ctx.db, body.pendingId);
  const wait = resendIn(pending);
  if (wait > 0) throw new HttpError(429, "RESEND_TOO_SOON", `You can request another code in ${wait} seconds.`);
  return sendCode(ctx, pending);
}

export async function login(ctx: Ctx, body: Record<string, any>) {
  const email = cleanEmail(body.email);
  await limit(ctx.db, `login:${ctx.ip}`, 10, 60);
  await limit(ctx.db, `login:${email.slice(0, 160)}`, 30, 900);
  const passwordKey = readPasswordKey(body.passwordKey);
  const wrong = new HttpError(401, "BAD_CREDENTIALS", "Incorrect email or password.");
  const row = await ctx.db.prepare("SELECT * FROM users WHERE email = ?").bind(email).first<UserRow>();

  if (!row) {
    // Not verified yet? Proving the sign-up password resumes the code step.
    const { results } = await ctx.db
      .prepare("SELECT * FROM pending_signups WHERE email = ? AND expires_at > ? ORDER BY created_at DESC LIMIT 5")
      .bind(email, iso())
      .all<PendingRow>();
    for (const pending of results) {
      if (!(await passwordMatches(pending, passwordKey))) continue;
      let next = pendingView(pending, mailDelivery(ctx.env));
      if (resendIn(pending) === 0) {
        try {
          next = await sendCode(ctx, pending);
        } catch (error) {
          // Over the hourly limit: still show the code step for the last email sent.
          if (!(error instanceof HttpError && error.code === "EMAIL_RATE_LIMITED")) throw error;
        }
      }
      throw new HttpError(403, "EMAIL_NOT_VERIFIED", "Your email is not verified yet. Enter the code we emailed you to finish creating your account.", next);
    }
    throw wrong;
  }

  if (!(await passwordMatches(row, passwordKey))) throw wrong;
  await ctx.db.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").bind(iso(), row.id).run();
  // Logging in never opens the admin desk on its own: the key is asked for separately.
  await startSession(ctx, row.id, false);
  return { user: publicUser(ctx.env, row), adminUnlocked: false };
}

export async function logout(ctx: Ctx) {
  if (ctx.auth) await ctx.db.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(ctx.auth.tokenHash).run();
  setCookie(ctx, "", 0);
  return snapshot(null);
}

const setAdminUntil = (ctx: Ctx, until: string | null) =>
  ctx.db.prepare("UPDATE sessions SET admin_until = ? WHERE token_hash = ?").bind(until, ctx.auth!.tokenHash).run();

export async function unlockAdmin(ctx: Ctx, body: Record<string, any>) {
  if (!ctx.auth) throw new HttpError(401, "NOT_SIGNED_IN", "Log in first.");
  if (!ctx.auth.user.isAdmin) throw new HttpError(403, "NOT_OWNER", "This account cannot open the admin desk.");
  await limit(ctx.db, "adminkey:unlock", 5, 300, "Too many wrong keys. Try again in 5 minutes.");
  if (!(await checkAdminKey(ctx.env, body.key))) throw new HttpError(401, "BAD_ADMIN_KEY", "That secret key is not correct.");
  await ctx.db.prepare("DELETE FROM rate_limits WHERE key = 'adminkey:unlock'").run();
  await setAdminUntil(ctx, iso(Date.now() + ADMIN_HOURS * 3_600_000));
  return { user: ctx.auth.user, adminUnlocked: true };
}

export async function lockAdmin(ctx: Ctx) {
  if (ctx.auth) await setAdminUntil(ctx, null);
  return { user: ctx.auth?.user ?? null, adminUnlocked: false };
}
