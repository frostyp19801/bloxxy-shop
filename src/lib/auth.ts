/**
 * Accounts, email verification and the admin lock.
 *
 * On the live site everything is decided by the server. The password itself never
 * leaves the browser: it is stretched here with PBKDF2 and only the result is
 * sent, because the free Cloudflare plan has no computing time for it.
 *
 * Without a server the same flows run in the browser as a preview: accounts stay
 * in this browser, and the verification message is shown on screen, clearly
 * labelled, because a static page cannot send email.
 */
import { ApiError, LIVE, call } from "./api";
import { fromBase64, pbkdf2Sha256, randomBytes, safeEqual, sha256Bytes, sha256Hex, toBase64 } from "./kdf";
import { PREVIEW_OWNER_HASH } from "./owner";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  /** True only for the shop owner's account — it may be asked for the secret key. */
  isAdmin: boolean;
}

export interface AuthSnapshot {
  user: AuthUser | null;
  /** True once the owner has also supplied the admin secret key this session. */
  adminUnlocked: boolean;
}

export interface SignUpInput {
  name: string;
  email: string;
  password: string;
  adminKey?: string;
}

/** A sign-up that is waiting for its emailed code. */
export interface PendingVerification {
  /** Identifies this sign-up attempt. The code only works together with it. */
  pendingId: string;
  email: string;
  /** Seconds until another code may be requested. */
  resendIn: number;
  /**
   * email   — really sent to the inbox
   * console — the server has no mail service set up; the code is in its console
   * preview — static site with no server; the message is shown on screen
   */
  delivery: "email" | "console" | "preview";
  /** Preview mode only: the message that would have been emailed. */
  preview?: { code: string; name: string };
}

export type AuthMode = "server" | "local";

export const EMPTY_AUTH: AuthSnapshot = { user: null, adminUnlocked: false };
export const MIN_PASSWORD = 8;
export const CODE_LENGTH = 6;
export const CODE_MINUTES = 15;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const LOCAL_ITERATIONS = 120000;
const SERVER_ITERATIONS = 600000;
const MAX_KEY_TRIES = 5;
const KEY_COOLDOWN_MS = 60_000;
const MAX_CODE_TRIES = 5;
const RESEND_SECONDS = 60;

const normaliseEmail = (email: string) => email.trim().toLowerCase();
const normaliseKey = (key: string) => key.replace(/\s+/g, "").toUpperCase();

export const looksLikeEmail = (email: string) => EMAIL.test(email.trim());

export function authMode(gateway: { online: boolean; accounts: boolean }): AuthMode {
  return gateway.online && gateway.accounts ? "server" : "local";
}

/** Preview only. On the live site the server says so when an address is reserved. */
export const isOwnerEmail = (email: string) => !LIVE && sha256Hex(normaliseEmail(email)) === PREVIEW_OWNER_HASH;

/** Preview only: there is nothing real to protect, so any key of 8 or more characters works. */
const previewKeyOk = (key: string) => normaliseKey(key).length >= 8;

/** What the server gets instead of the password. */
async function passwordKey(email: string, password: string): Promise<string> {
  const salt = sha256Bytes(new TextEncoder().encode(`bloxxy-shop:${normaliseEmail(email)}`));
  return toBase64(await pbkdf2Sha256(password.normalize("NFKC"), salt, SERVER_ITERATIONS));
}

function validate(input: SignUpInput): string | null {
  if (input.name.trim().length < 2) return "Enter your name.";
  if (!looksLikeEmail(input.email)) return "Enter a valid email address.";
  if (input.password.length < MIN_PASSWORD) return `Use at least ${MIN_PASSWORD} characters for your password.`;
  if (input.password.length > 128) return "That password is too long.";
  return null;
}

/** Reads a pending verification out of an API reply or an error's details. */
function toPending(value: unknown): PendingVerification | null {
  if (!value || typeof value !== "object") return null;
  const data = value as Record<string, unknown>;
  if (typeof data.pendingId !== "string" || typeof data.email !== "string") return null;
  const delivery = data.delivery === "console" || data.delivery === "preview" ? data.delivery : "email";
  return {
    pendingId: data.pendingId,
    email: data.email,
    resendIn: Math.max(0, Number(data.resendIn) || 0),
    delivery,
    preview: delivery === "preview" ? (data.preview as PendingVerification["preview"]) : undefined,
  };
}

/** If logging in failed only because the email is unverified, this is the step to resume. */
export function pendingFromError(error: unknown): PendingVerification | null {
  return error instanceof ApiError && error.code === "EMAIL_NOT_VERIFIED" ? toPending(error.details) : null;
}

/* ------------------------------------------------------------ server mode -- */

interface ServerAuth {
  ok: true;
  user: AuthUser | null;
  adminUnlocked: boolean;
}

async function request<T>(path: string, body?: unknown): Promise<T> {
  try {
    return await call<T>(path, body === undefined ? undefined : { method: "POST", body: JSON.stringify(body) });
  } catch (error) {
    if (error instanceof ApiError && error.code === "NO_API") {
      throw new ApiError("Could not reach the shop server. Check your connection and try again.", "NO_API", 0);
    }
    throw error;
  }
}

async function server(path: string, body?: unknown): Promise<AuthSnapshot> {
  const data = await request<ServerAuth>(path, body);
  return { user: data.user ?? null, adminUnlocked: Boolean(data.adminUnlocked) };
}

async function serverPending(path: string, body: unknown): Promise<PendingVerification> {
  const pending = toPending(await request<unknown>(path, body));
  if (!pending) throw new ApiError("The shop server sent an unexpected reply. Try again.", "BAD_REPLY", 0);
  return pending;
}

/* ------------------------------------------------------------- local mode -- */

interface LocalAccount {
  id: string;
  email: string;
  name: string;
  salt: string;
  hash: string;
  iterations: number;
  createdAt: string;
  verifiedAt?: string;
}

interface LocalPending {
  id: string;
  email: string;
  name: string;
  salt: string;
  hash: string;
  iterations: number;
  codeHash: string;
  codeExpiresAt: number;
  attempts: number;
  lastSentAt: number;
}

const ACCOUNTS_KEY = "bloxxy-accounts-v1";
const SESSION_KEY = "bloxxy-session-v1";
const UNLOCK_KEY = "bloxxy-admin-unlock-v1";
const TRIES_KEY = "bloxxy-admin-tries-v1";
const PENDING_KEY = "bloxxy-pending-v1";

// Used when the browser blocks storage (private mode, sandboxed frames).
const memory = new Map<string, string>();

type Store = "local" | "session";
const area = (store: Store) => (store === "local" ? window.localStorage : window.sessionStorage);

function read(store: Store, key: string): string | null {
  try {
    return area(store).getItem(key);
  } catch {
    return memory.get(`${store}:${key}`) ?? null;
  }
}

function write(store: Store, key: string, value: string) {
  try {
    area(store).setItem(key, value);
  } catch {
    memory.set(`${store}:${key}`, value);
  }
}

function remove(store: Store, key: string) {
  try {
    area(store).removeItem(key);
  } catch {
    /* fall through */
  }
  memory.delete(`${store}:${key}`);
}

function readList<T>(store: Store, key: string): T[] {
  try {
    const parsed = JSON.parse(read(store, key) ?? "[]");
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

const loadAccounts = () => readList<LocalAccount>("local", ACCOUNTS_KEY);
const loadPending = () => readList<LocalPending>("session", PENDING_KEY).filter((p) => p && typeof p.id === "string");
const savePending = (list: LocalPending[]) => write("session", PENDING_KEY, JSON.stringify(list));

function snapshot(account: LocalAccount): AuthSnapshot {
  const isAdmin = isOwnerEmail(account.email);
  return {
    user: { id: account.id, email: account.email, name: account.name, isAdmin },
    adminUnlocked: isAdmin && read("session", UNLOCK_KEY) === account.id,
  };
}

function currentAccount(): LocalAccount | null {
  const id = read("local", SESSION_KEY);
  return id ? loadAccounts().find((account) => account.id === id) ?? null : null;
}

const randomId = (prefix: string) =>
  `${prefix}-${toBase64(randomBytes(12)).replace(/[^A-Za-z0-9]/g, "").slice(0, 14)}`;

function newCode(): string {
  const bytes = randomBytes(4);
  const value = ((bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]) >>> 0;
  return String(value % 1_000_000).padStart(CODE_LENGTH, "0");
}

const hashCode = (pendingId: string, code: string) => sha256Hex(`${pendingId}:${code}`);

/** Give this attempt a fresh code. There is no server to email it, so it is returned for the on-screen preview. */
function issueLocalCode(pending: LocalPending): PendingVerification {
  const code = newCode();
  pending.codeHash = hashCode(pending.id, code);
  pending.codeExpiresAt = Date.now() + CODE_MINUTES * 60_000;
  pending.attempts = 0;
  pending.lastSentAt = Date.now();
  savePending([...loadPending().filter((p) => p.id !== pending.id), pending]);
  return {
    pendingId: pending.id,
    email: pending.email,
    resendIn: RESEND_SECONDS,
    delivery: "preview",
    preview: { code, name: pending.name },
  };
}

async function localSignUp(input: SignUpInput): Promise<PendingVerification> {
  const email = normaliseEmail(input.email);
  // The owner's address cannot be claimed without the secret key.
  if (isOwnerEmail(email) && !previewKeyOk(input.adminKey ?? "")) {
    throw new ApiError(
      "This email is reserved for the shop owner. Enter the correct admin secret key to create it.",
      "ADMIN_KEY_REQUIRED",
      403,
    );
  }
  if (loadAccounts().some((account) => account.email === email)) {
    throw new ApiError("An account with this email already exists. Log in instead.", "EMAIL_TAKEN", 409);
  }

  const salt = randomBytes(16);
  const hash = await pbkdf2Sha256(input.password, salt, LOCAL_ITERATIONS);
  // No account yet — only a pending sign-up, completed by the verification code.
  return issueLocalCode({
    id: randomId("P"),
    email,
    name: input.name.trim().replace(/\s+/g, " ").slice(0, 60),
    salt: toBase64(salt),
    hash: toBase64(hash),
    iterations: LOCAL_ITERATIONS,
    codeHash: "",
    codeExpiresAt: 0,
    attempts: 0,
    lastSentAt: 0,
  });
}

function localVerify(pendingId: string, code: string): AuthSnapshot {
  const list = loadPending();
  const pending = list.find((p) => p.id === pendingId);
  if (!pending) throw new ApiError("This sign-up has expired. Please sign up again.", "SIGNUP_EXPIRED", 410);
  if (pending.attempts >= MAX_CODE_TRIES) {
    throw new ApiError("Too many wrong codes. Request a new code.", "CODE_LOCKED", 429);
  }
  if (pending.codeExpiresAt <= Date.now()) {
    throw new ApiError("That code has expired. Request a new one.", "CODE_EXPIRED", 410);
  }

  if (code.length !== CODE_LENGTH || hashCode(pending.id, code) !== pending.codeHash) {
    pending.attempts += 1;
    savePending(list);
    const left = MAX_CODE_TRIES - pending.attempts;
    throw left > 0
      ? new ApiError(`That code is not correct. ${left} ${left === 1 ? "try" : "tries"} left.`, "BAD_CODE", 400)
      : new ApiError("Too many wrong codes. Request a new code.", "CODE_LOCKED", 429);
  }

  const accounts = loadAccounts();
  if (accounts.some((account) => account.email === pending.email)) {
    savePending(list.filter((p) => p.email !== pending.email));
    throw new ApiError("This email is already verified. Log in instead.", "EMAIL_TAKEN", 409);
  }

  const stamp = new Date().toISOString();
  const account: LocalAccount = {
    id: randomId("L"),
    email: pending.email,
    name: pending.name,
    salt: pending.salt,
    hash: pending.hash,
    iterations: pending.iterations,
    createdAt: stamp,
    verifiedAt: stamp,
  };
  write("local", ACCOUNTS_KEY, JSON.stringify([...accounts, account]));
  savePending(list.filter((p) => p.email !== pending.email));
  write("local", SESSION_KEY, account.id);
  // The owner proved the secret key at sign-up, so the desk is open for this session.
  if (isOwnerEmail(account.email)) write("session", UNLOCK_KEY, account.id);
  else remove("session", UNLOCK_KEY);
  return snapshot(account);
}

function localResend(pendingId: string): PendingVerification {
  const pending = loadPending().find((p) => p.id === pendingId);
  if (!pending) throw new ApiError("This sign-up has expired. Please sign up again.", "SIGNUP_EXPIRED", 410);
  const wait = Math.ceil((pending.lastSentAt + RESEND_SECONDS * 1000 - Date.now()) / 1000);
  if (wait > 0) throw new ApiError(`You can request another code in ${wait} seconds.`, "RESEND_TOO_SOON", 429);
  return issueLocalCode(pending);
}

async function localLogIn(emailInput: string, password: string): Promise<AuthSnapshot> {
  const email = normaliseEmail(emailInput);
  const account = loadAccounts().find((item) => item.email === email);

  if (!account) {
    // Not verified yet? Proving the sign-up password resumes the code step.
    for (const pending of loadPending().filter((p) => p.email === email).reverse()) {
      const derived = await pbkdf2Sha256(password, fromBase64(pending.salt), pending.iterations);
      if (safeEqual(derived, fromBase64(pending.hash))) {
        throw new ApiError(
          "Your email is not verified yet. Enter the code to finish creating your account.",
          "EMAIL_NOT_VERIFIED",
          403,
          issueLocalCode(pending),
        );
      }
    }
    await pbkdf2Sha256(password, randomBytes(16), LOCAL_ITERATIONS);
    throw new ApiError("Incorrect email or password.", "BAD_CREDENTIALS", 401);
  }

  const derived = await pbkdf2Sha256(password, fromBase64(account.salt), account.iterations);
  if (!safeEqual(derived, fromBase64(account.hash))) {
    throw new ApiError("Incorrect email or password.", "BAD_CREDENTIALS", 401);
  }
  write("local", SESSION_KEY, account.id);
  // Logging in never opens the admin desk on its own — the key is asked for separately.
  remove("session", UNLOCK_KEY);
  return snapshot(account);
}

function readTries(): { count: number; until: number } {
  try {
    const parsed = JSON.parse(read("session", TRIES_KEY) ?? "{}");
    return { count: Number(parsed.count) || 0, until: Number(parsed.until) || 0 };
  } catch {
    return { count: 0, until: 0 };
  }
}

async function localUnlock(key: string): Promise<AuthSnapshot> {
  const account = currentAccount();
  if (!account) throw new ApiError("Log in first.", "NOT_SIGNED_IN", 401);
  if (!isOwnerEmail(account.email)) {
    throw new ApiError("This account cannot open the admin desk.", "NOT_OWNER", 403);
  }

  const tries = readTries();
  if (tries.until > Date.now()) {
    const seconds = Math.ceil((tries.until - Date.now()) / 1000);
    throw new ApiError(`Too many wrong keys. Try again in ${seconds} seconds.`, "RATE_LIMITED", 429);
  }

  if (!previewKeyOk(key)) {
    const count = tries.count + 1;
    const locked = count >= MAX_KEY_TRIES;
    write("session", TRIES_KEY, JSON.stringify({ count: locked ? 0 : count, until: locked ? Date.now() + KEY_COOLDOWN_MS : 0 }));
    throw new ApiError(
      locked ? "Too many wrong keys. Try again in 60 seconds." : "That secret key is not correct.",
      locked ? "RATE_LIMITED" : "BAD_ADMIN_KEY",
      locked ? 429 : 401,
    );
  }

  remove("session", TRIES_KEY);
  write("session", UNLOCK_KEY, account.id);
  return snapshot(account);
}

/* ------------------------------------------------------------- public API -- */

export async function fetchSession(mode: AuthMode): Promise<AuthSnapshot> {
  if (mode === "server") return server("/auth/me");
  const account = currentAccount();
  return account ? snapshot(account) : EMPTY_AUTH;
}

/** Step 1 of 2: starts a sign-up and sends the verification code. No account exists yet. */
export async function signUp(mode: AuthMode, input: SignUpInput): Promise<PendingVerification> {
  const problem = validate(input);
  if (problem) throw new ApiError(problem, "INVALID", 400);
  if (mode !== "server") return localSignUp(input);
  const { name, email, password, adminKey } = input;
  return serverPending("/auth/signup", { name, email, adminKey, passwordKey: await passwordKey(email, password) });
}

/** Step 2 of 2: the code creates the account and logs in. */
export async function verifyEmail(mode: AuthMode, pendingId: string, code: string): Promise<AuthSnapshot> {
  const digits = code.replace(/\D/g, "");
  if (digits.length !== CODE_LENGTH) throw new ApiError(`Enter the ${CODE_LENGTH}-digit code.`, "INVALID", 400);
  return mode === "server" ? server("/auth/verify-email", { pendingId, code: digits }) : localVerify(pendingId, digits);
}

export async function resendCode(mode: AuthMode, pendingId: string): Promise<PendingVerification> {
  return mode === "server" ? serverPending("/auth/resend-code", { pendingId }) : localResend(pendingId);
}

/** Throws an error that `pendingFromError` understands when the email is still unverified. */
export async function logIn(mode: AuthMode, email: string, password: string): Promise<AuthSnapshot> {
  if (!looksLikeEmail(email)) throw new ApiError("Enter a valid email address.", "INVALID", 400);
  if (!password) throw new ApiError("Enter your password.", "INVALID", 400);
  return mode === "server" ? server("/auth/login", { email, passwordKey: await passwordKey(email, password) }) : localLogIn(email, password);
}

export async function logOut(mode: AuthMode): Promise<void> {
  if (mode === "server") {
    await server("/auth/logout", {});
    return;
  }
  remove("local", SESSION_KEY);
  remove("session", UNLOCK_KEY);
}

export async function unlockAdmin(mode: AuthMode, key: string): Promise<AuthSnapshot> {
  if (!key.trim()) throw new ApiError("Enter your admin secret key.", "INVALID", 400);
  return mode === "server" ? server("/auth/admin/unlock", { key }) : localUnlock(key);
}

export async function lockAdmin(mode: AuthMode): Promise<AuthSnapshot> {
  if (mode === "server") return server("/auth/admin/lock", {});
  remove("session", UNLOCK_KEY);
  const account = currentAccount();
  return account ? snapshot(account) : EMPTY_AUTH;
}
