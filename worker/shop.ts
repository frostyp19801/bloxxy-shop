/** Live catalogue, settings, uploaded pictures and cart pricing. */
import { CATALOG, MAX_QTY_PER_LINE, type Item } from "./catalog";
import { HttpError, iso, sha256, type Ctx } from "./util";

const PERM = ":perm";
const PLATFORM_FEE_PERCENT = 10;
const MAX_ORDER_PAISE = 200_000 * 100;
const CATEGORIES = ["fruit", "special", "gamepass", "box"];
const STOCK = ["in_stock", "low_stock", "limited", "out_of_stock"];
const UPLOADED = /^\/api\/images\/[a-f0-9]{64}$/;
const DISCORD = /^https:\/\/(www\.)?(discord\.gg|discord\.com\/invite)\/[A-Za-z0-9-]+\/?$/;
/** Characters of base64, about 750 KB of picture. The website shrinks pictures well below this. */
const MAX_IMAGE_TEXT = 1_000_000;

interface Edits {
  overrides: Record<string, Partial<Item>>;
  removed: string[];
  custom: (Item & { id: string })[];
}

async function readState<T>(db: D1Database, key: string): Promise<T | null> {
  const row = await db.prepare("SELECT value FROM shop_state WHERE key = ?").bind(key).first<{ value: string }>();
  return row ? (JSON.parse(row.value) as T) : null;
}

async function writeState(db: D1Database, key: string, value: unknown) {
  const text = JSON.stringify(value);
  if (text.length > 900_000) throw new HttpError(413, "TOO_LARGE", "The catalogue is too large to save.");
  await db
    .prepare(
      `INSERT INTO shop_state (key, value, updated_at) VALUES (?1, ?2, ?3)
       ON CONFLICT(key) DO UPDATE SET value = ?2, updated_at = ?3`,
    )
    .bind(key, text, iso())
    .run();
}

const readEdits = async (db: D1Database): Promise<Edits> =>
  (await readState<Edits>(db, "catalogue")) ?? { overrides: {}, removed: [], custom: [] };

export async function getShop({ db }: Ctx) {
  const [catalogue, settings] = await Promise.all([readEdits(db), readState<object>(db, "settings")]);
  return { catalogue, settings: { qrImage: "", discordUrl: "", deskEmail: "", ...settings } };
}

const isObject = (value: unknown): value is Record<string, any> => Boolean(value) && typeof value === "object" && !Array.isArray(value);
const bad = (message: string) => new HttpError(400, "BAD_CATALOGUE", message);

function checkProduct(product: unknown, label: string) {
  if (!isObject(product)) throw bad(`${label}: invalid entry.`);
  for (const field of ["priceInr", "permanentInr"]) {
    const value = product[field];
    if (value === undefined || (field === "permanentInr" && value === null)) continue;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1_000_000) {
      throw bad(`${label}: ${field} must be a rupee amount.`);
    }
  }
  for (const field of ["availability", "permanentAvailability"]) {
    if (product[field] !== undefined && !STOCK.includes(product[field])) throw bad(`${label}: unknown stock status.`);
  }
  if (product.category !== undefined && !CATEGORIES.includes(product.category)) throw bad(`${label}: unknown category.`);
  for (const field of ["image", "imageDataUrl"]) {
    const image = product[field];
    // Pictures are uploaded separately; only the built-in placeholder is stored inline.
    if (image !== undefined && !UPLOADED.test(image) && !String(image).startsWith("data:image/svg+xml;utf8,")) {
      throw bad(`${label}: upload the picture first.`);
    }
  }
}

export async function putShop({ db }: Ctx, body: Record<string, any>) {
  if (body.catalogue !== undefined) {
    const input = body.catalogue;
    if (!isObject(input) || !isObject(input.overrides) || !Array.isArray(input.removed) || !Array.isArray(input.custom)) {
      throw bad("Malformed catalogue.");
    }
    for (const [id, over] of Object.entries(input.overrides)) checkProduct(over, id);
    for (const item of input.custom) {
      checkProduct(item, "Custom product");
      if (!/^custom-[a-z0-9-]+$/.test(String(item.id)) || !item.name || typeof item.priceInr !== "number") {
        throw bad("Custom products need an id, a name and a price.");
      }
    }
    await writeState(db, "catalogue", { overrides: input.overrides, removed: input.removed.map(String), custom: input.custom });
  }
  if (body.settings !== undefined) {
    const qrImage = String(body.settings?.qrImage ?? "");
    const discordUrl = String(body.settings?.discordUrl ?? "").trim();
    const deskEmail = String(body.settings?.deskEmail ?? "").trim().slice(0, 160);
    if (qrImage && !UPLOADED.test(qrImage)) throw new HttpError(400, "BAD_QR", "Upload the payment QR as a PNG, JPG or WebP image.");
    if (discordUrl && !DISCORD.test(discordUrl)) {
      throw new HttpError(400, "BAD_DISCORD", "Use a Discord invite link, like https://discord.gg/yourserver");
    }
    await writeState(db, "settings", { qrImage, discordUrl, deskEmail });
  }
  return {};
}

/** Which kind of picture it really is, from its first bytes. */
function imageType(data: string): string | null {
  if (data.startsWith("iVBORw0KGgo")) return "image/png";
  if (data.startsWith("/9j/")) return "image/jpeg";
  if (data.startsWith("UklGR") && atob(data.slice(0, 16)).slice(8) === "WEBP") return "image/webp";
  return null;
}

/**
 * Pictures arrive and are stored as base64 text: D1 is far slower with raw
 * binary, too slow for the free plan's computing time.
 */
export async function uploadImage({ db, req }: Ctx) {
  const text = await req.text();
  if (text.length > MAX_IMAGE_TEXT) throw new HttpError(413, "TOO_LARGE", "That picture is too large.");
  const data = text.slice(text.indexOf(",") + 1);
  const type = /^[A-Za-z0-9+/]{32,}={0,2}$/.test(data) ? imageType(data) : null;
  if (!type) throw new HttpError(400, "BAD_IMAGE", "Use a PNG, JPG or WebP picture.");
  const id = await sha256(data);
  await db.prepare("INSERT INTO shop_images (id, type, data, created_at) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO NOTHING").bind(id, type, data, iso()).run();
  return { url: `/api/images/${id}` };
}

export async function serveImage({ db }: Ctx, id: string): Promise<Response> {
  const row = await db.prepare("SELECT type, data FROM shop_images WHERE id = ?").bind(id).first<{ type: string; data: string }>();
  if (!row) throw new HttpError(404, "NOT_FOUND", "No such picture.");
  return new Response(Uint8Array.from(atob(row.data), (c) => c.charCodeAt(0)), {
    // The address is a fingerprint of the picture, so browsers can keep it for good.
    headers: { "content-type": row.type, "cache-control": "public, max-age=31536000, immutable", "x-content-type-options": "nosniff" },
  });
}

/** Price a cart from ids and quantities alone. Amounts sent by a browser are never read. */
export async function priceCart(db: D1Database, rawItems: unknown) {
  if (!Array.isArray(rawItems) || rawItems.length === 0) throw new HttpError(400, "EMPTY_CART", "Your cart is empty.");
  if (rawItems.length > 80) throw new HttpError(400, "CART_TOO_LARGE", "Too many items in one order.");

  const { overrides, removed, custom } = await readEdits(db);
  const seen = new Set<string>();
  const lines = [];
  let subtotalPaise = 0;

  for (const raw of rawItems) {
    const id = String(raw?.id ?? "");
    const qty = Number(raw?.qty);
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY_PER_LINE || seen.has(id)) {
      throw new HttpError(400, "BAD_LINE_ITEM", "Check the quantities in your cart.");
    }
    seen.add(id);
    const permanent = id.endsWith(PERM);
    const base = permanent ? id.slice(0, -PERM.length) : id;
    const product: Item | undefined =
      Object.hasOwn(CATALOG, base) && !removed.includes(base)
        ? { availability: "in_stock", ...CATALOG[base], ...overrides[base] }
        : custom.find((item) => item.id === base);
    if (!product || (permanent && (product.category !== "fruit" || product.permanentInr === undefined))) {
      throw new HttpError(400, "UNKNOWN_PRODUCT", "An item in your cart is no longer sold. Remove it to continue.");
    }
    const name = permanent ? `${product.name} (Permanent)` : product.name;
    const price = permanent ? product.permanentInr : product.priceInr;
    const stock = permanent ? product.permanentAvailability : product.availability;
    if (stock === "out_of_stock" || !price || price <= 0) {
      throw new HttpError(409, "OUT_OF_STOCK", `${name} is out of stock. Remove it to continue.`);
    }
    const unitPaise = Math.round(price * 100);
    subtotalPaise += unitPaise * qty;
    lines.push({
      id,
      name,
      qty,
      unitInr: unitPaise / 100,
      lineInr: (unitPaise * qty) / 100,
      delivery: permanent ? "permanent" : ["gamepass", "box"].includes(product.category) ? "username" : "ticket",
    });
  }

  const feePaise = Math.round((subtotalPaise * PLATFORM_FEE_PERCENT) / 100);
  const amountPaise = subtotalPaise + feePaise;
  if (amountPaise > MAX_ORDER_PAISE) {
    throw new HttpError(400, "AMOUNT_TOO_LARGE", "This order is too large to place online. Please contact the shop.");
  }
  return { lines, subtotalPaise, feePaise, amountPaise };
}
