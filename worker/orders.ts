/** Orders and enquiries. Customers create them; only the admin changes a status. */
import { priceCart } from "./shop";
import { HttpError, isUniqueError, iso, limit, randomToken, sha256, type Ctx } from "./util";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const ADMIN_STATUSES = ["checking", "rejected", "paid", "processing", "delivered", "cancelled"];

interface OrderRow {
  id: string;
  token_hash: string;
  user_id: string | null;
  status: string;
  amount_paise: number;
  subtotal_paise: number;
  platform_fee_paise: number;
  items_json: string;
  customer_name: string;
  customer_email: string;
  roblox_username: string;
  note: string;
  payment_ref: string | null;
  created_at: string;
  updated_at: string;
  paid_at: string | null;
}

const view = (row: OrderRow) => ({
  id: row.id,
  status: row.status,
  amountInr: row.amount_paise / 100,
  subtotalInr: row.subtotal_paise / 100,
  platformFeeInr: row.platform_fee_paise / 100,
  items: JSON.parse(row.items_json),
  customer: { name: row.customer_name, email: row.customer_email, robloxUsername: row.roblox_username },
  note: row.note,
  paymentRef: row.payment_ref,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  paidAt: row.paid_at,
});

const text = (value: unknown, max: number) => String(value ?? "").trim().slice(0, max);

export async function placeOrder(ctx: Ctx, body: Record<string, any>) {
  await limit(ctx.db, `order:${ctx.ip}`, 20, 600);
  const { lines, subtotalPaise, feePaise, amountPaise } = await priceCart(ctx.db, body.items);
  const name = text(body.customer?.name, 80);
  const email = text(body.customer?.email, 120);
  const roblox = text(body.customer?.robloxUsername, 40).replace(/^@/, "");
  if (name.length < 2) throw new HttpError(400, "BAD_NAME", "Enter your name.");
  if (!EMAIL.test(email)) throw new HttpError(400, "BAD_EMAIL", "Enter a valid email.");
  if (!/^[A-Za-z0-9_]{3,20}$/.test(roblox)) {
    throw new HttpError(400, "BAD_ROBLOX", "Enter your Roblox username (3-20 letters, numbers or underscores).");
  }

  const suffix = [...crypto.getRandomValues(new Uint8Array(3))].map((b) => b.toString(16).padStart(2, "0")).join("");
  const id = `BX-${Date.now().toString(36)}-${suffix}`.toUpperCase();
  // The secret that lets this browser open the order again. Only its hash is stored.
  const token = randomToken(24);
  const stamp = iso();
  const row = await ctx.db
    .prepare(
      `INSERT INTO shop_orders (id, token_hash, user_id, status, amount_paise, subtotal_paise, platform_fee_paise,
         items_json, customer_name, customer_email, roblox_username, note, created_at, updated_at)
       VALUES (?1, ?2, ?3, 'awaiting_payment', ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?12) RETURNING *`,
    )
    .bind(id, await sha256(token), ctx.auth?.user.id ?? null, amountPaise, subtotalPaise, feePaise, JSON.stringify(lines), name, email, roblox, text(body.customer?.note, 400), stamp)
    .first<OrderRow>();
  return { order: { ...view(row!), token } };
}

const owns = async (ctx: Ctx, row: OrderRow, token: unknown) =>
  (typeof token === "string" && token !== "" && row.token_hash === (await sha256(token))) ||
  (row.user_id !== null && row.user_id === ctx.auth?.user.id);

/** "I have paid": records the reference for the admin to check. It never confirms anything. */
export async function submitPayment(ctx: Ctx, id: string, body: Record<string, any>) {
  await limit(ctx.db, `pay:${ctx.ip}`, 20, 600);
  const row = await ctx.db.prepare("SELECT * FROM shop_orders WHERE id = ?").bind(id).first<OrderRow>();
  if (!row || !(await owns(ctx, row, body.token))) throw new HttpError(404, "ORDER_NOT_FOUND", "We could not find that order.");
  const ref = String(body.reference ?? "").replace(/\s+/g, "").toUpperCase();
  if (!/^[A-Z0-9]{8,35}$/.test(ref)) {
    throw new HttpError(400, "BAD_REFERENCE", "Enter the UPI transaction ID (UTR) from your payment app.");
  }
  try {
    const next = await ctx.db
      .prepare(
        `UPDATE shop_orders SET payment_ref = ?1, status = 'checking', updated_at = ?2
         WHERE id = ?3 AND status IN ('awaiting_payment', 'rejected') RETURNING *`,
      )
      .bind(ref, iso(), id)
      .first<OrderRow>();
    if (!next) throw new HttpError(409, "ALREADY_SUBMITTED", "Payment details were already sent for this order.");
    return { order: view(next) };
  } catch (error) {
    if (isUniqueError(error)) throw new HttpError(409, "REFERENCE_USED", "That transaction ID was already used for another order.");
    throw error;
  }
}

/** Every order this browser holds a secret for, plus the signed-in account's own. */
export async function lookupOrders(ctx: Ctx, body: Record<string, any>) {
  const tokens = new Map<string, unknown>();
  for (const item of (Array.isArray(body.orders) ? body.orders : []).slice(0, 60)) tokens.set(String(item?.id ?? ""), item?.token);
  const found = new Map<string, OrderRow>();
  if (tokens.size > 0) {
    const ids = [...tokens.keys()];
    const { results } = await ctx.db
      .prepare(`SELECT * FROM shop_orders WHERE id IN (${ids.map(() => "?").join(",")})`)
      .bind(...ids)
      .all<OrderRow>();
    for (const row of results) if (await owns(ctx, row, tokens.get(row.id))) found.set(row.id, row);
  }
  if (ctx.auth) {
    const { results } = await ctx.db
      .prepare("SELECT * FROM shop_orders WHERE user_id = ? ORDER BY created_at DESC LIMIT 60")
      .bind(ctx.auth.user.id)
      .all<OrderRow>();
    for (const row of results) found.set(row.id, row);
  }
  return { orders: [...found.values()].map(view) };
}

export async function adminOrders({ db }: Ctx) {
  const { results } = await db.prepare("SELECT * FROM shop_orders ORDER BY created_at DESC LIMIT 300").all<OrderRow>();
  return { orders: results.map(view) };
}

export async function adminSetStatus({ db }: Ctx, id: string, body: Record<string, any>) {
  const status = String(body.status ?? "");
  if (!ADMIN_STATUSES.includes(status)) throw new HttpError(400, "BAD_STATUS", "Unknown order status.");
  const order = await db.prepare("SELECT paid_at FROM shop_orders WHERE id = ?").bind(id).first<{ paid_at: string | null }>();
  if (!order) throw new HttpError(404, "ORDER_NOT_FOUND", "Unknown order.");
  if (["processing", "delivered"].includes(status) && !order.paid_at) {
    throw new HttpError(409, "NOT_PAID", "Confirm the payment before moving this order on.");
  }
  try {
    const row = await db
      .prepare(
        `UPDATE shop_orders SET status = ?1, updated_at = ?2,
           paid_at = CASE WHEN ?1 IN ('checking', 'rejected') THEN NULL WHEN ?1 = 'paid' THEN COALESCE(paid_at, ?2) ELSE paid_at END
         WHERE id = ?3 RETURNING *`,
      )
      .bind(status, iso(), id)
      .first<OrderRow>();
    return { order: view(row!) };
  } catch (error) {
    if (isUniqueError(error)) throw new HttpError(409, "REFERENCE_USED", "Another order now uses this transaction ID, so this one cannot be reopened.");
    throw error;
  }
}

/* --------------------------------------------------------------- enquiries */

export async function createEnquiry(ctx: Ctx, body: Record<string, any>) {
  await limit(ctx.db, `enquiry:${ctx.ip}`, 10, 3600);
  const number = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : 0);
  const enquiry = {
    id: `ENQ-${Date.now().toString(36)}${randomToken(2).replace(/[^A-Za-z0-9]/g, "0")}`.toUpperCase(),
    createdAt: iso(),
    productId: text(body.productId, 80),
    productName: text(body.productName, 120),
    sku: text(body.sku, 40),
    listedInr: number(body.listedInr),
    catalogueInr: number(body.catalogueInr),
    usdDisplay: number(body.usdDisplay),
    rate: number(body.rate),
    username: text(body.username, 60),
    contactMethod: ["discord", "whatsapp", "email"].includes(body.contactMethod) ? body.contactMethod : "discord",
    contact: text(body.contact, 160),
    quantity: Math.min(999, Math.max(1, Math.round(number(body.quantity)))),
    window: text(body.window, 60),
    note: text(body.note, 1000),
  };
  if (enquiry.username.length < 2 || enquiry.contact.length < 3) {
    throw new HttpError(400, "BAD_ENQUIRY", "Add a Roblox username and a way to reply.");
  }
  await ctx.db.prepare("INSERT INTO enquiries (id, status, data_json, created_at) VALUES (?, 'new', ?, ?)").bind(enquiry.id, JSON.stringify(enquiry), enquiry.createdAt).run();
  return { enquiry: { ...enquiry, status: "new" } };
}

export async function adminEnquiries({ db }: Ctx) {
  const { results } = await db.prepare("SELECT status, data_json FROM enquiries ORDER BY created_at DESC LIMIT 300").all<{ status: string; data_json: string }>();
  // The admin desk lists the newest first by reversing, so send them oldest first.
  return { enquiries: results.reverse().map((row) => ({ ...JSON.parse(row.data_json), status: row.status })) };
}

export async function adminSetEnquiry({ db }: Ctx, id: string, body: Record<string, any>) {
  if (!["new", "noted", "closed"].includes(body.status)) throw new HttpError(400, "BAD_STATUS", "Unknown status.");
  await db.prepare("UPDATE enquiries SET status = ? WHERE id = ?").bind(body.status, id).run();
  return {};
}

export async function adminClearEnquiries({ db }: Ctx) {
  await db.prepare("DELETE FROM enquiries").run();
  return {};
}
