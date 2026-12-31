import {
  PLACEHOLDER_IMAGE,
  SEED,
  getSeed,
  type Availability,
  type Category,
  type ImageKind,
  type Product,
} from "../data/catalog";
import { call } from "./api";
import type { AuthMode } from "./auth";

export interface Enquiry {
  id: string;
  createdAt: string;
  productId: string;
  productName: string;
  sku: string;
  listedInr: number;
  catalogueInr: number;
  usdDisplay: number;
  rate: number;
  username: string;
  contactMethod: "discord" | "whatsapp" | "email";
  contact: string;
  quantity: number;
  window: string;
  note: string;
  status: "new" | "noted" | "closed";
}

interface Override {
  name?: string;
  officialName?: string;
  category?: Category;
  priceInr?: number;
  imageDataUrl?: string;
  imageKind?: ImageKind;
  availability?: Availability;
  permanentInr?: number | null;
  permanentAvailability?: Availability;
  description?: string;
  featured?: boolean;
  rarity?: string;
  itemType?: string;
}

/** Everything the admin has changed from the starting catalogue. The server shares this with every visitor. */
export interface CatalogueEdits {
  overrides: Record<string, Override>;
  removed: string[];
  custom: Product[];
}

export interface ShopSettings {
  /** Payment QR shown to customers. */
  qrImage: string;
  discordUrl: string;
  /** Shown to customers as a way to email their enquiry. */
  deskEmail?: string;
}

interface Persisted extends CatalogueEdits {
  enquiries: Enquiry[];
  deskEmail: string;
}

const KEY = "bloxxy-shop-v1";

const EMPTY: Persisted = {
  overrides: {},
  removed: [],
  custom: [],
  enquiries: [],
  deskEmail: "",
};

function read(): Persisted {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Persisted;
    return {
      overrides: parsed.overrides ?? {},
      removed: parsed.removed ?? [],
      custom: parsed.custom ?? [],
      enquiries: parsed.enquiries ?? [],
      deskEmail: parsed.deskEmail ?? "",
    };
  } catch {
    return EMPTY;
  }
}

function write(data: Persisted) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch {
    /* quota or private mode — desk still works for this session */
  }
}

/** The starting catalogue with the admin's edits applied. */
export function applyCatalogue(saved: CatalogueEdits): Product[] {
  const removed = new Set(saved.removed);
  const products = SEED.filter((item) => !removed.has(item.id)).map((seed) => {
    const over = saved.overrides[seed.id];
    if (!over) return { ...seed };
    return {
      ...seed,
      name: over.name ?? seed.name,
      officialName: over.officialName ?? seed.officialName,
      category: over.category ?? seed.category,
      priceInr: over.priceInr ?? seed.priceInr,
      catalogueInr: seed.catalogueInr,
      image: over.imageDataUrl || seed.image,
      imageKind: over.imageDataUrl ? "upload" : seed.imageKind,
      availability: over.availability ?? seed.availability,
      permanentInr: over.permanentInr !== undefined ? over.permanentInr : seed.permanentInr,
      permanentAvailability: over.permanentAvailability ?? seed.permanentAvailability,
      description: over.description ?? seed.description,
      featured: over.featured ?? seed.featured,
      rarity: over.rarity ?? seed.rarity,
      itemType: over.itemType ?? seed.itemType,
    };
  });
  return [...products, ...saved.custom].sort((a, b) => a.order - b.order);
}

export function loadDesk(): { products: Product[]; enquiries: Enquiry[]; deskEmail: string } {
  const saved = read();
  return { products: applyCatalogue(saved), enquiries: saved.enquiries, deskEmail: saved.deskEmail };
}

/** A picture the admin added: inline in the preview, an address on the live site. */
const isUpload = (image: string) => /^(data:|\/api\/images\/)/.test(image);

export function extractCatalogue(products: Product[]): CatalogueEdits {
  const seedIds = new Set(SEED.map((item) => item.id));
  const present = new Set(products.filter((item) => seedIds.has(item.id)).map((item) => item.id));
  const removed = SEED.map((item) => item.id).filter((id) => !present.has(id));
  const overrides: Record<string, Override> = {};

  for (const product of products) {
    if (!seedIds.has(product.id)) continue;
    const seed = getSeed(product.id);
    if (!seed) continue;
    const over: Override = {};
    if (product.name !== seed.name) over.name = product.name;
    if (product.officialName !== seed.officialName) over.officialName = product.officialName;
    if (product.category !== seed.category) over.category = product.category;
    if (product.priceInr !== seed.priceInr) over.priceInr = product.priceInr;
    if (product.imageKind === "upload" && isUpload(product.image)) {
      over.imageDataUrl = product.image;
      over.imageKind = "upload";
    }
    if (product.availability !== seed.availability) over.availability = product.availability;
    if (product.permanentInr !== seed.permanentInr) over.permanentInr = product.permanentInr;
    if (product.permanentAvailability !== seed.permanentAvailability) over.permanentAvailability = product.permanentAvailability;
    if (product.description !== seed.description) over.description = product.description;
    if (product.featured !== seed.featured) over.featured = product.featured;
    if (product.rarity !== seed.rarity) over.rarity = product.rarity;
    if (product.itemType !== seed.itemType) over.itemType = product.itemType;
    if (Object.keys(over).length) overrides[product.id] = over;
  }

  const custom = products
    .filter((item) => !seedIds.has(item.id))
    .map((item) => ({
      ...item,
      image: isUpload(item.image) || item.image === PLACEHOLDER_IMAGE ? item.image : PLACEHOLDER_IMAGE,
    }));

  return { overrides, removed, custom };
}

export function saveDesk(products: Product[], enquiries: Enquiry[], deskEmail: string) {
  write({ ...extractCatalogue(products), enquiries, deskEmail });
}

/* -------------------------------------------------------------- settings -- */

// Drop the shop's QR into src/assets as payment-qr.png (or .jpg / .webp) to build it into the site.
const bundledQr =
  Object.values(import.meta.glob<string>("../assets/payment-qr.{png,jpg,jpeg,webp}", { eager: true, import: "default" }))[0] ?? "";

/** Used unless the admin saves a different invite in Settings. */
const DEFAULT_DISCORD = "https://discord.gg/QShSMWBw";

const SETTINGS_KEY = "bloxxy-settings-v1";

/** Settings as customers should see them. */
export const effectiveSettings = (saved: Partial<ShopSettings>): ShopSettings => ({
  qrImage: saved.qrImage || bundledQr,
  discordUrl: saved.discordUrl || DEFAULT_DISCORD,
  deskEmail: saved.deskEmail ?? "",
});

export function loadLocalSettings(): ShopSettings {
  try {
    return effectiveSettings(JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}"));
  } catch {
    return effectiveSettings({});
  }
}

/** The shared shop: the live catalogue and settings every visitor gets. */
export async function fetchShop(): Promise<{ products: Product[]; settings: ShopSettings }> {
  const data = await call<{ catalogue: CatalogueEdits; settings: ShopSettings }>("/shop");
  return { products: applyCatalogue(data.catalogue), settings: effectiveSettings(data.settings) };
}

export const publishCatalogue = (products: Product[]) =>
  call("/admin/shop", { method: "PUT", body: JSON.stringify({ catalogue: extractCatalogue(products) }), timeoutMs: 30000 });

export async function saveSettings(mode: AuthMode, settings: ShopSettings): Promise<void> {
  const stored = { ...settings, qrImage: settings.qrImage === bundledQr ? "" : settings.qrImage };
  if (mode === "server") {
    await call("/admin/shop", { method: "PUT", body: JSON.stringify({ settings: stored }), timeoutMs: 30000 });
  } else {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(stored));
  }
}

/** Stores a picture on the server and returns its address. The preview keeps it inline. */
export async function uploadPicture(mode: AuthMode, dataUrl: string): Promise<string> {
  if (mode !== "server") return dataUrl;
  const { url } = await call<{ url: string }>("/admin/images", { method: "POST", body: dataUrl, headers: { "Content-Type": "text/plain" }, timeoutMs: 30000 });
  return url;
}

/* ------------------------------------------------------------- enquiries -- */

export async function sendEnquiry(mode: AuthMode, enquiry: Enquiry): Promise<Enquiry> {
  if (mode !== "server") return enquiry;
  return (await call<{ enquiry: Enquiry }>("/enquiries", { method: "POST", body: JSON.stringify(enquiry) })).enquiry;
}

export const fetchEnquiries = async () => (await call<{ enquiries: Enquiry[] }>("/admin/enquiries")).enquiries;

/** Saves the admin's change: one status, or clearing the whole list. */
export async function saveEnquiries(before: Enquiry[], after: Enquiry[]): Promise<void> {
  if (after.length === 0) {
    await call("/admin/enquiries", { method: "DELETE" });
    return;
  }
  for (const item of after) {
    if (before.find((old) => old.id === item.id)?.status === item.status) continue;
    await call(`/admin/enquiries/${encodeURIComponent(item.id)}`, { method: "PATCH", body: JSON.stringify({ status: item.status }) });
  }
}

/** Reads the QR at a size that stays sharp enough to scan. */
export function fileToQr(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, 1000 / Math.max(img.width, img.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext("2d");
      if (!ctx) return reject(new Error("Could not read that image."));
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      resolve(canvas.toDataURL("image/jpeg", 0.92));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("That file is not a readable image."));
    };
    img.src = url;
  });
}

export function fileToIcon(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Could not read that file."));
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const size = 320;
        const canvas = document.createElement("canvas");
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("Canvas unavailable."));
          return;
        }
        ctx.clearRect(0, 0, size, size);
        const scale = Math.min(size / img.width, size / img.height);
        const w = img.width * scale;
        const h = img.height * scale;
        ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
        const webp = canvas.toDataURL("image/webp", 0.84);
        resolve(webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/png"));
      };
      img.onerror = () => reject(new Error("That file is not a readable image."));
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}
