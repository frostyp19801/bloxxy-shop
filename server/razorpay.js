import crypto from "node:crypto";
import Razorpay from "razorpay";
import { config, credentialsReady } from "./config.js";

let client = null;

/** Lazily constructed official Razorpay SDK client. Secret stays in this process. */
export function razorpay() {
  if (!credentialsReady) {
    const err = new Error(
      "Razorpay credentials are not configured on the server. Set RAZORPAY_KEY_ID and RAZORPAY_KEY_SECRET.",
    );
    err.statusCode = 503;
    err.code = "GATEWAY_UNCONFIGURED";
    throw err;
  }
  if (!client) {
    client = new Razorpay({ key_id: config.keyId, key_secret: config.keySecret });
  }
  return client;
}

/**
 * Razorpay payment signature:
 *   HMAC_SHA256(order_id + "|" + payment_id, key_secret)
 * `orderId` MUST be the value stored on our server, never the one posted by the
 * browser. Compared in constant time.
 */
export function verifyPaymentSignature({ orderId, paymentId, signature }) {
  if (!config.keySecret) return false;
  if (typeof signature !== "string" || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = crypto
    .createHmac("sha256", config.keySecret)
    .update(`${orderId}|${paymentId}`)
    .digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Webhook signature: HMAC_SHA256(rawBody, webhook_secret) from X-Razorpay-Signature. */
export function verifyWebhookSignature(rawBody, signature) {
  if (!config.webhookSecret) return false;
  if (typeof signature !== "string" || !/^[a-f0-9]{64}$/i.test(signature)) return false;
  const expected = crypto.createHmac("sha256", config.webhookSecret).update(rawBody).digest("hex");
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(signature, "utf8");
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/** Flatten a Razorpay payment entity into the columns we persist. */
export function paymentColumns(entity, extra = {}) {
  return {
    id: entity.id,
    razorpayOrderId: entity.order_id ?? null,
    amountPaise: entity.amount ?? null,
    currency: entity.currency ?? null,
    method: entity.method ?? null,
    status: entity.status ?? null,
    captured: Boolean(entity.captured),
    cardNetwork: entity.card?.network ?? null,
    cardLast4: entity.card?.last4 ?? null,
    bank: entity.bank ?? null,
    wallet: entity.wallet ?? null,
    vpa: entity.vpa ?? null,
    email: entity.email ?? null,
    contact: entity.contact ?? null,
    feePaise: entity.fee ?? null,
    taxPaise: entity.tax ?? null,
    refundStatus: entity.refund_status ?? null,
    errorCode: entity.error_code ?? null,
    errorDescription: entity.error_description ?? null,
    errorReason: entity.error_reason ?? null,
    errorSource: entity.error_source ?? null,
    errorStep: entity.error_step ?? null,
    raw: entity,
    ...extra,
  };
}
