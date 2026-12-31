/**
 * Orders. With the server running they live in its database: customers can only
 * place an order and send their payment reference, and every status change comes
 * from the admin. On a static page there is nowhere shared to keep them, so they
 * stay in this browser as a preview.
 */
import type { AuthMode } from "./auth";
import { ApiError, call } from "./api";
import type { CartLine, PricedLine } from "./shop";

export type OrderStatus = "awaiting_payment" | "checking" | "rejected" | "paid" | "processing" | "delivered" | "cancelled";

export interface BuyerDetails {
  name: string;
  email: string;
  robloxUsername: string;
  note: string;
}

export interface OrderRecord {
  id: string;
  /** Secret that lets the browser which placed the order open it again. */
  token?: string;
  status: OrderStatus;
  amountInr: number;
  subtotalInr: number;
  platformFeeInr: number;
  items: PricedLine[];
  customer: { name: string; email: string; contact?: string; robloxUsername: string };
  note: string;
  paymentRef: string | null;
  createdAt: string;
  updatedAt: string;
  paidAt: string | null;
}

export const STATUS_META: Record<OrderStatus, { label: string; tone: string; text: string }> = {
  awaiting_payment: { label: "Awaiting payment", tone: "border-cyan-300/35 bg-cyan-400/10 text-cyan-100", text: "Scan the QR to pay, then send your transaction ID." },
  checking: { label: "Checking payment", tone: "border-amber-300/40 bg-amber-400/10 text-amber-100", text: "The shop is checking your payment. This page updates by itself." },
  rejected: { label: "Payment not found", tone: "border-rose-300/40 bg-rose-400/10 text-rose-100", text: "The shop could not find this payment. Check the transaction ID and send it again." },
  paid: { label: "Payment confirmed", tone: "border-emerald-300/40 bg-emerald-400/10 text-emerald-100", text: "Your payment was received and your order is confirmed." },
  processing: { label: "Being prepared", tone: "border-sky-300/40 bg-sky-400/10 text-sky-100", text: "The shop is working on your order." },
  delivered: { label: "Delivered", tone: "border-emerald-300/40 bg-emerald-400/10 text-emerald-100", text: "Your order is complete. Enjoy!" },
  cancelled: { label: "Cancelled", tone: "border-zinc-400/30 bg-zinc-400/10 text-zinc-300", text: "This order was cancelled by the shop." },
};

/** Confirmed by the admin as paid. */
export const isConfirmed = (status: OrderStatus) => ["paid", "processing", "delivered"].includes(status);
/** Something can still change, so it is worth checking for updates. */
export const isOpen = (status: OrderStatus) => status !== "delivered" && status !== "cancelled";

const KEY = "bloxxy-orders-v2";

export function loadOrders(): OrderRecord[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Newest first; known secrets are kept when a fresher copy arrives without one. */
function merge(current: OrderRecord[], fresh: OrderRecord[]): OrderRecord[] {
  const byId = new Map(current.map((order) => [order.id, order]));
  for (const order of fresh) byId.set(order.id, { ...order, token: order.token ?? byId.get(order.id)?.token });
  return [...byId.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 60);
}

function store(orders: OrderRecord[]): OrderRecord[] {
  try {
    localStorage.setItem(KEY, JSON.stringify(orders));
  } catch {
    /* storage may be unavailable */
  }
  return orders;
}

const post = <T,>(path: string, body: unknown, method = "POST") => call<T>(path, { method, body: JSON.stringify(body) });

function patchLocal(id: string, patch: Partial<OrderRecord>): OrderRecord {
  const orders = loadOrders();
  const order = orders.find((item) => item.id === id);
  if (!order) throw new ApiError("We could not find that order.", "ORDER_NOT_FOUND", 404);
  const next = { ...order, ...patch, updatedAt: new Date().toISOString() };
  store(merge(orders, [next]));
  return next;
}

export async function placeOrder(
  mode: AuthMode,
  lines: CartLine[],
  buyer: BuyerDetails,
  preview: { items: PricedLine[]; subtotalInr: number; feeInr: number; totalInr: number },
): Promise<OrderRecord> {
  let order: OrderRecord;
  if (mode === "server") {
    order = (await post<{ order: OrderRecord }>("/orders", { items: lines, customer: buyer })).order;
  } else {
    const stamp = new Date().toISOString();
    order = {
      id: `PREVIEW-${Date.now().toString(36).toUpperCase()}`,
      status: "awaiting_payment",
      amountInr: preview.totalInr,
      subtotalInr: preview.subtotalInr,
      platformFeeInr: preview.feeInr,
      items: preview.items,
      customer: { name: buyer.name, email: buyer.email, robloxUsername: buyer.robloxUsername },
      note: buyer.note,
      paymentRef: null,
      createdAt: stamp,
      updatedAt: stamp,
      paidAt: null,
    };
  }
  store(merge(loadOrders(), [order]));
  return order;
}

export async function sendPaymentRef(mode: AuthMode, order: OrderRecord, reference: string): Promise<OrderRecord> {
  const ref = reference.replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z0-9]{8,35}$/.test(ref)) {
    throw new ApiError("Enter the UPI transaction ID (UTR) from your payment app.", "BAD_REFERENCE", 400);
  }
  if (mode !== "server") return patchLocal(order.id, { paymentRef: ref, status: "checking" });
  const { order: next } = await post<{ order: OrderRecord }>(`/orders/${encodeURIComponent(order.id)}/payment`, {
    token: order.token,
    reference: ref,
  });
  store(merge(loadOrders(), [next]));
  return next;
}

/** The customer's orders with their latest status. */
export async function refreshOrders(mode: AuthMode): Promise<OrderRecord[]> {
  const known = loadOrders();
  if (mode !== "server") return known;
  const { orders } = await post<{ orders: OrderRecord[] }>("/orders/lookup", {
    orders: known.filter((order) => order.token).map(({ id, token }) => ({ id, token })),
  });
  return store(merge(loadOrders(), orders));
}

/** After logging out, keep only the orders this browser placed itself. */
export const forgetAccountOrders = (mode: AuthMode) =>
  mode === "server" ? store(loadOrders().filter((order) => order.token)) : loadOrders();

export async function adminListOrders(mode: AuthMode): Promise<OrderRecord[]> {
  return mode === "server" ? (await call<{ orders: OrderRecord[] }>("/admin/orders")).orders : loadOrders();
}

export async function adminSetStatus(mode: AuthMode, order: OrderRecord, status: OrderStatus): Promise<OrderRecord> {
  if (mode === "server") {
    return (await post<{ order: OrderRecord }>(`/admin/orders/${encodeURIComponent(order.id)}`, { status }, "PATCH")).order;
  }
  const unpaid = status === "checking" || status === "rejected";
  const paidAt = unpaid ? null : status === "paid" ? (order.paidAt ?? new Date().toISOString()) : order.paidAt;
  return patchLocal(order.id, { status, paidAt });
}
