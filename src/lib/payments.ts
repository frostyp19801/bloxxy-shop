/**
 * Razorpay client. This module only ever handles the PUBLISHABLE key id,
 * which the server hands out at order-creation time. No secret is present in
 * the bundle, and no payment is ever marked paid here — the server decides.
 */

export type OrderStatus =
  | "created"
  | "awaiting_payment"
  | "processing"
  | "paid"
  | "failed"
  | "cancelled"
  | "review"
  | "refunded"
  | "sandbox";

export interface GatewayStatus {
  online: boolean;
  checking: boolean;
  mode: "test" | "live" | "unconfigured";
  credentialsReady: boolean;
  liveBlocked: boolean;
  keyId: string;
  businessName: string;
  webhookConfigured: boolean;
  /** True when the API offers server-side accounts and sessions. */
  accounts: boolean;
  error?: string;
}

export interface BuyerDetails {
  name: string;
  email: string;
  contact: string;
  robloxUsername: string;
  note: string;
}

export interface CartLine {
  id: string;
  qty: number;
}

export interface PricedLine {
  id: string;
  name: string;
  qty: number;
  unitInr: number;
  lineInr: number;
}

export interface ServerOrderPayload {
  ok: true;
  orderId: string;
  razorpayOrderId: string;
  /** Total charged, in paise: subtotal + platform charge. */
  amount: number;
  /** Items subtotal, in paise. */
  subtotal: number;
  /** Platform charge, in paise. */
  platformFee: number;
  platformFeePercent: number;
  currency: string;
  keyId: string;
  mode: "test" | "live";
  businessName: string;
  businessLogo: string;
  themeColor: string;
  items: PricedLine[];
  customer: { name: string; email: string; contact: string };
}

export interface PaymentRecord {
  id: string;
  status: string;
  method: string | null;
  captured: boolean;
  signatureVerified: boolean;
  amountInr: number | null;
  cardNetwork: string | null;
  cardLast4: string | null;
  bank: string | null;
  wallet: string | null;
  vpa: string | null;
  errorCode: string | null;
  errorDescription: string | null;
  createdAt: string;
}

export interface OrderRecord {
  id: string;
  receipt: string;
  razorpayOrderId: string | null;
  status: OrderStatus;
  /** Total payable: subtotal + platform charge. */
  amountInr: number;
  subtotalInr?: number;
  platformFeeInr?: number;
  platformFeePercent?: number;
  currency: string;
  mode: string;
  items: PricedLine[];
  customer: { name: string; email: string; contact: string; robloxUsername: string };
  note?: string;
  failureReason: string | null;
  createdAt: string;
  updatedAt: string;
  paidAt: string | null;
  payments: PaymentRecord[];
  /** True when produced by the offline simulator. Never a real payment. */
  sandbox?: boolean;
}

export class ApiError extends Error {
  code: string;
  status: number;
  /** The server's full JSON reply, when the error carries extra fields. */
  details?: unknown;
  constructor(message: string, code = "API_ERROR", status = 0, details?: unknown) {
    super(message);
    this.code = code;
    this.status = status;
    this.details = details;
  }
}

const CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

/* ------------------------------------------------------------ base url ---- */

const configured = (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/$/, "");
let resolvedBase: string | null = configured ? `${configured}/api` : null;

function candidateBases(): string[] {
  if (resolvedBase) return [resolvedBase];
  const list = ["/api"];
  if (import.meta.env.DEV) list.push("http://localhost:8787/api", "http://127.0.0.1:8787/api");
  return list;
}

export function apiBase(): string {
  return resolvedBase ?? "/api";
}

export async function call<T>(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<T> {
  const { timeoutMs = 15000, ...rest } = init ?? {};
  let lastError: unknown = null;

  for (const base of candidateBases()) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await fetch(`${base}${path}`, {
        // Sends the HttpOnly session cookie, including from the Vite dev server.
        credentials: "include",
        ...rest,
        signal: ctrl.signal,
        headers: { "Content-Type": "application/json", ...(rest.headers ?? {}) },
      });
      const type = res.headers.get("content-type") ?? "";
      if (!type.includes("application/json")) {
        throw new ApiError("Payment API is not reachable at this address.", "NO_API", res.status);
      }
      const data = await res.json();
      if (!res.ok || data?.ok === false) {
        throw new ApiError(data?.error || `Request failed (${res.status}).`, data?.code || "API_ERROR", res.status, data);
      }
      resolvedBase = base;
      return data as T;
    } catch (error) {
      lastError = error;
      if (error instanceof ApiError && error.code !== "NO_API") throw error;
    } finally {
      clearTimeout(timer);
    }
  }
  if (lastError instanceof ApiError) throw lastError;
  throw new ApiError("Could not reach the payment API.", "NO_API", 0);
}

/* -------------------------------------------------------------- gateway --- */

export const OFFLINE_GATEWAY: GatewayStatus = {
  online: false,
  checking: false,
  mode: "unconfigured",
  credentialsReady: false,
  liveBlocked: false,
  keyId: "",
  businessName: "BLOXXY SHOP",
  webhookConfigured: false,
  accounts: false,
};

export async function probeGateway(): Promise<GatewayStatus> {
  try {
    const data = await call<{
      service: string;
      ok: boolean;
      mode: GatewayStatus["mode"];
      credentialsReady: boolean;
      liveBlocked: boolean;
      keyId: string;
      businessName: string;
      webhookConfigured: boolean;
      accounts?: boolean;
    }>("/health", { timeoutMs: 6000 });

    if (data.service !== "bloxxy-payments") return { ...OFFLINE_GATEWAY };
    return {
      online: true,
      checking: false,
      mode: data.mode,
      credentialsReady: data.credentialsReady,
      liveBlocked: data.liveBlocked,
      keyId: data.keyId,
      businessName: data.businessName,
      webhookConfigured: data.webhookConfigured,
      accounts: data.accounts === true,
    };
  } catch (error) {
    return {
      ...OFFLINE_GATEWAY,
      error: error instanceof Error ? error.message : "Payment API unreachable.",
    };
  }
}

export const fetchServerCatalog = () =>
  call<{ ok: true; products: { id: string; name: string; priceInr: number; category: string; active: number }[] }>(
    "/catalog",
  );

export const createPaymentOrder = (items: CartLine[], customer: BuyerDetails) =>
  call<ServerOrderPayload>("/payments/order", {
    method: "POST",
    body: JSON.stringify({ items, customer }),
    timeoutMs: 20000,
  });

export interface VerifyResult {
  ok: true;
  verified: boolean;
  status: OrderStatus;
  order: OrderRecord;
  replay?: boolean;
}

export const verifyPayment = (payload: {
  orderId: string;
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}) => call<VerifyResult>("/payments/verify", { method: "POST", body: JSON.stringify(payload), timeoutMs: 25000 });

export const reportFailure = (orderId: string, error: unknown) =>
  call<{ ok: true; status: OrderStatus }>("/payments/failure", {
    method: "POST",
    body: JSON.stringify({ orderId, error }),
  }).catch(() => null);

export const reportDismissed = (orderId: string) =>
  call<{ ok: true; status: OrderStatus }>("/payments/dismissed", {
    method: "POST",
    body: JSON.stringify({ orderId }),
  }).catch(() => null);

export const fetchOrder = (orderId: string) =>
  call<{ ok: true; order: OrderRecord }>(`/orders/${encodeURIComponent(orderId)}`);

/* ------------------------------------------------------- checkout script -- */

interface RazorpayHandlerResponse {
  razorpay_payment_id: string;
  razorpay_order_id: string;
  razorpay_signature: string;
}

export interface RazorpayFailureEvent {
  error: {
    code?: string;
    description?: string;
    source?: string;
    step?: string;
    reason?: string;
    metadata?: { order_id?: string; payment_id?: string };
  };
}

interface RazorpayOptions {
  key: string;
  amount: number;
  currency: string;
  name: string;
  description: string;
  image?: string;
  order_id: string;
  prefill?: { name?: string; email?: string; contact?: string };
  notes?: Record<string, string>;
  theme?: { color?: string; backdrop_color?: string };
  modal?: { ondismiss?: () => void; confirm_close?: boolean; escape?: boolean };
  retry?: { enabled: boolean; max_count?: number };
  handler: (response: RazorpayHandlerResponse) => void;
}

interface RazorpayInstance {
  open: () => void;
  on: (event: "payment.failed", cb: (e: RazorpayFailureEvent) => void) => void;
  close: () => void;
}

declare global {
  interface Window {
    Razorpay?: new (options: RazorpayOptions) => RazorpayInstance;
  }
}

let scriptPromise: Promise<void> | null = null;

export function loadCheckoutScript(): Promise<void> {
  if (typeof window === "undefined") return Promise.reject(new ApiError("No browser.", "NO_DOM"));
  if (window.Razorpay) return Promise.resolve();
  if (scriptPromise) return scriptPromise;

  scriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(`script[src="${CHECKOUT_SRC}"]`);
    const el = existing ?? document.createElement("script");
    const timer = setTimeout(() => {
      scriptPromise = null;
      reject(new ApiError("Razorpay Checkout took too long to load. Check your connection.", "SCRIPT_TIMEOUT"));
    }, 15000);

    el.addEventListener("load", () => {
      clearTimeout(timer);
      if (window.Razorpay) resolve();
      else {
        scriptPromise = null;
        reject(new ApiError("Razorpay Checkout loaded but did not initialise.", "SCRIPT_INVALID"));
      }
    });
    el.addEventListener("error", () => {
      clearTimeout(timer);
      scriptPromise = null;
      el.remove();
      reject(new ApiError("Could not load Razorpay Checkout. It may be blocked by an extension.", "SCRIPT_BLOCKED"));
    });

    if (!existing) {
      el.src = CHECKOUT_SRC;
      el.async = true;
      document.head.appendChild(el);
    }
  });

  return scriptPromise;
}

export type CheckoutOutcome =
  | { kind: "success"; response: RazorpayHandlerResponse }
  | { kind: "failed"; error: RazorpayFailureEvent["error"] }
  | { kind: "dismissed" };

/** Opens the official Razorpay modal and resolves once with its outcome. */
export function openRazorpayCheckout(payload: ServerOrderPayload, description: string): Promise<CheckoutOutcome> {
  return new Promise((resolve, reject) => {
    if (!window.Razorpay) {
      reject(new ApiError("Razorpay Checkout is not available.", "SCRIPT_MISSING"));
      return;
    }
    let settled = false;
    const finish = (outcome: CheckoutOutcome) => {
      if (settled) return;
      settled = true;
      resolve(outcome);
    };

    const rzp = new window.Razorpay({
      key: payload.keyId,
      amount: payload.amount,
      currency: payload.currency,
      name: payload.businessName,
      description,
      ...(payload.businessLogo ? { image: payload.businessLogo } : {}),
      order_id: payload.razorpayOrderId,
      prefill: {
        name: payload.customer.name,
        email: payload.customer.email,
        contact: payload.customer.contact,
      },
      notes: { bloxxy_order_id: payload.orderId },
      theme: { color: payload.themeColor || "#7c3aed", backdrop_color: "#07060c" },
      modal: {
        confirm_close: true,
        escape: true,
        ondismiss: () => finish({ kind: "dismissed" }),
      },
      retry: { enabled: true, max_count: 3 },
      handler: (response) => finish({ kind: "success", response }),
    });

    rzp.on("payment.failed", (event) => finish({ kind: "failed", error: event.error }));

    try {
      rzp.open();
    } catch (error) {
      reject(error instanceof Error ? error : new ApiError("Could not open Checkout.", "OPEN_FAILED"));
    }
  });
}
