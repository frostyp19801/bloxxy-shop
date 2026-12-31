import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import dotenv from "dotenv";

const here = path.dirname(fileURLToPath(import.meta.url));
export const ROOT = path.resolve(here, "..");

// Load .env from the project root. Real deployments should inject env vars or
// use the platform Secrets Manager instead of committing a .env file.
dotenv.config({ path: path.join(ROOT, ".env"), quiet: true });

function str(name, fallback = "") {
  const value = process.env[name];
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

const keyId = str("RAZORPAY_KEY_ID");
const keySecret = str("RAZORPAY_KEY_SECRET");

/** test | live | unconfigured — derived from the key prefix, never from the client. */
const detectedMode = keyId.startsWith("rzp_live_")
  ? "live"
  : keyId.startsWith("rzp_test_")
    ? "test"
    : "unconfigured";

// Requirement: start in Test Mode. Live keys are refused unless explicitly allowed.
const allowLive = str("ALLOW_LIVE_MODE") === "true";
const liveBlocked = detectedMode === "live" && !allowLive;

export const config = {
  port: Number(str("PORT", "8787")),
  host: str("HOST", "0.0.0.0"),
  keyId,
  keySecret,
  webhookSecret: str("RAZORPAY_WEBHOOK_SECRET"),
  adminToken: str("ADMIN_TOKEN"),
  // Accounts: session cookie + how long the admin desk stays unlocked.
  cookieName: "bloxxy_session",
  cookieSecure: str("COOKIE_SECURE") === "true",
  sessionDays: 30,
  adminUnlockHours: 8,
  // Outgoing mail. Without SMTP_HOST nothing can be sent (codes are printed to the console).
  smtp: {
    host: str("SMTP_HOST"),
    port: Number(str("SMTP_PORT", "465")),
    // Port 465 is TLS from the first byte; 587/25 upgrade with STARTTLS.
    secure: str("SMTP_SECURE", str("SMTP_PORT", "465") === "465" ? "true" : "false") === "true",
    user: str("SMTP_USER"),
    pass: str("SMTP_PASS"),
  },
  mailFrom: str("MAIL_FROM"),
  // Email verification
  verifyCodeMinutes: 15,
  verifyMaxTries: 5,
  verifyResendSeconds: 60,
  verifyEmailsPerHour: 5,
  pendingSignupHours: 24,
  // Multiplies every rate limit. Only the automated tests change this.
  rateLimitScale: Number(str("RATE_LIMIT_SCALE", "1")) || 1,
  mode: detectedMode,
  liveBlocked,
  currency: "INR",
  // Platform charge added on top of the cart subtotal, in percent.
  platformFeePercent: 10,
  businessName: str("BUSINESS_NAME", "BLOXXY SHOP"),
  businessLogo: str("BUSINESS_LOGO", ""),
  themeColor: str("CHECKOUT_THEME_COLOR", "#7c3aed"),
  dbFile: str("DATABASE_FILE", path.join(ROOT, "server", "data", "bloxxy.sqlite")),
  // Comma separated list of browser origins allowed to call the API in dev.
  allowedOrigins: str("ALLOWED_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean),
  maxOrderPaise: Number(str("MAX_ORDER_PAISE", String(200000 * 100))),
};

export const credentialsReady =
  Boolean(keyId && keySecret) && detectedMode !== "unconfigured" && !liveBlocked;

/** Diagnostics safe to send to a browser. Never contains key_secret. */
export function publicConfig() {
  return {
    service: "bloxxy-payments",
    ok: true,
    mode: config.mode,
    credentialsReady,
    liveBlocked,
    keyId: credentialsReady ? config.keyId : "",
    currency: config.currency,
    platformFeePercent: config.platformFeePercent,
    businessName: config.businessName,
    webhookConfigured: Boolean(config.webhookSecret),
    adminApiEnabled: Boolean(config.adminToken),
    database: "sqlite",
  };
}

export function configProblems() {
  const problems = [];
  if (!keyId) problems.push("RAZORPAY_KEY_ID is not set.");
  if (!keySecret) problems.push("RAZORPAY_KEY_SECRET is not set.");
  if (detectedMode === "unconfigured" && keyId)
    problems.push("RAZORPAY_KEY_ID must start with rzp_test_ or rzp_live_.");
  if (liveBlocked)
    problems.push(
      "Live keys detected but ALLOW_LIVE_MODE is not 'true'. Refusing to take live payments.",
    );
  if (!config.webhookSecret)
    problems.push("RAZORPAY_WEBHOOK_SECRET is not set — webhook reconciliation is disabled.");
  if (!config.smtp.host)
    problems.push("SMTP_HOST is not set — verification emails are NOT sent; codes are printed in this console.");
  return problems;
}

export function ensureDataDir() {
  fs.mkdirSync(path.dirname(config.dbFile), { recursive: true });
}
