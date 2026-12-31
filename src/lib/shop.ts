import { deliveryOf, resolveItem, type Delivery, type Product } from "../data/catalog";

/** `id` is a product id, or "<fruit id>:perm" for a fruit's permanent version. */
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
  delivery: Delivery;
}

const CART_KEY = "bloxxy-cart-v1";

export const MAX_QTY = 20;

/** Platform charge added on top of the cart subtotal. The server applies the same rate. */
export const PLATFORM_FEE_PERCENT = 10;

/** Platform charge in rupees, computed in paise so it matches the server exactly. */
export function platformFee(subtotalInr: number, percent = PLATFORM_FEE_PERCENT): number {
  const subtotalPaise = Math.round(subtotalInr * 100);
  return Math.round((subtotalPaise * percent) / 100) / 100;
}

/* ------------------------------------------------------------------ cart -- */

export function loadCart(): CartLine[] {
  try {
    const raw = localStorage.getItem(CART_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((l) => l && typeof l.id === "string" && Number.isFinite(Number(l.qty)))
      .map((l) => ({ id: String(l.id), qty: Math.min(MAX_QTY, Math.max(1, Math.round(Number(l.qty)))) }));
  } catch {
    return [];
  }
}

export function saveCart(lines: CartLine[]) {
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(lines));
  } catch {
    /* storage may be unavailable */
  }
}

export function addToCart(lines: CartLine[], id: string, qty = 1): CartLine[] {
  const found = lines.find((l) => l.id === id);
  if (found) {
    return lines.map((l) => (l.id === id ? { ...l, qty: Math.min(MAX_QTY, l.qty + qty) } : l));
  }
  return [...lines, { id, qty: Math.min(MAX_QTY, Math.max(1, qty)) }];
}

export function setQty(lines: CartLine[], id: string, qty: number): CartLine[] {
  if (qty <= 0) return lines.filter((l) => l.id !== id);
  return lines.map((l) => (l.id === id ? { ...l, qty: Math.min(MAX_QTY, qty) } : l));
}

export function removeFromCart(lines: CartLine[], id: string): CartLine[] {
  return lines.filter((l) => l.id !== id);
}

export interface CartView {
  lines: PricedLine[];
  /** Sum of the line items, before the platform charge. */
  subtotalInr: number;
  /** Platform charge on the subtotal. */
  feeInr: number;
  /** Subtotal plus platform charge — the amount actually payable. */
  totalInr: number;
  count: number;
  /** Lines that cannot be bought right now: sold out, or no longer listed. */
  unavailable: string[];
}

export function priceCartLocally(lines: CartLine[], products: Product[]): CartView {
  const priced: PricedLine[] = [];
  const unavailable: string[] = [];
  for (const line of lines) {
    const product = resolveItem(line.id, products);
    // Dropped silently from view if the admin removed it; the server refuses it too.
    if (!product) continue;
    if (product.availability === "out_of_stock") unavailable.push(line.id);
    priced.push({
      id: product.id,
      name: product.name,
      qty: line.qty,
      unitInr: product.priceInr,
      lineInr: product.priceInr * line.qty,
      delivery: deliveryOf(line.id, product.category),
    });
  }
  const subtotalInr = priced.reduce((sum, l) => sum + l.lineInr, 0);
  const feeInr = platformFee(subtotalInr);
  return {
    lines: priced,
    subtotalInr,
    feeInr,
    totalInr: Math.round((subtotalInr + feeInr) * 100) / 100,
    count: priced.reduce((sum, l) => sum + l.qty, 0),
    unavailable,
  };
}
