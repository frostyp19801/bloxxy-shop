/**
 * BLOXXY SHOP on Cloudflare Workers. Everything under /api is handled here; the
 * website itself is served from ./dist by Workers static assets, for free.
 */
import * as auth from "./auth";
import { mailDelivery } from "./mail";
import * as orders from "./orders";
import * as shop from "./shop";
import { HttpError, iso, readJson, requireAdmin, type Ctx, type Env } from "./util";

/** Shows at a glance, on /api/health, whether the shop is set up. Reveals no values. */
async function health({ env, db }: Ctx) {
  const tables = await db.prepare("SELECT COUNT(*) AS n FROM sqlite_master WHERE type = 'table' AND name IN ('users', 'shop_orders', 'shop_state', 'rate_limits')").first<{ n: number }>();
  return {
    service: "bloxxy-shop",
    accounts: true,
    database: tables?.n === 4 ? "ready" : "tables missing: run migrations/0001_init.sql",
    email: mailDelivery(env) === "email" ? "configured" : "not configured",
    admin: auth.adminReady(env) ? "configured" : "not configured",
  };
}

async function route(ctx: Ctx): Promise<object | Response> {
  const { req } = ctx;
  const path = new URL(req.url).pathname.replace(/^\/api/, "");
  const id = decodeURIComponent(path.split("/")[path.startsWith("/admin/") ? 3 : 2] ?? "");

  switch (`${req.method} ${path}`) {
    case "GET /health":
      return health(ctx);
    case "GET /shop":
      return shop.getShop(ctx);
    case "GET /auth/me":
      return auth.me(ctx);
    case "POST /auth/signup":
      return auth.signup(ctx, await readJson(req));
    case "POST /auth/verify-email":
      return auth.verifyEmail(ctx, await readJson(req));
    case "POST /auth/resend-code":
      return auth.resendCode(ctx, await readJson(req));
    case "POST /auth/login":
      return auth.login(ctx, await readJson(req));
    case "POST /auth/logout":
      return auth.logout(ctx);
    case "POST /auth/admin/unlock":
      return auth.unlockAdmin(ctx, await readJson(req));
    case "POST /auth/admin/lock":
      return auth.lockAdmin(ctx);
    case "POST /orders":
      return orders.placeOrder(ctx, await readJson(req));
    case "POST /orders/lookup":
      return orders.lookupOrders(ctx, await readJson(req));
    case "POST /enquiries":
      return orders.createEnquiry(ctx, await readJson(req));
  }
  if (req.method === "GET" && /^\/images\/[a-f0-9]{64}$/.test(path)) return shop.serveImage(ctx, id);
  if (req.method === "POST" && /^\/orders\/[^/]+\/payment$/.test(path)) return orders.submitPayment(ctx, id, await readJson(req));

  if (path.startsWith("/admin/")) {
    requireAdmin(ctx);
    switch (`${req.method} ${path}`) {
      case "PUT /admin/shop":
        return shop.putShop(ctx, await readJson(req, 1_000_000));
      case "POST /admin/images":
        return shop.uploadImage(ctx);
      case "GET /admin/orders":
        return orders.adminOrders(ctx);
      case "GET /admin/enquiries":
        return orders.adminEnquiries(ctx);
      case "DELETE /admin/enquiries":
        return orders.adminClearEnquiries(ctx);
    }
    if (req.method === "PATCH" && /^\/admin\/orders\/[^/]+$/.test(path)) return orders.adminSetStatus(ctx, id, await readJson(req));
    if (req.method === "PATCH" && /^\/admin\/enquiries\/[^/]+$/.test(path)) return orders.adminSetEnquiry(ctx, id, await readJson(req));
  }
  throw new HttpError(404, "NOT_FOUND", "Unknown API route.");
}

export default {
  async fetch(req, env): Promise<Response> {
    const headers = new Headers({ "cache-control": "no-store", "x-content-type-options": "nosniff" });
    try {
      // Only this site's own pages may change anything.
      const origin = req.headers.get("origin");
      if (req.method !== "GET" && origin && origin !== new URL(req.url).origin) {
        throw new HttpError(403, "BAD_ORIGIN", "This request came from another website.");
      }
      const ctx: Ctx = {
        req,
        env,
        db: env.DB,
        auth: await auth.loadSession(req, env),
        ip: req.headers.get("cf-connecting-ip") ?? "local",
        headers,
      };
      const result = await route(ctx);
      return result instanceof Response ? result : Response.json({ ok: true, ...result }, { headers });
    } catch (error) {
      if (error instanceof HttpError) {
        return Response.json({ ok: false, ...error.extra, code: error.code, error: error.message }, { status: error.status, headers });
      }
      console.error(`${req.method} ${new URL(req.url).pathname} failed:`, error);
      return Response.json({ ok: false, code: "SERVER_ERROR", error: "Something went wrong on our side. Please try again." }, { status: 500, headers });
    }
  },

  /** Once a day: clear out expired sessions, sign-ups and counters. */
  async scheduled(_event, env): Promise<void> {
    await env.DB.batch([
      env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(iso()),
      env.DB.prepare("DELETE FROM pending_signups WHERE expires_at < ?").bind(iso()),
      env.DB.prepare("DELETE FROM rate_limits WHERE reset_at < ?").bind(Math.floor(Date.now() / 1000)),
    ]);
  },
} satisfies ExportedHandler<Env>;
