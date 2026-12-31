export interface Env {
  DB: D1Database;
  /** Owner's email address. Secret, set in the Cloudflare dashboard. */
  OWNER_EMAIL?: string;
  /** Key that opens the admin desk. Secret, set in the Cloudflare dashboard. */
  ADMIN_SECRET_KEY?: string;
  /** Verification emails, sent from a Gmail account with an app password. */
  GMAIL_USER?: string;
  GMAIL_APP_PASSWORD?: string;
  /** Optional alternative to Gmail: https://www.brevo.com (free plan). GMAIL_USER is still the sender address. */
  BREVO_API_KEY?: string;
  /** Only for other mail servers and the tests. Gmail needs none of these. */
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_SECURE?: string;
}

export interface SessionUser {
  id: string;
  email: string;
  name: string;
  isAdmin: boolean;
}

export interface Auth {
  tokenHash: string;
  user: SessionUser;
  adminUnlocked: boolean;
}

export interface Ctx {
  req: Request;
  env: Env;
  db: D1Database;
  auth: Auth | null;
  ip: string;
  /** Extra response headers, such as the session cookie. */
  headers: Headers;
}

/** An error whose message is safe to show to the visitor. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export const SHOP_NAME = "BLOXXY SHOP";

export const iso = (ms = Date.now()) => new Date(ms).toISOString();
export const secondsUntil = (ms: number) => Math.max(0, Math.ceil((ms - Date.now()) / 1000));

export function base64(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return btoa(text);
}

export function randomToken(length = 32): string {
  return base64(crypto.getRandomValues(new Uint8Array(length))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export async function sha256(value: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  return [...digest].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** Compares two strings without revealing where they differ. */
export async function same(a: string, b: string): Promise<boolean> {
  const [x, y] = await Promise.all([sha256(a), sha256(b)]);
  let diff = 0;
  for (let i = 0; i < x.length; i++) diff |= x.charCodeAt(i) ^ y.charCodeAt(i);
  return diff === 0;
}

/** A uniformly random 6-digit code. */
export function sixDigits(): string {
  const box = new Uint32Array(1);
  do crypto.getRandomValues(box);
  while (box[0] >= 4_294_000_000);
  return String(box[0] % 1_000_000).padStart(6, "0");
}

export async function readJson(req: Request, maxBytes = 64_000): Promise<Record<string, any>> {
  const text = await req.text();
  if (text.length > maxBytes) throw new HttpError(413, "TOO_LARGE", "That is too much data to send at once.");
  try {
    const body = JSON.parse(text || "{}");
    if (body && typeof body === "object" && !Array.isArray(body)) return body;
  } catch {
    /* handled below */
  }
  throw new HttpError(400, "BAD_JSON", "The request could not be read.");
}

/**
 * Counts an action and refuses it past the limit. Kept in D1 because Workers run
 * in many places at once and share no memory.
 */
export async function limit(
  db: D1Database,
  key: string,
  max: number,
  windowSeconds: number,
  message = "Too many attempts. Please wait a little and try again.",
  code = "RATE_LIMITED",
): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (key, count, reset_at) VALUES (?1, 1, ?2)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN reset_at <= ?3 THEN 1 ELSE count + 1 END,
         reset_at = CASE WHEN reset_at <= ?3 THEN ?2 ELSE reset_at END
       RETURNING count`,
    )
    .bind(key, now + windowSeconds, now)
    .first<{ count: number }>();
  if (row && row.count > max) throw new HttpError(429, code, message);
}

export const isUniqueError = (error: unknown) => /UNIQUE constraint failed/i.test(String((error as Error)?.message ?? error));

export function requireAdmin(ctx: Ctx) {
  if (!ctx.auth?.adminUnlocked) throw new HttpError(401, "UNAUTHORIZED", "Unlock the admin desk first.");
}
