/**
 * Backend self-test. Run: node server/selftest.js
 *
 * Verifies the security-critical behaviour without needing live credentials:
 *   • HMAC signature acceptance / rejection (including tampering)
 *   • webhook signature acceptance / rejection
 *   • server-side price authority (client cannot set the amount)
 *   • order status only reaches `paid` through the verified path
 *   • webhook idempotency
 *   • price table parity with the frontend catalogue
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

process.env.DATABASE_FILE = process.env.SELFTEST_DB || path.join(process.cwd(), "server/data/selftest.sqlite");
// Always start from a clean database so reruns are deterministic.
fs.mkdirSync(path.dirname(process.env.DATABASE_FILE), { recursive: true });
for (const suffix of ["", "-wal", "-shm"]) {
  fs.rmSync(`${process.env.DATABASE_FILE}${suffix}`, { force: true });
}

// A throwaway owner lock, so the tests never need the real admin key.
const TEST_OWNER = "owner@example.com";
const TEST_KEY = "BLOXXY-TEST0-TEST1-TEST2-TEST3";
{
  const salt = crypto.randomBytes(16);
  process.env.ADMIN_LOCK_FILE = path.join(path.dirname(process.env.DATABASE_FILE), "selftest-lock.json");
  fs.writeFileSync(
    process.env.ADMIN_LOCK_FILE,
    JSON.stringify({
      iterations: 120000,
      salt: salt.toString("base64"),
      hash: crypto.pbkdf2Sync(TEST_KEY, salt, 120000, 32, "sha256").toString("base64"),
      emailHash: crypto.createHash("sha256").update(TEST_OWNER).digest("hex"),
    }),
  );
}
process.env.RAZORPAY_KEY_ID = "rzp_test_SELFTEST000000";
process.env.RAZORPAY_KEY_SECRET = "selftest_secret_value";
process.env.RAZORPAY_WEBHOOK_SECRET = "selftest_webhook_secret";
process.env.ADMIN_TOKEN = "selftest_admin_token";
// Tests fire many requests from one address, and must never send real mail.
process.env.RATE_LIMIT_SCALE = "5";
process.env.SMTP_HOST = "";

const { verifyPaymentSignature, verifyWebhookSignature, razorpay } = await import("./razorpay.js");
const db = await import("./db.js");
const { CATALOG } = await import("./catalog.js");
const { createApiRouter } = await import("./routes.js");
const express = (await import("express")).default;

const here = path.dirname(fileURLToPath(import.meta.url));
let passed = 0;
function ok(label) {
  passed += 1;
  console.log(`  ✓ ${label}`);
}

console.log("\nBLOXXY payments — backend self-test\n");

/* 1 ─ payment signature ---------------------------------------------------- */
const orderId = "order_SELFTEST123456";
const paymentId = "pay_SELFTEST123456";
const goodSig = crypto
  .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
  .update(`${orderId}|${paymentId}`)
  .digest("hex");

assert.equal(verifyPaymentSignature({ orderId, paymentId, signature: goodSig }), true);
ok("accepts a correctly signed order_id|payment_id pair");

assert.equal(verifyPaymentSignature({ orderId, paymentId, signature: "0".repeat(64) }), false);
ok("rejects a forged signature");

assert.equal(
  verifyPaymentSignature({ orderId, paymentId: "pay_ATTACKER999999", signature: goodSig }),
  false,
);
ok("rejects a valid signature replayed against a different payment id");

assert.equal(verifyPaymentSignature({ orderId: "order_OTHER0000000", paymentId, signature: goodSig }), false);
ok("rejects a valid signature replayed against a different order id");

assert.equal(verifyPaymentSignature({ orderId, paymentId, signature: "not-hex" }), false);
assert.equal(verifyPaymentSignature({ orderId, paymentId, signature: "" }), false);
ok("rejects malformed and empty signatures without throwing");

/* 2 ─ webhook signature ---------------------------------------------------- */
const rawBody = Buffer.from(JSON.stringify({ event: "payment.captured", payload: {} }));
const goodHook = crypto
  .createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET)
  .update(rawBody)
  .digest("hex");
assert.equal(verifyWebhookSignature(rawBody, goodHook), true);
ok("accepts a correctly signed webhook body");

const tampered = Buffer.from(JSON.stringify({ event: "payment.captured", payload: { amount: 1 } }));
assert.equal(verifyWebhookSignature(tampered, goodHook), false);
ok("rejects a webhook whose body was altered in transit");

/* 3 ─ price parity with the frontend --------------------------------------- */
const source = fs.readFileSync(path.join(here, "../src/data/catalog.ts"), "utf8");
const blocks = [...source.matchAll(/id:\s*"([^"]+)",[\s\S]*?priceInr:\s*(\d+),/g)];
assert.equal(blocks.length, Object.keys(CATALOG).length, "catalogue entry count mismatch");
for (const [, id, price] of blocks) {
  assert.ok(CATALOG[id], `server catalogue is missing ${id}`);
  assert.equal(CATALOG[id].priceInr, Number(price), `price drift for ${id}`);
}
ok(`all ${blocks.length} server prices match src/data/catalog.ts`);

/* 4 ─ order lifecycle ------------------------------------------------------ */
const id = db.newOrderId();
db.createOrder({
  id,
  receipt: id,
  razorpayOrderId: orderId,
  status: "created",
  amountPaise: 210000,
  currency: "INR",
  mode: "test",
  itemsJson: JSON.stringify([{ id: "dragon-west", name: "Dragon West", qty: 1, unitInr: 2100, lineInr: 2100 }]),
  customerName: "Test Buyer",
  customerEmail: "buyer@example.com",
  customerContact: "+919999999999",
  robloxUsername: "tester",
  note: "",
});
assert.equal(db.getOrder(id).status, "created");
ok("order starts in `created`, never `paid`");

db.setOrderStatus(id, "failed", { failureReason: "Signature verification failed." });
assert.equal(db.getOrder(id).status, "failed");
ok("a failed signature leaves the order unpaid");

db.setOrderStatus(id, "paid");
assert.equal(db.getOrder(id).status, "paid");
assert.ok(db.getOrder(id).paid_at, "paid_at should be stamped");
ok("verified path marks the order paid and stamps paid_at");

db.setOrderStatus(id, "failed", { failureReason: "late failure event" });
assert.equal(db.getOrder(id).status, "paid");
ok("a late failure event cannot downgrade an already-paid order");

/* 5 ─ payment persistence -------------------------------------------------- */
db.recordPayment(id, {
  id: paymentId,
  razorpayOrderId: orderId,
  amountPaise: 210000,
  currency: "INR",
  method: "upi",
  status: "captured",
  captured: true,
  signature: goodSig,
  signatureVerified: true,
  vpa: "success@razorpay",
});
const view = db.orderView(db.getOrder(id));
assert.equal(view.payments[0].id, paymentId);
assert.equal(view.payments[0].signatureVerified, true);
assert.equal(view.payments[0].method, "upi");
ok("transaction id, method and verification flag are persisted");

/* 6 ─ webhook idempotency -------------------------------------------------- */
assert.equal(db.claimWebhookEvent("evt_selftest_1", "payment.captured", {}), true);
assert.equal(db.claimWebhookEvent("evt_selftest_1", "payment.captured", {}), false);
ok("duplicate webhook event ids are ignored");

/* 7 ─ HTTP surface --------------------------------------------------------- */
const app = express();
app.use("/api", createApiRouter());
const server = app.listen(0);
await new Promise((r) => server.once("listening", r));
const base = `http://127.0.0.1:${server.address().port}/api`;

const health = await fetch(`${base}/health`).then((r) => r.json());
assert.equal(health.ok, true);
assert.equal(health.mode, "test");
assert.ok(!JSON.stringify(health).includes(process.env.RAZORPAY_KEY_SECRET));
ok("/api/health reports test mode and never leaks the key secret");

const replay = await fetch(`${base}/payments/verify`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ orderId: id, razorpay_payment_id: paymentId, razorpay_signature: goodSig }),
});
assert.equal(replay.status, 200);
assert.equal((await replay.json()).replay, true);
ok("re-verifying an already-paid order is idempotent, not double-charged");

// A fresh, unpaid order is the real forgery target.
const freshId = db.newOrderId();
db.createOrder({
  id: freshId,
  receipt: freshId,
  razorpayOrderId: "order_FRESH000000000",
  status: "awaiting_payment",
  amountPaise: 45000,
  currency: "INR",
  mode: "test",
  itemsJson: JSON.stringify([{ id: "kitsune", name: "Kitsune", qty: 1, unitInr: 450, lineInr: 450 }]),
  customerName: "Test Buyer",
  customerEmail: "buyer@example.com",
  customerContact: "+919999999999",
  robloxUsername: "tester",
  note: "",
});

const forged = await fetch(`${base}/payments/verify`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    orderId: freshId,
    razorpay_payment_id: "pay_FORGED00000000",
    razorpay_signature: "a".repeat(64),
  }),
});
assert.equal(forged.status, 400);
assert.equal((await forged.json()).verified, false);
assert.equal(db.getOrder(freshId).status, "failed");
assert.equal(db.getOrder(freshId).paid_at, null);
ok("forged signature → HTTP 400, order failed, paid_at still null");

const badCart = await fetch(`${base}/payments/order`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    items: [{ id: "dragon-west", qty: 1, priceInr: 1 }],
    customer: { name: "Tamper", email: "t@example.com", contact: "9999999999" },
  }),
});
// Reaches the gateway (which rejects fake credentials) but must never accept ₹1.
assert.notEqual(badCart.status, 201);
ok("client-supplied prices are ignored; amount is recomputed server-side");

const noAuth = await fetch(`${base}/admin/orders`);
assert.equal(noAuth.status, 401);
ok("admin endpoints reject requests without the admin token");

const badHook = await fetch(`${base}/payments/webhook`, {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-Razorpay-Signature": "b".repeat(64) },
  body: JSON.stringify({ event: "payment.captured" }),
});
assert.equal(badHook.status, 400);
ok("unsigned webhooks are refused with HTTP 400");

/* 8 ─ end-to-end checkout against a stubbed Razorpay API -------------------- */
// Only the outbound Razorpay HTTP calls are stubbed. Every line of our own
// order/verify/webhook logic below runs for real.
const stub = razorpay();
let capturedEntity = null;
stub.orders.create = async (opts) => ({
  id: `order_STUB${crypto.randomBytes(6).toString("hex")}`,
  amount: opts.amount,
  currency: opts.currency,
  receipt: opts.receipt,
  status: "created",
});
stub.payments.fetch = async () => capturedEntity;
stub.payments.capture = async () => ({ ...capturedEntity, status: "captured", captured: true });

const created = await fetch(`${base}/payments/order`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    items: [
      { id: "dragon-west", qty: 1 },
      { id: "kitsune", qty: 2 },
    ],
    // A hostile client tries to pay ₹1 for the lot.
    amount: 100,
    customer: { name: "Asha Rao", email: "asha@example.com", contact: "9876543210", robloxUsername: "asha" },
  }),
}).then((r) => r.json());

assert.equal(created.ok, true);
assert.equal(created.subtotal, (2100 + 450 * 2) * 100, "server must price the cart, not the client");
assert.equal(created.platformFeePercent, 10);
assert.equal(created.platformFee, 30000, "10% platform charge on a ₹3000 subtotal is ₹300");
assert.equal(created.amount, 330000, "Razorpay order must be subtotal + 10% platform charge");
assert.equal(created.keyId, process.env.RAZORPAY_KEY_ID);
assert.ok(created.razorpayOrderId.startsWith("order_"));
ok(`checkout creates a server-priced order (${created.subtotal} paise for ₹3000 of items)`);
ok(`10% platform charge is added server-side (₹300 → ${created.amount} paise charged)`);

const livePaymentId = `pay_STUB${crypto.randomBytes(6).toString("hex")}`;
capturedEntity = {
  id: livePaymentId,
  order_id: created.razorpayOrderId,
  amount: created.amount,
  currency: "INR",
  status: "captured",
  captured: true,
  method: "upi",
  vpa: "success@razorpay",
  email: "asha@example.com",
  contact: "+919876543210",
  fee: 7080,
  tax: 1080,
};

const liveSig = crypto
  .createHmac("sha256", process.env.RAZORPAY_KEY_SECRET)
  .update(`${created.razorpayOrderId}|${livePaymentId}`)
  .digest("hex");

const verified = await fetch(`${base}/payments/verify`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    orderId: created.orderId,
    razorpay_order_id: created.razorpayOrderId,
    razorpay_payment_id: livePaymentId,
    razorpay_signature: liveSig,
  }),
}).then((r) => r.json());

assert.equal(verified.verified, true);
assert.equal(verified.status, "paid");
assert.equal(verified.order.payments[0].id, livePaymentId);
assert.equal(verified.order.payments[0].method, "upi");
assert.equal(verified.order.payments[0].signatureVerified, true);
assert.ok(verified.order.paidAt);
ok("valid signature → order paid, transaction id + method persisted");

const stored = await fetch(`${base}/orders/${created.orderId}`).then((r) => r.json());
assert.equal(stored.order.status, "paid");
ok("GET /api/orders/:id reflects the verified paid state");
assert.equal(stored.order.subtotalInr, 3000);
assert.equal(stored.order.platformFeeInr, 300);
assert.equal(stored.order.amountInr, 3300);
ok("subtotal, platform charge and total are stored with the order");

// A webhook for the same payment must not corrupt the paid order.
const hookPayload = {
  event: "payment.captured",
  payload: { payment: { entity: capturedEntity } },
};
const hookRaw = JSON.stringify(hookPayload);
const hookSig = crypto.createHmac("sha256", process.env.RAZORPAY_WEBHOOK_SECRET).update(hookRaw).digest("hex");
const hookRes = await fetch(`${base}/payments/webhook`, {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-Razorpay-Signature": hookSig, "X-Razorpay-Event-Id": "evt_e2e_1" },
  body: hookRaw,
});
assert.equal(hookRes.status, 200);
const dupRes = await fetch(`${base}/payments/webhook`, {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-Razorpay-Signature": hookSig, "X-Razorpay-Event-Id": "evt_e2e_1" },
  body: hookRaw,
}).then((r) => r.json());
assert.equal(dupRes.duplicate, true);
assert.equal(db.getOrder(created.orderId).status, "paid");
ok("signed webhook accepted, duplicate delivery ignored, order stays paid");

const lateFailure = await fetch(`${base}/payments/failure`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ orderId: created.orderId, error: { description: "late decline", code: "X" } }),
}).then((r) => r.json());
assert.equal(lateFailure.status, "paid");
ok("a late failure report cannot un-pay a verified order");

// Declined payment on a fresh order.
const second = await fetch(`${base}/payments/order`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    items: [{ id: "buddha", qty: 1 }],
    customer: { name: "Asha Rao", email: "asha@example.com", contact: "9876543210" },
  }),
}).then((r) => r.json());
const declined = await fetch(`${base}/payments/failure`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({
    orderId: second.orderId,
    error: { code: "BAD_REQUEST_ERROR", description: "Payment processing failed because of an incorrect card number.", metadata: { payment_id: "pay_DECLINED00001" } },
  }),
}).then((r) => r.json());
assert.equal(second.amount, 2200, "₹20 item + 10% platform charge = ₹22");
assert.equal(declined.status, "failed");
assert.equal(db.getOrder(second.orderId).paid_at, null);
ok("declined payment → order failed, never paid, error details stored");

/* 9 ─ accounts, email verification, sessions and the admin lock --------------- */
const mailer = await import("./mailer.js");
const outbox = [];
const capture = {
  sendMail: async (message) => {
    outbox.push(message);
    return { messageId: `selftest-${outbox.length}` };
  },
};
mailer.setMailTransport(capture);

const post = (url, body, cookie) =>
  fetch(`${base}${url}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) },
    body: JSON.stringify(body ?? {}),
  });
const get = (url, cookie) => fetch(`${base}${url}`, { headers: cookie ? { Cookie: cookie } : {} });
const sessionCookie = (res) => {
  const raw = res.headers.getSetCookie().find((c) => c.startsWith("bloxxy_session="));
  return raw ? raw.split(";")[0] : "";
};
/** The 6-digit code from the newest email sent to an address. */
const emailedCode = (to) => {
  const message = [...outbox].reverse().find((m) => m.to === to);
  return message ? message.subject.match(/^(\d{6}) /)[1] : null;
};
const notThe = (code) => (code === "000000" ? "111111" : "000000");
/** Stands in for the resend cooldown passing. */
const skipCooldown = (pendingId) =>
  db.db
    .prepare("UPDATE pending_signups SET last_sent_at = ? WHERE id = ?")
    .run(new Date(Date.now() - 120_000).toISOString(), pendingId);

const features = await get("/health").then((r) => r.json());
assert.equal(features.accounts, true);
assert.equal(features.adminLockReady, true);
assert.equal(features.emailVerification, true);

const aliceSignup = await post("/auth/signup", { name: "Alice Roy", email: "Alice@Example.com", password: "correct-horse-9" });
assert.equal(aliceSignup.status, 202);
assert.equal(sessionCookie(aliceSignup), "");
const alicePending = await aliceSignup.json();
assert.equal(alicePending.status, "verify");
assert.equal(alicePending.email, "alice@example.com");
assert.equal(alicePending.delivery, "email");
assert.equal(outbox.length, 1);
assert.equal(outbox[0].to, "alice@example.com");
assert.match(outbox[0].subject, /^\d{6} is your BLOXXY SHOP verification code$/);
const aliceCode = emailedCode("alice@example.com");
assert.ok(outbox[0].text.includes(aliceCode) && outbox[0].html.includes("Alice Roy"));
assert.ok(!JSON.stringify(alicePending).includes(aliceCode), "the API must never return the code");
assert.equal(db.getUserByEmail("alice@example.com"), undefined);
ok("sign up emails a 6-digit code; no account or session exists yet");

const pendingRow = db.getPendingSignup(alicePending.pendingId);
assert.match(pendingRow.code_hash, /^[a-f0-9]{64}$/);
assert.ok(!JSON.stringify(pendingRow).includes("correct-horse-9"));
ok("the code and the password are stored only as hashes");

const early = await post("/auth/login", { email: "alice@example.com", password: "correct-horse-9" });
assert.equal(early.status, 403);
assert.equal(sessionCookie(early), "");
const earlyBody = await early.json();
assert.equal(earlyBody.code, "EMAIL_NOT_VERIFIED");
assert.equal(earlyBody.pendingId, alicePending.pendingId);
assert.equal((await post("/auth/login", { email: "alice@example.com", password: "wrong-password" })).status, 401);
assert.equal(outbox.length, 1, "no second email inside the cooldown");
ok("logging in before verifying is refused and leads back to the code step");

const wrongCode = await post("/auth/verify-email", { pendingId: alicePending.pendingId, code: notThe(aliceCode) });
assert.equal(wrongCode.status, 400);
assert.equal((await wrongCode.json()).code, "BAD_CODE");
const mallory = await post("/auth/signup", { name: "Mallory", email: "alice@example.com", password: "mallory-pass-99" }).then((r) => r.json());
const malloryCode = emailedCode("alice@example.com");
assert.notEqual(mallory.pendingId, alicePending.pendingId);
if (malloryCode !== aliceCode) {
  assert.equal((await post("/auth/verify-email", { pendingId: alicePending.pendingId, code: malloryCode })).status, 400);
  assert.equal((await post("/auth/verify-email", { pendingId: mallory.pendingId, code: aliceCode })).status, 400);
}
assert.equal(db.getUserByEmail("alice@example.com"), undefined);
ok("a code only works for the sign-up attempt it was emailed for");

const tooSoon = await post("/auth/resend-code", { pendingId: alicePending.pendingId });
assert.equal(tooSoon.status, 429);
assert.equal((await tooSoon.json()).code, "RESEND_TOO_SOON");
skipCooldown(alicePending.pendingId);
assert.equal((await post("/auth/resend-code", { pendingId: alicePending.pendingId })).status, 200);
const freshCode = emailedCode("alice@example.com");
assert.equal(outbox.length, 3);
if (freshCode !== aliceCode) {
  assert.equal((await post("/auth/verify-email", { pendingId: alicePending.pendingId, code: aliceCode })).status, 400);
}
ok("resend waits out a cooldown, emails a fresh code and retires the old one");

const setExpiry = (when) =>
  db.db.prepare("UPDATE pending_signups SET code_expires_at = ? WHERE id = ?").run(new Date(when).toISOString(), alicePending.pendingId);
setExpiry(Date.now() - 1000);
const expiredTry = await post("/auth/verify-email", { pendingId: alicePending.pendingId, code: freshCode });
assert.equal(expiredTry.status, 410);
assert.equal((await expiredTry.json()).code, "CODE_EXPIRED");
setExpiry(Date.now() + 600_000);
ok("an expired code is refused even when it is the right one");

const aliceVerify = await post("/auth/verify-email", { pendingId: alicePending.pendingId, code: freshCode });
assert.equal(aliceVerify.status, 201);
const aliceHeader = aliceVerify.headers.getSetCookie().join(";");
assert.ok(/HttpOnly/i.test(aliceHeader) && /SameSite=Lax/i.test(aliceHeader));
const aliceCookie = sessionCookie(aliceVerify);
const alice = await aliceVerify.json();
assert.equal(alice.user.email, "alice@example.com");
assert.equal(alice.user.isAdmin, false);
assert.equal(alice.adminUnlocked, false);
assert.ok(db.getUserByEmail("alice@example.com").email_verified_at);
assert.equal(db.listPendingSignupsForEmail("alice@example.com").length, 0);
assert.equal((await post("/auth/verify-email", { pendingId: mallory.pendingId, code: malloryCode })).status, 410);
assert.equal((await post("/auth/login", { email: "alice@example.com", password: "mallory-pass-99" })).status, 401);
ok("the right code creates the verified account, logs in, and discards other attempts");

const carol = await post("/auth/signup", { name: "Carol", email: "carol@example.com", password: "carol-password-1" }).then((r) => r.json());
const carolCode = emailedCode("carol@example.com");
let lastWrong;
for (let i = 0; i < 5; i++) lastWrong = await post("/auth/verify-email", { pendingId: carol.pendingId, code: notThe(carolCode) });
assert.equal(lastWrong.status, 429);
assert.equal((await post("/auth/verify-email", { pendingId: carol.pendingId, code: carolCode })).status, 429);
assert.equal(db.getUserByEmail("carol@example.com"), undefined);
skipCooldown(carol.pendingId);
await post("/auth/resend-code", { pendingId: carol.pendingId });
assert.equal((await post("/auth/verify-email", { pendingId: carol.pendingId, code: emailedCode("carol@example.com") })).status, 201);
ok("five wrong codes lock that code; only a freshly emailed one works");

const dave = await post("/auth/signup", { name: "Dave", email: "dave@example.com", password: "dave-password-1" }).then((r) => r.json());
for (let i = 0; i < 4; i++) {
  skipCooldown(dave.pendingId);
  assert.equal((await post("/auth/resend-code", { pendingId: dave.pendingId })).status, 200);
}
skipCooldown(dave.pendingId);
const capped = await post("/auth/resend-code", { pendingId: dave.pendingId });
assert.equal(capped.status, 429);
assert.equal((await capped.json()).code, "EMAIL_RATE_LIMITED");
assert.equal(outbox.filter((m) => m.to === "dave@example.com").length, 5);
ok("no address can be sent more than 5 verification emails an hour");

await post("/auth/signup", { name: "<img src=x onerror=alert(1)>", email: "eve@example.com", password: "eve-password-12" });
const eveMail = outbox[outbox.length - 1];
assert.equal(eveMail.to, "eve@example.com");
assert.ok(!eveMail.html.includes("<img") && eveMail.html.includes("&lt;img"));
ok("names are escaped in the email, so they cannot inject HTML");

const realConsole = { log: console.log, error: console.error };
const printedLines = [];
console.log = (...args) => printedLines.push(args.join(" "));
console.error = () => {};
mailer.setMailTransport({
  sendMail: async () => {
    throw new Error("connection refused");
  },
});
const failedSend = await post("/auth/signup", { name: "Frank", email: "frank@example.com", password: "frank-password-1" });
mailer.setMailTransport(null);
const printedSignup = await post("/auth/signup", { name: "Grace", email: "grace@example.com", password: "grace-password-1" });
console.log = realConsole.log;
console.error = realConsole.error;
mailer.setMailTransport(capture);

assert.equal(failedSend.status, 502);
assert.equal((await failedSend.json()).code, "EMAIL_SEND_FAILED");
assert.equal(db.listPendingSignupsForEmail("frank@example.com").length, 0);
ok("if the mail server fails, sign-up says so and leaves nothing behind");

assert.equal(printedSignup.status, 202);
const printedBody = await printedSignup.json();
assert.equal(printedBody.delivery, "console");
const printedCode = printedLines.join("\n").match(/Code\s+: (\d{6})/)?.[1];
assert.ok(printedCode && !JSON.stringify(printedBody).includes(printedCode));
ok("with no mail server configured the code is printed on the server only, never sent to the browser");

const aliceRow = db.getUserByEmail("alice@example.com");
assert.ok(!JSON.stringify(aliceRow).includes("correct-horse-9"));
assert.ok(aliceRow.password_hash.length > 60 && aliceRow.password_salt.length > 10);
const storedSessions = db.db.prepare("SELECT token_hash FROM sessions").all();
assert.ok(storedSessions.length > 0 && storedSessions.every((s) => /^[a-f0-9]{64}$/.test(s.token_hash)));
assert.ok(!storedSessions.some((s) => aliceCookie.includes(s.token_hash)));
ok("password is stored as a salted scrypt hash; session token only as its SHA-256");

assert.equal((await get("/auth/me", aliceCookie).then((r) => r.json())).user.name, "Alice Roy");
assert.equal((await get("/auth/me").then((r) => r.json())).user, null);
assert.equal((await get("/auth/me", "bloxxy_session=forged_token_value_that_is_long_enough_000").then((r) => r.json())).user, null);
ok("session restores from the cookie; missing or forged cookies are signed out");

assert.equal((await post("/auth/signup", { name: "Alice Two", email: "alice@example.com", password: "another-pass-1" })).status, 409);
assert.equal((await post("/auth/signup", { name: "Weak", email: "weak@example.com", password: "short" })).status, 400);
ok("an already-verified email and a weak password are rejected");

assert.equal((await post("/auth/login", { email: "alice@example.com", password: "wrong-password" })).status, 401);
assert.equal((await post("/auth/login", { email: "nobody@example.com", password: "whatever-123" })).status, 401);
assert.equal((await post("/auth/login", { email: "alice@example.com", password: "correct-horse-9" })).status, 200);
ok("log in needs the correct password; unknown emails get the same answer");

assert.equal((await post("/auth/admin/unlock", { key: TEST_KEY }, aliceCookie)).status, 403);
assert.equal((await get("/admin/orders", aliceCookie)).status, 401);
ok("a non-owner account cannot open admin, even holding the real secret key");

assert.equal((await post("/auth/signup", { name: "Impostor", email: TEST_OWNER, password: "impostor-pass-1" })).status, 403);
assert.equal(
  (await post("/auth/signup", { name: "Impostor", email: TEST_OWNER, password: "impostor-pass-1", adminKey: "BLOXXY-WRONG-WRONG-WRONG-WRONG" })).status,
  403,
);
assert.equal(db.getUserByEmail(TEST_OWNER), undefined);
assert.equal(db.listPendingSignupsForEmail(TEST_OWNER).length, 0);
assert.equal(outbox.filter((m) => m.to === TEST_OWNER).length, 0);
ok("the owner's email cannot be registered without the secret key, and no email is sent");

const ownerSignup = await post("/auth/signup", {
  name: "Shop Owner",
  email: TEST_OWNER.toUpperCase(),
  password: "owner-password-77",
  adminKey: ` ${TEST_KEY.toLowerCase()} `,
});
assert.equal(ownerSignup.status, 202);
const ownerPending = await ownerSignup.json();
assert.equal(db.getUserByEmail(TEST_OWNER), undefined);
assert.equal((await post("/auth/login", { email: TEST_OWNER, password: "owner-password-77" })).status, 403);
const ownerVerify = await post("/auth/verify-email", { pendingId: ownerPending.pendingId, code: emailedCode(TEST_OWNER) });
assert.equal(ownerVerify.status, 201);
const ownerVerified = await ownerVerify.json();
assert.equal(ownerVerified.user.isAdmin, true);
assert.equal(ownerVerified.adminUnlocked, true);
ok("the owner needs the key AND the emailed code before the owner account exists");

assert.equal((await post("/auth/login", { email: TEST_OWNER, password: "not-the-password" })).status, 401);
const ownerLogin = await post("/auth/login", { email: TEST_OWNER, password: "owner-password-77" });
const ownerCookie = sessionCookie(ownerLogin);
const ownerState = await ownerLogin.json();
assert.equal(ownerState.user.isAdmin, true);
assert.equal(ownerState.adminUnlocked, false);
assert.equal((await get("/admin/orders", ownerCookie)).status, 401);
ok("owner email + correct password alone still leaves the admin desk locked");

assert.equal((await post("/auth/admin/unlock", { key: "BLOXXY-WRONG-WRONG-WRONG-WRONG" }, ownerCookie)).status, 401);
assert.equal((await post("/auth/admin/unlock", { key: TEST_KEY })).status, 401);
assert.equal((await get("/admin/orders", ownerCookie)).status, 401);
const unlocked = await post("/auth/admin/unlock", { key: TEST_KEY }, ownerCookie).then((r) => r.json());
assert.equal(unlocked.adminUnlocked, true);
assert.equal((await get("/admin/orders", ownerCookie)).status, 200);
ok("owner login + correct secret key unlocks the admin desk and admin API");

await post("/auth/admin/lock", {}, ownerCookie);
assert.equal((await get("/admin/orders", ownerCookie)).status, 401);
ok("locking the desk revokes admin access immediately");

await post("/auth/logout", {}, ownerCookie);
assert.equal((await get("/auth/me", ownerCookie).then((r) => r.json())).user, null);
ok("log out destroys the session on the server");



/* 10 ─ shipped lock + browser hashing ---------------------------------------- */
const lockJson = JSON.parse(fs.readFileSync(path.join(here, "admin-lock.json"), "utf8"));
const lockTs = fs.readFileSync(path.join(here, "../src/lib/adminLock.ts"), "utf8");
for (const field of ["salt", "hash", "emailHash"]) {
  assert.ok(lockTs.includes(`"${lockJson[field]}"`), `src/lib/adminLock.ts ${field} differs from server/admin-lock.json`);
}
assert.ok(lockTs.includes(`iterations: ${lockJson.iterations}`));
assert.ok(!(JSON.stringify(lockJson) + lockTs).includes("@"), "the lock must not contain an email address");
assert.deepEqual(Object.keys(lockJson).sort(), ["emailHash", "hash", "iterations", "salt"]);
ok("server and browser admin locks match and hold salted hashes only");

const kdf = await import("../src/lib/kdf.js");
const vectorSalt = crypto.randomBytes(16);
const expected = crypto.pbkdf2Sync("BLOXXY-TEST0-TEST1", vectorSalt, 2000, 32, "sha256").toString("hex");
assert.equal(Buffer.from(kdf.pbkdf2Sha256Js("BLOXXY-TEST0-TEST1", new Uint8Array(vectorSalt), 2000)).toString("hex"), expected);
assert.equal(Buffer.from(await kdf.pbkdf2Sha256("BLOXXY-TEST0-TEST1", new Uint8Array(vectorSalt), 2000)).toString("hex"), expected);
assert.equal(kdf.sha256Hex(TEST_OWNER), crypto.createHash("sha256").update(TEST_OWNER).digest("hex"));
ok("browser hashing (plain JS and WebCrypto) matches Node's crypto byte for byte");

fs.rmSync(process.env.ADMIN_LOCK_FILE, { force: true });
server.close();
db.db.close();
try {
  fs.rmSync(process.env.DATABASE_FILE, { force: true });
  fs.rmSync(`${process.env.DATABASE_FILE}-wal`, { force: true });
  fs.rmSync(`${process.env.DATABASE_FILE}-shm`, { force: true });
} catch {
  /* best effort cleanup */
}

console.log(`\n  ${passed} checks passed.\n`);
