/**
 * Runs the real Worker in Cloudflare's local runtime (wrangler dev) with a real
 * D1 database and a real mail server, then uses it the way browsers do.
 *   npm test
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { SMTPServer } from "smtp-server";
import { getPlatformProxy } from "wrangler";

const PORT = 8799;
const BASE = `http://localhost:${PORT}`;
const STATE = path.resolve(".wrangler/test");
const OWNER = "owner@example.com";
const KEY = "Test-Admin-Key-2468";
fs.rmSync(STATE, { recursive: true, force: true });
fs.mkdirSync(STATE, { recursive: true });

let passed = 0;
const ok = (label) => console.log(`  ✓ ${label}`, (passed += 1) && "");

/* A real SMTP server that keeps what it is sent. */
const inbox = [];
const smtp = new SMTPServer({
  hideSTARTTLS: true,
  allowInsecureAuth: true,
  onAuth: (auth, _s, done) => (auth.username === "shop@gmail.test" && auth.password === "abcdefghijklmnop" ? done(null, { user: 1 }) : done(new Error("Bad login"))),
  onData(stream, session, done) {
    let raw = "";
    stream.on("data", (chunk) => (raw += chunk));
    stream.on("end", () => {
      const to = session.envelope.rcptTo[0].address;
      if (to.startsWith("bounce")) return done(new Error("Mailbox unavailable"));
      inbox.push({ to, raw });
      done();
    });
  },
});
await new Promise((r) => smtp.listen(0, "127.0.0.1", r));

const vars = path.join(STATE, "vars");
fs.writeFileSync(
  vars,
  [`OWNER_EMAIL=${OWNER}`, `ADMIN_SECRET_KEY=${KEY}`, "GMAIL_USER=shop@gmail.test", 'GMAIL_APP_PASSWORD="abcd efgh ijkl mnop"', "SMTP_HOST=127.0.0.1", `SMTP_PORT=${smtp.server.address().port}`, "SMTP_SECURE=false"].join("\n"),
);
const node = process.execPath;
const wrangler = path.resolve("node_modules/wrangler/bin/wrangler.js");
const env = { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" };
const run = (args) =>
  new Promise((resolve, reject) => {
    const child = spawn(node, [wrangler, ...args], { env });
    let out = "";
    child.stdout.on("data", (d) => (out += d));
    child.stderr.on("data", (d) => (out += d));
    child.on("close", (code) => (code === 0 ? resolve(out) : reject(new Error(out))));
  });
await run(["d1", "migrations", "apply", "DB", "--local", "--persist-to", STATE]);

const dev = spawn(node, [wrangler, "dev", "--port", String(PORT), "--persist-to", STATE, "--env-file", vars, "--show-interactive-dev-session=false", "--test-scheduled"], { env });
let log = "";
dev.stdout.on("data", (d) => (log += d));
dev.stderr.on("data", (d) => (log += d));
const { env: bindings, dispose } = await getPlatformProxy({ persist: { path: path.join(STATE, "v3") } });
const db = bindings.DB;
const stop = async () => {
  dev.kill("SIGINT");
  await dispose();
  smtp.close();
};
for (let i = 0; ; i++) {
  if (await fetch(`${BASE}/api/health`).then((r) => r.ok, () => false)) break;
  if (i > 60) throw new Error(`The Worker did not start:\n${log}`);
  await new Promise((r) => setTimeout(r, 500));
}

/* Helpers that behave like the website. */
async function api(method, url, body, { cookie, headers = {}, raw } = {}) {
  const res = await fetch(`${BASE}/api${url}`, {
    method,
    headers: { ...(body !== undefined && !raw ? { "content-type": "application/json" } : {}), ...(cookie ? { cookie } : {}), ...headers },
    body: body === undefined ? undefined : raw ? body : JSON.stringify(body),
  });
  const set = res.headers.getSetCookie().find((c) => c.startsWith("bloxxy_session="));
  return { status: res.status, body: await res.json(), cookie: set?.split(";")[0], setCookie: set };
}
const stretch = (email, password) =>
  crypto.pbkdf2Sync(password, crypto.createHash("sha256").update(`bloxxy-shop:${email.toLowerCase()}`).digest(), 600_000, 32, "sha256").toString("base64");
const signup = (name, email, password, adminKey) => api("POST", "/auth/signup", { name, email, adminKey, passwordKey: stretch(email, password) });
const login = (email, password) => api("POST", "/auth/login", { email, passwordKey: stretch(email, password) });
const verify = (pendingId, code) => api("POST", "/auth/verify-email", { pendingId, code });
const emailed = (to) => inbox.filter((m) => m.to === to).at(-1)?.raw.match(/Subject: (\d{6}) is your BLOXXY SHOP verification code/)?.[1];
const wrong = (code) => String((Number(code) + 1) % 1_000_000).padStart(6, "0");
const clearLimits = () => db.prepare("DELETE FROM rate_limits").run();
const sql = (query, ...args) => db.prepare(query).bind(...args).run();

try {
  console.log("\nBLOXXY SHOP on Cloudflare: Worker + D1 + email\n");

  /* setup */
  const health = (await api("GET", "/health")).body;
  assert.deepEqual([health.database, health.email, health.admin], ["ready", "configured", "configured"]);
  assert.ok(!JSON.stringify(health).includes(KEY) && !JSON.stringify(health).includes(OWNER));
  const page = await fetch(`${BASE}/`);
  assert.ok(page.ok && (await page.text()).includes("BLOXXY SHOP"));
  assert.equal(page.headers.get("x-frame-options"), "DENY");
  assert.equal((await fetch(`${BASE}/some/page`)).status, 200);
  assert.equal((await api("GET", "/nope")).status, 404);
  ok("the website, the API and the D1 tables are all served by one Worker");

  const source = fs.readFileSync("src/data/catalog.ts", "utf8");
  const { CATALOG } = await import("data:text/javascript," + encodeURIComponent(fs.readFileSync("worker/catalog.ts", "utf8").replace(/export interface[\s\S]*?\n}\n/, "").replace(": Record<string, Item>", "")));
  const items = [...source.matchAll(/id: "([^"]+)",\n\s+sku: [\s\S]*?category: "(\w+)",\s+priceInr: (\d+),\s+catalogueInr: \d+,(?:\s+permanentInr: (\w+),\s+permanentAvailability: "(\w+)",)?/g)];
  assert.equal(items.length, 36);
  assert.equal(Object.keys(CATALOG).length, 36);
  for (const [, id, category, price, permanent, stock] of items) {
    assert.deepEqual([CATALOG[id].category, CATALOG[id].priceInr], [category, Number(price)], id);
    if (permanent) assert.deepEqual([CATALOG[id].permanentInr, CATALOG[id].permanentAvailability], [permanent === "null" ? null : Number(permanent), stock], id);
  }
  ok("all 36 prices match between the website and the server");

  /* accounts */
  const start = await signup("Alice Roy", "Alice@Example.com", "correct-horse-9");
  assert.deepEqual([start.status, start.body.status, start.body.delivery, start.cookie], [200, "verify", "email", undefined]);
  const code = emailed("alice@example.com");
  assert.match(code, /^\d{6}$/);
  assert.ok(!JSON.stringify(start.body).includes(code));
  const mail = inbox[0].raw;
  const decoded = mail.split("\r\n\r\n").map((part) => Buffer.from(part.split("\r\n--")[0], "base64").toString()).join("\n");
  assert.ok(decoded.includes(code) && decoded.includes("Alice Roy") && mail.includes("multipart/alternative"));
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM users").first()).n, 0);
  ok("signing up sends a real email over SMTP; no account exists yet and the code is never returned");

  assert.equal((await login("alice@example.com", "correct-horse-9")).body.code, "EMAIL_NOT_VERIFIED");
  assert.equal((await login("alice@example.com", "wrong-password")).body.code, "BAD_CREDENTIALS");
  assert.equal((await verify(start.body.pendingId, wrong(code))).body.code, "BAD_CODE");
  const mallory = await signup("Mallory", "alice@example.com", "mallory-pass-1");
  const malloryCode = emailed("alice@example.com");
  if (malloryCode !== code) assert.equal((await verify(start.body.pendingId, malloryCode)).body.code, "BAD_CODE");
  assert.equal((await api("POST", "/auth/resend-code", { pendingId: start.body.pendingId })).body.code, "RESEND_TOO_SOON");
  const done = await verify(start.body.pendingId, code);
  assert.deepEqual([done.status, done.body.user.email, done.body.user.isAdmin], [200, "alice@example.com", false]);
  assert.match(done.setCookie, /HttpOnly; SameSite=Lax/);
  assert.equal((await verify(mallory.body.pendingId, malloryCode)).status, 410);
  assert.equal((await login("alice@example.com", "mallory-pass-1")).status, 401);
  ok("only the right code, for the right sign-up, creates the account and logs in");

  const alice = done.cookie;
  assert.equal((await api("GET", "/auth/me", undefined, { cookie: alice })).body.user.name, "Alice Roy");
  assert.equal((await api("GET", "/auth/me")).body.user, null);
  assert.equal((await login("alice@example.com", "correct-horse-9")).status, 200);
  assert.equal((await login("nobody@example.com", "whatever-12")).body.code, "BAD_CREDENTIALS");
  assert.equal((await signup("Alice", "alice@example.com", "another-pass-1")).body.code, "EMAIL_TAKEN");
  const stored = JSON.stringify((await db.prepare("SELECT * FROM users").all()).results) + JSON.stringify((await db.prepare("SELECT * FROM sessions").all()).results);
  assert.ok(!stored.includes(stretch("alice@example.com", "correct-horse-9")) && !stored.includes(alice.split("=")[1]));
  ok("log in works, and a leaked database holds nothing that can be used to log in");

  await clearLimits();
  const carol = (await signup("Carol", "carol@example.com", "carol-password")).body;
  const carolCode = emailed("carol@example.com");
  await Promise.all(Array.from({ length: 12 }, () => verify(carol.pendingId, wrong(carolCode))));
  assert.equal((await verify(carol.pendingId, carolCode)).body.code, "CODE_LOCKED");
  await sql("UPDATE pending_signups SET last_sent_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", carol.pendingId);
  assert.equal((await api("POST", "/auth/resend-code", { pendingId: carol.pendingId })).status, 200);
  await sql("UPDATE pending_signups SET code_expires_at = '2020-01-01T00:00:00.000Z' WHERE id = ?", carol.pendingId);
  assert.equal((await verify(carol.pendingId, emailed("carol@example.com"))).body.code, "CODE_EXPIRED");
  ok("five wrong tries lock a code even when sent all at once; codes expire; a resent one replaces it");

  await clearLimits();
  const bounced = await signup("Frank", "bounce@example.com", "frank-password");
  assert.deepEqual([bounced.status, bounced.body.code], [502, "EMAIL_SEND_FAILED"]);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM pending_signups WHERE email = 'bounce@example.com'").first()).n, 0);
  for (let i = 0; i < 5; i++) assert.equal((await signup("Dave", "dave@example.com", "dave-password")).status, 200);
  assert.equal((await signup("Dave", "dave@example.com", "dave-password")).body.code, "EMAIL_RATE_LIMITED");
  assert.equal((await signup("Bad", "a@b.com>\r\nRCPT TO:<x@y.com", "some-password")).body.code, "BAD_EMAIL");
  ok("failed emails are reported, inboxes cannot be flooded, and addresses cannot inject mail commands");

  await clearLimits();
  for (let i = 0; i < 10; i++) await login("alice@example.com", "guess");
  assert.equal((await login("alice@example.com", "correct-horse-9")).status, 429);
  await clearLimits();
  ok("password guessing is slowed down, counted in D1 so it holds across Cloudflare's network");

  /* admin */
  assert.equal((await signup("Impostor", OWNER, "impostor-pass")).body.code, "ADMIN_KEY_REQUIRED");
  assert.equal((await signup("Impostor", OWNER, "impostor-pass", "wrong-key-123456")).body.code, "ADMIN_KEY_REQUIRED");
  assert.equal(emailed(OWNER), undefined);
  const owner = (await signup("Owner", OWNER, "owner-password-7", ` ${KEY.toLowerCase()} `)).body;
  const ownerIn = await verify(owner.pendingId, emailed(OWNER));
  assert.deepEqual([ownerIn.body.user.isAdmin, ownerIn.body.adminUnlocked], [true, true]);
  const admin = (await login(OWNER, "owner-password-7")).cookie;
  assert.equal((await api("GET", "/admin/orders", undefined, { cookie: admin })).status, 401);
  assert.equal((await api("POST", "/auth/admin/unlock", { key: KEY }, { cookie: alice })).body.code, "NOT_OWNER");
  assert.equal((await api("POST", "/auth/admin/unlock", { key: "wrong-key-123456" }, { cookie: admin })).body.code, "BAD_ADMIN_KEY");
  assert.equal((await api("POST", "/auth/admin/unlock", { key: KEY }, { cookie: admin })).body.adminUnlocked, true);
  assert.equal((await api("GET", "/admin/orders", undefined, { cookie: admin })).status, 200);
  ok("admin needs the owner's email, password, emailed code and secret key");

  /* orders */
  const customer = { name: "Asha Rao", email: "asha@example.com", robloxUsername: "asha_plays" };
  const order = (list, who = customer, cookie) => api("POST", "/orders", { items: list, customer: who, amount: 1 }, { cookie });
  const placed = await order([{ id: "kitsune", qty: 2, priceInr: 1 }, { id: "kitsune:perm", qty: 1 }, { id: "box-10", qty: 1 }]);
  const mine = placed.body.order;
  assert.deepEqual([mine.subtotalInr, mine.platformFeeInr, mine.amountInr, mine.status], [5169, 516.9, 5685.9, "awaiting_payment"]);
  assert.deepEqual(mine.items.map((l) => l.delivery), ["ticket", "permanent", "username"]);
  assert.equal((await order([{ id: "control:perm", qty: 1 }])).body.code, "OUT_OF_STOCK");
  for (const id of ["galaxy-kit:perm", "nope", "__proto__", "constructor"]) assert.equal((await order([{ id, qty: 1 }])).body.code, "UNKNOWN_PRODUCT");
  assert.equal((await order([{ id: "dough", qty: 1 }], { ...customer, robloxUsername: "" })).body.code, "BAD_ROBLOX");
  ok("orders are priced by the server with the 10% charge; prices sent by a browser are ignored");

  const lookup = (id, token, cookie) => api("POST", "/orders/lookup", { orders: id ? [{ id, token }] : [] }, { cookie }).then((r) => r.body.orders);
  const pay = (o, token, reference) => api("POST", `/orders/${o.id}/payment`, { token, reference });
  assert.deepEqual([(await lookup(mine.id, "guess")).length, (await lookup(mine.id)).length, (await lookup(mine.id, mine.token)).length], [0, 0, 1]);
  assert.equal((await pay(mine, "guess", "412345678901")).status, 404);
  assert.equal((await pay(mine, mine.token, "4123 4567 8901")).body.order.status, "checking");
  assert.equal((await pay(mine, mine.token, "412345678999")).body.code, "ALREADY_SUBMITTED");
  const second = (await order([{ id: "buddha", qty: 1 }], customer, alice)).body.order;
  assert.equal((await pay(second, second.token, "412345678901")).body.code, "REFERENCE_USED");
  assert.deepEqual((await lookup(null, null, alice)).map((o) => o.id), [second.id]);
  ok("order history is private, follows the account, and one payment cannot cover two orders");

  const setStatus = (status, cookie = admin) => api("PATCH", `/admin/orders/${mine.id}`, { status }, { cookie });
  assert.equal((await setStatus("paid", alice)).status, 401);
  assert.equal((await setStatus("delivered")).body.code, "NOT_PAID");
  for (const status of ["rejected", "paid", "processing", "delivered"]) assert.equal((await setStatus(status)).body.order.status, status);
  assert.ok((await lookup(mine.id, mine.token))[0].paidAt);
  ok("only the admin moves an order along, and the customer sees each step");

  /* catalogue */
  const save = (body, cookie = admin) => api("PUT", "/admin/shop", body, { cookie });
  const none = { overrides: {}, removed: [], custom: [] };
  assert.equal((await save({ catalogue: none }, alice)).status, 401);
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
  const upload = (data, cookie = admin) => api("POST", "/admin/images", `data:image/png;base64,${data.toString("base64")}`, { cookie, raw: true, headers: { "content-type": "text/plain" } });
  assert.equal((await upload(png, alice)).status, 401);
  assert.equal((await upload(Buffer.from("<svg onload=alert(1)>"))).body.code, "BAD_IMAGE");
  assert.equal((await upload(Buffer.from("<script>alert(document.cookie)</script><!-- padding -->"))).body.code, "BAD_IMAGE");
  assert.equal((await upload(Buffer.concat([png, Buffer.alloc(900_000)]))).status, 413);
  const { url } = (await upload(png)).body;
  const served = await fetch(BASE + url);
  assert.equal(served.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await served.arrayBuffer()), png);
  assert.equal((await upload(Buffer.concat([png, Buffer.alloc(700_000)]))).status, 200);
  ok("pictures are checked, stored in D1 and served back exactly");

  const custom = { id: "custom-1", name: "New Item", category: "special", priceInr: 99.5, image: url, availability: "in_stock" };
  await save({ catalogue: { overrides: { kitsune: { availability: "out_of_stock", imageDataUrl: url }, venom: { permanentAvailability: "out_of_stock" }, control: { permanentInr: 4000, permanentAvailability: "in_stock" }, dough: { priceInr: 50 } }, removed: ["gas"], custom: [custom] } });
  assert.equal((await order([{ id: "kitsune", qty: 1 }])).body.code, "OUT_OF_STOCK");
  assert.equal((await order([{ id: "venom:perm", qty: 1 }])).body.code, "OUT_OF_STOCK");
  assert.equal((await order([{ id: "gas", qty: 1 }])).body.code, "UNKNOWN_PRODUCT");
  assert.equal((await order([{ id: "kitsune:perm", qty: 1 }, { id: "venom", qty: 1 }, { id: "control:perm", qty: 1 }, { id: "dough", qty: 1 }, { id: "custom-1", qty: 2 }])).body.order.subtotalInr, 3019 + 180 + 4000 + 50 + 199);
  assert.equal((await save({ catalogue: { ...none, overrides: { kitsune: { priceInr: -5 } } } })).status, 400);
  assert.equal((await save({ settings: { discordUrl: "javascript:alert(1)" } })).body.code, "BAD_DISCORD");
  assert.equal((await save({ settings: { qrImage: "https://evil.example/qr.png" } })).body.code, "BAD_QR");
  await save({ settings: { qrImage: url, discordUrl: "https://discord.gg/bloxxy", deskEmail: "desk@example.com" } });
  assert.deepEqual((await api("GET", "/shop")).body.settings, { qrImage: url, discordUrl: "https://discord.gg/bloxxy", deskEmail: "desk@example.com" });
  ok("stock, prices, new and removed products, QR and Discord link are live for everyone");

  /* enquiries */
  await clearLimits();
  const enquiry = { productId: "kitsune", productName: "Kitsune", sku: "BX-03", listedInr: 450, catalogueInr: 450, usdDisplay: 4.8, rate: 0.01, username: "asha_plays", contactMethod: "discord", contact: "asha#1", quantity: 1, window: "Anytime", note: "Hi" };
  const { enquiry: saved } = (await api("POST", "/enquiries", enquiry)).body;
  assert.equal((await api("GET", "/admin/enquiries")).status, 401);
  await api("PATCH", `/admin/enquiries/${saved.id}`, { status: "noted" }, { cookie: admin });
  const list = (await api("GET", "/admin/enquiries", undefined, { cookie: admin })).body.enquiries;
  assert.deepEqual([list.length, list[0].username, list[0].status], [1, "asha_plays", "noted"]);
  await api("DELETE", "/admin/enquiries", undefined, { cookie: admin });
  ok("order enquiries reach the admin, and only the admin");

  /* safety */
  assert.equal((await api("POST", "/auth/logout", {}, { cookie: admin, headers: { origin: "https://evil.example" } })).body.code, "BAD_ORIGIN");
  assert.equal((await api("POST", "/orders", "not json", { raw: true })).body.code, "BAD_JSON");
  await api("POST", "/auth/admin/lock", {}, { cookie: admin });
  assert.equal((await api("GET", "/admin/orders", undefined, { cookie: admin })).status, 401);
  await api("POST", "/auth/logout", {}, { cookie: admin });
  assert.equal((await api("GET", "/auth/me", undefined, { cookie: admin })).body.user, null);
  await sql("UPDATE sessions SET expires_at = '2020-01-01T00:00:00.000Z'");
  assert.equal((await api("GET", "/auth/me", undefined, { cookie: alice })).body.user, null);
  assert.equal((await fetch(`${BASE}/cdn-cgi/handler/scheduled`)).status, 200);
  assert.equal((await db.prepare("SELECT COUNT(*) AS n FROM sessions").first()).n, 0);
  ok("other websites cannot act for a visitor; locking, logging out, expiry and the daily clean-up work");

  assert.ok(!/✘|SERVER_ERROR| failed:/.test(log.replace(/.*Could not send the verification email.*/g, "")), log);
  const bundle = fs.readFileSync("dist/index.html", "utf8");
  for (const secret of [KEY, "GMAIL_APP_PASSWORD", "ADMIN_SECRET_KEY", "frostyp"]) assert.ok(!bundle.includes(secret), secret);
  ok("no server errors in the logs, and no secrets in the website files");

  console.log(`\n  ${passed} groups of checks passed.\n`);
} catch (error) {
  console.error("\nFAILED:", error, "\n--- Worker log ---\n", log.slice(-3000));
  process.exitCode = 1;
} finally {
  await stop();
  fs.rmSync(STATE, { recursive: true, force: true });
  process.exit();
}
