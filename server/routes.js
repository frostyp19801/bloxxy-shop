import express from "express";
import crypto from "node:crypto";
import { config, credentialsReady, publicConfig } from "./config.js";
import { MAX_QTY_PER_LINE } from "./catalog.js";
import {
  addProduct,
  attachRazorpayOrder,
  claimWebhookEvent,
  createOrder,
  getOrder,
  getOrderByRazorpayId,
  getProduct,
  listEventsForOrder,
  listOrders,
  listProducts,
  logEvent,
  newOrderId,
  orderView,
  recordPayment,
  setOrderStatus,
  setProductActive,
  setProductPrice,
} from "./db.js";
import { paymentColumns, razorpay, verifyPaymentSignature, verifyWebhookSignature } from "./razorpay.js";
import { adminLockReady } from "./adminLock.js";
import { createAuthRouter, loadSession } from "./auth.js";
import { mailDelivery } from "./mailer.js";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

function httpError(status, code, message) {
  const err = new Error(message);
  err.statusCode = status;
  err.code = code;
  return err;
}

/** Very small fixed-window limiter; swap for Redis-backed limiting at scale. */
function rateLimit({ windowMs, max: baseMax }) {
  const max = Math.ceil(baseMax * config.rateLimitScale);
  const hits = new Map();
  return (req, res, next) => {
    const key = req.ip || "anon";
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || now > entry.resetAt) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    entry.count += 1;
    if (entry.count > max) {
      res.set("Retry-After", String(Math.ceil((entry.resetAt - now) / 1000)));
      return res.status(429).json({ ok: false, code: "RATE_LIMITED", error: "Too many requests. Slow down." });
    }
    next();
  };
}

function requireAdmin(req, res, next) {
  // The signed-in owner with the admin desk unlocked may use the admin API.
  if (req.auth?.adminUnlocked) return next();
  if (!config.adminToken) {
    return res.status(503).json({ ok: false, code: "ADMIN_DISABLED", error: "Set ADMIN_TOKEN to enable the admin API." });
  }
  const supplied = req.get("x-admin-token") || "";
  const a = Buffer.from(supplied);
  const b = Buffer.from(config.adminToken);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(401).json({ ok: false, code: "UNAUTHORIZED", error: "Invalid admin token." });
  }
  next();
}

/** Recompute the cart total from server prices. The client never sets an amount. */
function priceCart(rawItems) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    throw httpError(400, "EMPTY_CART", "Your cart is empty.");
  }
  if (rawItems.length > 40) throw httpError(400, "CART_TOO_LARGE", "Too many line items.");

  const lines = [];
  let subtotalPaise = 0;
  for (const raw of rawItems) {
    const id = String(raw?.id ?? "");
    const qty = Number(raw?.qty);
    if (!id || !Number.isInteger(qty) || qty < 1 || qty > MAX_QTY_PER_LINE) {
      throw httpError(400, "BAD_LINE_ITEM", `Invalid quantity for "${id || "unknown"}".`);
    }
    const product = getProduct(id);
    if (!product || !product.active) {
      throw httpError(400, "UNKNOWN_PRODUCT", `"${id}" is not an available product.`);
    }
    const linePaise = product.priceInr * 100 * qty;
    subtotalPaise += linePaise;
    lines.push({
      id: product.id,
      name: product.name,
      qty,
      unitInr: product.priceInr,
      lineInr: (linePaise / 100),
    });
  }
  if (subtotalPaise < 100) throw httpError(400, "AMOUNT_TOO_SMALL", "Order total must be at least ₹1.");

  // Platform charge: a percentage of the subtotal, computed in paise on the
  // server so the browser can never lower or skip it.
  const feePaise = Math.round((subtotalPaise * config.platformFeePercent) / 100);
  const totalPaise = subtotalPaise + feePaise;

  if (totalPaise > config.maxOrderPaise) {
    throw httpError(400, "AMOUNT_TOO_LARGE", "Order total exceeds the configured limit.");
  }
  return { lines, subtotalPaise, feePaise, totalPaise };
}

function normaliseCustomer(body) {
  const name = String(body?.customer?.name ?? "").trim().slice(0, 80);
  const email = String(body?.customer?.email ?? "").trim().slice(0, 120);
  const contactRaw = String(body?.customer?.contact ?? "").replace(/[^\d+]/g, "");
  const roblox = String(body?.customer?.robloxUsername ?? "").trim().slice(0, 40);
  const note = String(body?.note ?? "").trim().slice(0, 400);

  if (name.length < 2) throw httpError(400, "BAD_NAME", "Enter the name on the payment method.");
  if (!EMAIL.test(email)) throw httpError(400, "BAD_EMAIL", "Enter a valid email for the receipt.");
  const contact = contactRaw.replace(/^\+?91/, "").replace(/\D/g, "");
  if (!/^[6-9]\d{9}$/.test(contact)) {
    throw httpError(400, "BAD_CONTACT", "Enter a valid 10-digit Indian mobile number.");
  }
  return { name, email, contact: `+91${contact}`, roblox, note };
}

export function createApiRouter() {
  const router = express.Router();

  /* ---------------------------------------------------------------- webhook
   * Mounted BEFORE express.json so the HMAC is computed over the exact raw
   * bytes Razorpay signed.
   */
  router.post(
    "/payments/webhook",
    express.raw({ type: "*/*", limit: "1mb" }),
    (req, res) => {
      const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from("");
      const signature = req.get("x-razorpay-signature") || "";

      if (!config.webhookSecret) {
        return res.status(503).json({ ok: false, error: "Webhook secret is not configured." });
      }
      if (!verifyWebhookSignature(raw, signature)) {
        return res.status(400).json({ ok: false, error: "Invalid webhook signature." });
      }

      let payload;
      try {
        payload = JSON.parse(raw.toString("utf8"));
      } catch {
        return res.status(400).json({ ok: false, error: "Malformed webhook payload." });
      }

      const eventId = req.get("x-razorpay-event-id") || crypto.createHash("sha256").update(raw).digest("hex");
      if (!claimWebhookEvent(eventId, payload.event ?? "unknown", payload)) {
        return res.status(200).json({ ok: true, duplicate: true });
      }

      try {
        const entity = payload?.payload?.payment?.entity;
        if (entity?.order_id) {
          const order = getOrderByRazorpayId(entity.order_id);
          if (order) {
            recordPayment(order.id, paymentColumns(entity, { signatureVerified: true }));
            logEvent(order.id, entity.id, `webhook:${payload.event}`, { status: entity.status });

            if (payload.event === "payment.captured" || (payload.event === "payment.authorized" && entity.captured)) {
              if (entity.amount === order.amount_paise && entity.currency === order.currency) {
                setOrderStatus(order.id, "paid");
              } else {
                setOrderStatus(order.id, "review", { failureReason: "Webhook amount did not match the order." });
              }
            } else if (payload.event === "payment.failed") {
              setOrderStatus(order.id, "failed", {
                failureReason: entity.error_description || "Payment failed.",
              });
            } else if (payload.event === "refund.processed" || payload.event === "refund.created") {
              setOrderStatus(order.id, "refunded");
            }
          }
        }
      } catch (error) {
        // Always 2xx a signature-valid event we failed to process so Razorpay
        // retries; the event id guard makes the retry safe.
        console.error("[webhook] processing error", error);
        return res.status(500).json({ ok: false, error: "Processing error." });
      }

      res.status(200).json({ ok: true });
    },
  );

  router.use(express.json({ limit: "256kb" }));

  // Accounts: every route below can see `req.auth`.
  router.use(loadSession);
  router.use("/auth", createAuthRouter({ rateLimit }));

  /* ------------------------------------------------------------- meta routes */

  router.get(["/health", "/config"], (_req, res) => {
    res.set("Cache-Control", "no-store").json({
      ...publicConfig(),
      accounts: true,
      adminLockReady,
      emailVerification: true,
      mailDelivery: mailDelivery(),
    });
  });

  router.get("/catalog", (_req, res) => {
    res.set("Cache-Control", "no-store").json({ ok: true, currency: "INR", products: listProducts() });
  });

  /* ----------------------------------------------------------- create order */

  router.post("/payments/order", rateLimit({ windowMs: 60_000, max: 20 }), async (req, res, next) => {
    try {
      const { lines, subtotalPaise, feePaise, totalPaise } = priceCart(req.body?.items);
      const customer = normaliseCustomer(req.body);

      const id = newOrderId();
      const receipt = id;

      const order = createOrder({
        id,
        receipt,
        razorpayOrderId: null,
        status: "created",
        amountPaise: totalPaise,
        subtotalPaise,
        platformFeePaise: feePaise,
        currency: config.currency,
        mode: config.mode,
        itemsJson: JSON.stringify(lines),
        customerName: customer.name,
        customerEmail: customer.email,
        customerContact: customer.contact,
        robloxUsername: customer.roblox,
        note: customer.note,
      });
      logEvent(id, null, "order.created", { amountPaise: totalPaise });

      let rzpOrder;
      try {
        rzpOrder = await razorpay().orders.create({
          amount: totalPaise,
          currency: config.currency,
          receipt,
          notes: {
            bloxxy_order_id: id,
            subtotal_paise: String(subtotalPaise),
            platform_fee_paise: String(feePaise),
            roblox_username: customer.roblox || "n/a",
            items: lines.map((l) => `${l.name} x${l.qty}`).join(", ").slice(0, 250),
          },
        });
      } catch (error) {
        setOrderStatus(id, "failed", { failureReason: "Gateway rejected order creation." });
        logEvent(id, null, "order.gateway_error", { message: error?.error?.description || error.message });
        const description = error?.error?.description || "Could not create a Razorpay order.";
        const status = error?.statusCode === 503 ? 503 : 502;
        return res.status(status).json({
          ok: false,
          code: error?.code || "GATEWAY_ERROR",
          error: description,
          orderId: id,
        });
      }

      attachRazorpayOrder(id, rzpOrder.id);
      setOrderStatus(id, "awaiting_payment");
      logEvent(id, null, "order.razorpay_created", { razorpayOrderId: rzpOrder.id });

      res.status(201).json({
        ok: true,
        orderId: id,
        razorpayOrderId: rzpOrder.id,
        amount: rzpOrder.amount,
        subtotal: subtotalPaise,
        platformFee: feePaise,
        platformFeePercent: config.platformFeePercent,
        currency: rzpOrder.currency,
        keyId: config.keyId, // publishable key only
        mode: config.mode,
        businessName: config.businessName,
        businessLogo: config.businessLogo,
        themeColor: config.themeColor,
        items: lines,
        customer: { name: customer.name, email: customer.email, contact: customer.contact },
      });
    } catch (error) {
      next(error);
    }
  });

  /* ---------------------------------------------------------- verify payment */

  router.post("/payments/verify", rateLimit({ windowMs: 60_000, max: 30 }), async (req, res, next) => {
    try {
      const orderId = String(req.body?.orderId ?? "");
      const paymentId = String(req.body?.razorpay_payment_id ?? "");
      const signature = String(req.body?.razorpay_signature ?? "");

      if (!orderId || !/^pay_[A-Za-z0-9]+$/.test(paymentId)) {
        throw httpError(400, "BAD_REQUEST", "Missing or malformed payment identifiers.");
      }

      const order = getOrder(orderId);
      if (!order) throw httpError(404, "ORDER_NOT_FOUND", "Unknown order.");
      if (!order.razorpay_order_id) throw httpError(409, "ORDER_NOT_READY", "Order has no gateway id yet.");

      // Idempotent replay: an already-verified order returns its stored state.
      if (order.status === "paid") {
        return res.json({ ok: true, verified: true, status: "paid", order: orderView(order), replay: true });
      }

      // Use OUR stored order id, not anything the browser supplied.
      const valid = verifyPaymentSignature({
        orderId: order.razorpay_order_id,
        paymentId,
        signature,
      });

      if (!valid) {
        recordPayment(order.id, {
          id: paymentId,
          razorpayOrderId: order.razorpay_order_id,
          status: "signature_invalid",
          signature,
          signatureVerified: false,
          errorCode: "SIGNATURE_MISMATCH",
          errorDescription: "Signature did not match the server-side HMAC.",
        });
        setOrderStatus(order.id, "failed", { failureReason: "Signature verification failed." });
        logEvent(order.id, paymentId, "payment.signature_invalid", null);
        return res.status(400).json({
          ok: false,
          verified: false,
          code: "SIGNATURE_MISMATCH",
          error: "Payment signature could not be verified. You have not been charged for this order.",
        });
      }

      // Defence in depth: confirm with Razorpay that the payment exists, belongs
      // to this order, and matches the amount we priced.
      let entity;
      try {
        entity = await razorpay().payments.fetch(paymentId);
      } catch (error) {
        logEvent(order.id, paymentId, "payment.fetch_failed", { message: error.message });
        return res.status(502).json({
          ok: false,
          verified: true,
          code: "CONFIRMATION_PENDING",
          error: "Signature is valid but the gateway could not be reached. We will confirm via webhook.",
          status: order.status,
        });
      }

      if (entity.order_id !== order.razorpay_order_id) {
        setOrderStatus(order.id, "failed", { failureReason: "Payment belongs to a different order." });
        return res.status(400).json({ ok: false, verified: false, code: "ORDER_MISMATCH", error: "Payment does not belong to this order." });
      }
      if (entity.amount !== order.amount_paise || entity.currency !== order.currency) {
        setOrderStatus(order.id, "review", { failureReason: "Paid amount did not match the order total." });
        recordPayment(order.id, paymentColumns(entity, { signature, signatureVerified: true }));
        return res.status(400).json({ ok: false, verified: true, code: "AMOUNT_MISMATCH", error: "Paid amount does not match the order total." });
      }

      // Auto-capture if the account leaves payments merely authorised.
      if (entity.status === "authorized" && !entity.captured && process.env.CAPTURE_AUTHORIZED_PAYMENTS !== "false") {
        try {
          entity = await razorpay().payments.capture(paymentId, order.amount_paise, { currency: order.currency });
        } catch (error) {
          logEvent(order.id, paymentId, "payment.capture_failed", { message: error?.error?.description || error.message });
        }
      }

      recordPayment(order.id, paymentColumns(entity, { signature, signatureVerified: true }));

      const settled = entity.status === "captured" || (entity.status === "authorized" && entity.captured);
      if (settled) {
        setOrderStatus(order.id, "paid");
        logEvent(order.id, paymentId, "payment.verified_paid", { method: entity.method });
      } else if (entity.status === "failed") {
        setOrderStatus(order.id, "failed", { failureReason: entity.error_description || "Payment failed." });
        logEvent(order.id, paymentId, "payment.verified_failed", null);
      } else {
        setOrderStatus(order.id, "processing");
        logEvent(order.id, paymentId, "payment.verified_pending", { status: entity.status });
      }

      const fresh = orderView(getOrder(order.id));
      res.json({ ok: true, verified: true, status: fresh.status, order: fresh });
    } catch (error) {
      next(error);
    }
  });

  /* ------------------------------------------------------- failure + dismiss */

  router.post("/payments/failure", rateLimit({ windowMs: 60_000, max: 40 }), (req, res, next) => {
    try {
      const order = getOrder(String(req.body?.orderId ?? ""));
      if (!order) throw httpError(404, "ORDER_NOT_FOUND", "Unknown order.");
      const err = req.body?.error ?? {};
      const paymentId = /^pay_[A-Za-z0-9]+$/.test(String(err?.metadata?.payment_id ?? ""))
        ? String(err.metadata.payment_id)
        : `unlinked_${crypto.randomBytes(6).toString("hex")}`;

      recordPayment(order.id, {
        id: paymentId,
        razorpayOrderId: order.razorpay_order_id,
        status: "failed",
        signatureVerified: false,
        errorCode: err.code ?? "PAYMENT_FAILED",
        errorDescription: err.description ?? "Payment failed at the gateway.",
        errorReason: err.reason ?? null,
        errorSource: err.source ?? null,
        errorStep: err.step ?? null,
        raw: err,
      });
      // setOrderStatus refuses to downgrade an order already marked paid.
      setOrderStatus(order.id, "failed", { failureReason: err.description ?? "Payment failed." });
      logEvent(order.id, paymentId, "payment.failed", { code: err.code });
      res.json({ ok: true, status: getOrder(order.id).status });
    } catch (error) {
      next(error);
    }
  });

  router.post("/payments/dismissed", (req, res) => {
    const order = getOrder(String(req.body?.orderId ?? ""));
    if (order && order.status !== "paid") {
      setOrderStatus(order.id, "cancelled");
      logEvent(order.id, null, "checkout.dismissed", null);
    }
    res.json({ ok: true, status: order ? getOrder(order.id).status : "unknown" });
  });

  /* ------------------------------------------------------------- order reads */

  router.get("/orders/:id", (req, res, next) => {
    try {
      const order = getOrder(req.params.id);
      if (!order) throw httpError(404, "ORDER_NOT_FOUND", "Unknown order.");
      res.set("Cache-Control", "no-store").json({ ok: true, order: orderView(order) });
    } catch (error) {
      next(error);
    }
  });

  router.get("/orders/:id/events", requireAdmin, (req, res) => {
    res.json({ ok: true, events: listEventsForOrder(req.params.id) });
  });

  router.get("/admin/orders", requireAdmin, (_req, res) => {
    res.json({ ok: true, orders: listOrders(100).map(orderView) });
  });

  /* ----------------------------------------------------------- admin catalogue */

  router.patch("/admin/products/:id", requireAdmin, (req, res, next) => {
    try {
      const price = Number(req.body?.priceInr);
      if (!Number.isInteger(price) || price < 0) {
        throw httpError(400, "BAD_PRICE", "priceInr must be a non-negative whole number of rupees.");
      }
      if (!setProductPrice(req.params.id, price)) throw httpError(404, "UNKNOWN_PRODUCT", "Unknown product.");
      res.json({ ok: true, product: getProduct(req.params.id) });
    } catch (error) {
      next(error);
    }
  });

  router.post("/admin/products", requireAdmin, (req, res, next) => {
    try {
      const id = String(req.body?.id ?? "").trim();
      const name = String(req.body?.name ?? "").trim();
      const priceInr = Number(req.body?.priceInr);
      const category = req.body?.category === "special" ? "special" : "fruit";
      if (!/^[a-z0-9-]{2,40}$/.test(id)) throw httpError(400, "BAD_ID", "id must be lowercase letters, digits or dashes.");
      if (!name) throw httpError(400, "BAD_NAME", "name is required.");
      if (!Number.isInteger(priceInr) || priceInr < 0) throw httpError(400, "BAD_PRICE", "priceInr must be a whole number.");
      if (getProduct(id)) throw httpError(409, "DUPLICATE", "That product id already exists.");
      res.status(201).json({ ok: true, product: addProduct({ id, name, priceInr, category }) });
    } catch (error) {
      next(error);
    }
  });

  router.patch("/admin/products/:id/active", requireAdmin, (req, res, next) => {
    try {
      if (!setProductActive(req.params.id, Boolean(req.body?.active))) {
        throw httpError(404, "UNKNOWN_PRODUCT", "Unknown product.");
      }
      res.json({ ok: true, product: getProduct(req.params.id) });
    } catch (error) {
      next(error);
    }
  });

  router.use((_req, res) => {
    res.status(404).json({ ok: false, code: "NOT_FOUND", error: "Unknown API route." });
  });

  // eslint-disable-next-line no-unused-vars
  router.use((error, _req, res, _next) => {
    const status = error.statusCode || 500;
    if (status >= 500) console.error("[api]", error);
    res.status(status).json({
      ok: false,
      code: error.code || "SERVER_ERROR",
      error: status >= 500 && !error.statusCode ? "Unexpected server error." : error.message,
      gatewayReady: credentialsReady,
    });
  });

  return router;
}
