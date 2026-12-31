import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import {
  AVAILABILITY_LABEL,
  CATEGORY_LABEL,
  PLACEHOLDER_IMAGE,
  SEED,
  getSeed,
  hasPermanent,
  permanentPriced,
  nextCustomSku,
  type Availability,
  type Category,
  type Product,
} from "../data/catalog";
import { formatInr, formatUsd, inrToUsd, type RateInfo } from "../lib/money";
import type { AuthMode } from "../lib/auth";
import { fileToIcon, fileToQr, saveSettings, uploadPicture, type Enquiry, type ShopSettings } from "../lib/store";
import { AdminOrders } from "./AdminOrders";
import { AvailabilityPill, ProductImage } from "./bits";

const AVAILABILITIES: Availability[] = ["in_stock", "low_stock", "limited", "out_of_stock"];

export function AdminDesk({
  products,
  enquiries,
  rate,
  deskEmail,
  focusId,
  mode,
  settings,
  onSettings,
  onOrdersChanged,
  onDeskEmail,
  onProducts,
  onEnquiries,
  onClose,
  onToast,
}: {
  products: Product[];
  enquiries: Enquiry[];
  rate: RateInfo;
  deskEmail: string;
  focusId?: string | null;
  mode: AuthMode;
  settings: ShopSettings;
  onSettings: (next: ShopSettings) => void;
  onOrdersChanged: () => void;
  onDeskEmail: (value: string) => void;
  onProducts: (next: Product[]) => void;
  onEnquiries: (next: Enquiry[]) => void;
  onClose: () => void;
  onToast: (message: string) => void;
}) {
  const [tab, setTab] = useState<"orders" | "inventory" | "enquiries" | "settings">(focusId ? "inventory" : "orders");
  const [query, setQuery] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(focusId ?? products[0]?.id ?? null);
  const [adding, setAdding] = useState(false);

  const selected = products.find((item) => item.id === selectedId) ?? null;
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products;
    return products.filter((item) =>
      [item.name, item.sku, item.officialName, item.category].join(" ").toLowerCase().includes(q),
    );
  }, [products, query]);

  function patch(id: string, partial: Partial<Product>) {
    onProducts(
      products.map((item) => {
        if (item.id !== id) return item;
        const seed = getSeed(id);
        return {
          ...item,
          ...partial,
          catalogueInr: seed ? seed.catalogueInr : item.catalogueInr,
        };
      }),
    );
  }

  async function onUpload(id: string, file: File | undefined) {
    if (!file) return;
    try {
      const image = await uploadPicture(mode, await fileToIcon(file));
      patch(id, { image, imageKind: "upload" });
      onToast("Artwork replaced.");
    } catch (error) {
      onToast(error instanceof Error ? error.message : "Upload failed.");
    }
  }

  function restoreIcon(product: Product) {
    const seed = getSeed(product.id);
    if (!seed) {
      patch(product.id, { image: PLACEHOLDER_IMAGE, imageKind: "placeholder" });
      return;
    }
    patch(product.id, { image: seed.image, imageKind: "verified" });
    onToast("Verified in-game icon restored.");
  }

  function remove(product: Product) {
    const ok = window.confirm(`Remove ${product.name} from the catalogue?`);
    if (!ok) return;
    const next = products.filter((item) => item.id !== product.id);
    onProducts(next);
    setSelectedId(next[0]?.id ?? null);
    onToast(`${product.name} removed.`);
  }

  function resetListings() {
    const ok = window.confirm("Restore the original listings, prices, and icons? Custom items will be removed.");
    if (!ok) return;
    onProducts(SEED.map((item) => ({ ...item })));
    setSelectedId(SEED[0]?.id ?? null);
    onToast("Catalogue restored to the original INR inventory.");
  }

  function downloadSheet() {
    const header = ["sku", "name", "category", "catalogue_inr", "listed_inr", "usd_display", "availability", "featured"];
    const rows = products.map((item) =>
      [
        item.sku,
        item.name,
        item.category,
        item.catalogueInr,
        item.priceInr,
        inrToUsd(item.priceInr, rate.usdPerInr).toFixed(2),
        item.availability,
        item.featured ? "yes" : "no",
      ].join(","),
    );
    const blob = new Blob([[header.join(","), ...rows].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "bloxxy-price-sheet.csv";
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="overlay-in fixed inset-0 z-40 overflow-y-auto bg-[#07060c]/95 backdrop-blur-md">
      <div className="panel-in mx-auto max-w-7xl px-4 py-5 sm:px-6">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-desk text-[10px] uppercase tracking-[0.28em] text-cyan-300">Admin desk</p>
            <h2 className="font-display text-3xl font-bold">Manage your shop</h2>
            <p className="mt-1 max-w-xl text-sm text-zinc-400">
              Check payments, update order status, and change stock and prices.
              {mode === "server" ? " Changes go live for every customer." : " Preview: changes stay in this browser until the shop server is running."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-white/15 px-4 py-2 text-sm text-zinc-200 hover:border-cyan-300/50"
          >
            Back to shop
          </button>
        </div>

        <div className="mb-5 flex flex-wrap gap-2">
          {(
            [
              ["orders", "Orders"],
              ["inventory", "Stock and prices"],
              ["enquiries", `Enquiries (${enquiries.length})`],
              ["settings", "Settings"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`rounded-full px-4 py-2 text-sm ${
                tab === id ? "bg-cyan-300 text-black" : "border border-white/10 text-zinc-300"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === "orders" && <AdminOrders mode={mode} onToast={onToast} onChanged={onOrdersChanged} />}

        {tab === "inventory" && (
          <div className="grid gap-4 lg:grid-cols-[400px_1fr]">
            <div className="hud-card rounded-3xl p-3">
              <div className="mb-3 flex gap-2">
                <input
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Find a listing"
                  className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setAdding(true)}
                  className="shrink-0 rounded-xl bg-violet-500 px-3 py-2 text-sm font-semibold text-white"
                >
                  Add
                </button>
              </div>
              <div className="max-h-[68vh] space-y-1 overflow-y-auto pr-1">
                {filtered.map((item) => (
                  <div key={item.id} className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedId(item.id)}
                    className={`flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-2 py-2 text-left ${
                      selectedId === item.id ? "bg-cyan-400/10 ring-1 ring-cyan-300/40" : "hover:bg-white/5"
                    }`}
                  >
                    <span className="icon-well h-12 w-12 shrink-0 rounded-xl p-1">
                      <ProductImage src={item.image} alt="" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-white">{item.name}</span>
                      <span className="font-desk text-[11px] text-zinc-500">
                        {item.sku} · {formatInr(item.priceInr)}
                      </span>
                    </span>
                  </button>
                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <StockSwitch
                      label={hasPermanent(item) ? "Physical" : "In stock"}
                      name={item.name}
                      on={item.availability !== "out_of_stock"}
                      onChange={(on) => patch(item.id, { availability: on ? "in_stock" : "out_of_stock" })}
                    />
                    {hasPermanent(item) && (
                      <StockSwitch
                        label="Permanent"
                        name={item.name}
                        on={permanentPriced(item) && item.permanentAvailability !== "out_of_stock"}
                        disabled={!permanentPriced(item)}
                        onChange={(on) => patch(item.id, { permanentAvailability: on ? "in_stock" : "out_of_stock" })}
                      />
                    )}
                  </div>
                  </div>
                ))}
                {filtered.length === 0 && <p className="px-2 py-6 text-sm text-zinc-500">No listings match.</p>}
              </div>
            </div>

            <div className="hud-card rounded-3xl p-5">
              {selected ? (
                <Editor
                  product={selected}
                  rate={rate}
                  onPatch={(partial) => patch(selected.id, partial)}
                  onUpload={(file) => onUpload(selected.id, file)}
                  onRestore={() => restoreIcon(selected)}
                  onRemove={() => remove(selected)}
                />
              ) : (
                <p className="text-zinc-400">No listing selected. Add one to start a new card.</p>
              )}
            </div>
          </div>
        )}

        {tab === "enquiries" && (
          <div className="space-y-3">
            {enquiries.length === 0 && (
              <div className="hud-card rounded-3xl p-8 text-zinc-400">No enquiries yet.</div>
            )}
            {enquiries
              .slice()
              .reverse()
              .map((enquiry) => (
                <article key={enquiry.id} className="hud-card rounded-3xl p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-desk text-[11px] text-cyan-200">{enquiry.id}</p>
                      <h3 className="font-display text-xl font-bold">{enquiry.productName}</h3>
                      <p className="text-sm text-zinc-400">
                        {enquiry.username} · {enquiry.contactMethod} {enquiry.contact}
                      </p>
                    </div>
                    <select
                      value={enquiry.status}
                      onChange={(e) =>
                        onEnquiries(
                          enquiries.map((item) =>
                            item.id === enquiry.id ? { ...item, status: e.target.value as Enquiry["status"] } : item,
                          ),
                        )
                      }
                      className="rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm"
                    >
                      <option value="new">New</option>
                      <option value="noted">Noted</option>
                      <option value="closed">Closed</option>
                    </select>
                  </div>
                  <p className="mt-3 text-sm text-zinc-300">
                    Qty {enquiry.quantity} · {enquiry.window} · listed {formatInr(enquiry.listedInr)} · display{" "}
                    {formatUsd(enquiry.usdDisplay)}
                  </p>
                  {enquiry.note && <p className="mt-2 text-sm text-zinc-400">{enquiry.note}</p>}
                  <p className="mt-2 font-desk text-[11px] text-zinc-500">{new Date(enquiry.createdAt).toLocaleString()}</p>
                </article>
              ))}
            {enquiries.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (window.confirm("Delete every enquiry?")) onEnquiries([]);
                }}
                className="text-sm text-rose-300"
              >
                Clear enquiries
              </button>
            )}
          </div>
        )}

        {tab === "settings" && (
          <div className="hud-card max-w-2xl space-y-4 rounded-3xl p-5">
            <PaymentSettings settings={settings} mode={mode} onSaved={onSettings} onToast={onToast} />
            <label className="block text-sm">
              <span className="mb-1 block text-zinc-400">Desk email for enquiry drafts</span>
              <input
                value={deskEmail}
                onChange={(e) => onDeskEmail(e.target.value)}
                onBlur={() => {
                  if (mode !== "server" || deskEmail === settings.deskEmail) return;
                  const next = { ...settings, deskEmail };
                  saveSettings(mode, next)
                    .then(() => {
                      onSettings(next);
                      onToast("Desk email saved.");
                    })
                    .catch((err) => onToast(err instanceof Error ? err.message : "Could not save."));
                }}
                placeholder="optional@desk.mail"
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5"
              />
            </label>
            <p className="text-sm text-zinc-400">
              Live rate {rate.live ? "synced" : "fallback"}: 1 INR = {rate.usdPerInr.toFixed(6)} USD. {rate.source}.{" "}
              {rate.asOf}. This number is display-only.
            </p>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={downloadSheet} className="rounded-xl border border-cyan-300/40 px-4 py-2 text-sm">
                Download price sheet
              </button>
              <button type="button" onClick={resetListings} className="rounded-xl border border-rose-300/40 px-4 py-2 text-sm text-rose-100">
                Restore original inventory
              </button>
            </div>
          </div>
        )}
      </div>

      {adding && (
        <AddProduct
          mode={mode}
          products={products}
          onClose={() => setAdding(false)}
          onCreate={(product) => {
            onProducts([...products, product]);
            setSelectedId(product.id);
            setAdding(false);
            setTab("inventory");
            onToast(`${product.name} added as its own card.`);
          }}
        />
      )}
    </div>
  );
}

function Editor({
  product,
  rate,
  onPatch,
  onUpload,
  onRestore,
  onRemove,
}: {
  product: Product;
  rate: RateInfo;
  onPatch: (partial: Partial<Product>) => void;
  onUpload: (file: File | undefined) => void;
  onRestore: () => void;
  onRemove: () => void;
}) {
  const seed = getSeed(product.id);
  return (
    <div className="grid gap-5 md:grid-cols-[220px_1fr]">
      <div>
        <div className="icon-well flex h-52 items-center justify-center rounded-2xl border border-white/10 p-4">
          <ProductImage src={product.image} alt={product.name} />
        </div>
        <p className="mt-2 text-center font-desk text-[10px] uppercase tracking-[0.18em] text-zinc-500">
          {product.imageKind === "verified" ? "Verified icon" : product.imageKind === "upload" ? "Uploaded" : "Placeholder"}
        </p>
        <label className="mt-3 block cursor-pointer rounded-xl border border-dashed border-cyan-300/40 px-3 py-2 text-center text-sm text-cyan-50">
          Upload / replace image
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="sr-only"
            onChange={(e) => onUpload(e.target.files?.[0])}
          />
        </label>
        <button type="button" onClick={onRestore} className="mt-2 w-full text-xs text-zinc-400 underline">
          {seed ? "Restore verified icon" : "Clear to placeholder"}
        </button>
      </div>
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <AvailabilityPill value={product.availability} />
          <span className="font-desk text-xs text-zinc-500">{product.sku}</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Product name">
            <input
              value={product.name}
              onChange={(e) => onPatch({ name: e.target.value })}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2"
            />
          </Field>
          <Field label="In-game identity">
            <input
              value={product.officialName}
              onChange={(e) => onPatch({ officialName: e.target.value })}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2"
            />
          </Field>
          <Field label={hasPermanent(product) ? "Physical price (INR)" : "Price (INR)"}>
            <input
              type="number"
              min={0}
              step="1"
              value={product.priceInr}
              onChange={(e) => {
                const next = Number(e.target.value);
                if (Number.isFinite(next) && next >= 0) onPatch({ priceInr: next });
              }}
              className="price-num w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2"
            />
          </Field>
          <Field label="Original catalogue INR (locked)">
            <input
              value={formatInr(product.catalogueInr)}
              readOnly
              className="price-num w-full rounded-xl border border-white/10 bg-white/5 px-3 py-2 text-zinc-400"
            />
          </Field>
          <Field label="Category">
            <select
              value={product.category}
              onChange={(e) => onPatch({ category: e.target.value as Category })}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2"
            >
              {Object.entries(CATEGORY_LABEL).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
            </select>
          </Field>
          <Field label={hasPermanent(product) ? "Physical stock" : "Stock"}>
            <select
              value={product.availability}
              onChange={(e) => onPatch({ availability: e.target.value as Availability })}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2"
            >
              {AVAILABILITIES.map((value) => (
                <option key={value} value={value}>
                  {AVAILABILITY_LABEL[value]}
                </option>
              ))}
            </select>
          </Field>
          {product.category === "fruit" && (
            <>
              <Field label="Permanent price (INR)">
                <input
                  type="number"
                  min={0}
                  step="1"
                  value={product.permanentInr ?? ""}
                  placeholder="No price: cannot be sold"
                  onChange={(e) => onPatch({ permanentInr: e.target.value === "" ? null : Math.max(0, Number(e.target.value)) })}
                  className="price-num w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2"
                />
              </Field>
              <Field label="Permanent stock">
                <select
                  value={permanentPriced(product) ? (product.permanentAvailability ?? "in_stock") : "out_of_stock"}
                  disabled={!permanentPriced(product)}
                  onChange={(e) => onPatch({ permanentAvailability: e.target.value as Availability })}
                  className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 disabled:opacity-60"
                >
                  {AVAILABILITIES.map((value) => (
                    <option key={value} value={value}>
                      {AVAILABILITY_LABEL[value]}
                    </option>
                  ))}
                </select>
              </Field>
            </>
          )}
          <Field label="Rarity">
            <input
              value={product.rarity}
              onChange={(e) => onPatch({ rarity: e.target.value })}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2"
            />
          </Field>
          <Field label="Type">
            <input
              value={product.itemType}
              onChange={(e) => onPatch({ itemType: e.target.value })}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2"
            />
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm text-zinc-200">
          <input
            type="checkbox"
            checked={product.featured}
            onChange={(e) => onPatch({ featured: e.target.checked })}
          />
          Featured product
        </label>
        <Field label="Description">
          <textarea
            value={product.description}
            onChange={(e) => onPatch({ description: e.target.value })}
            rows={4}
            className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2"
          />
        </Field>
        <p className="text-xs text-zinc-500">
          USD display at the current rate: {formatUsd(inrToUsd(product.priceInr, rate.usdPerInr))}. Editing the listed
          INR does not change the locked catalogue figure{seed ? ` of ${formatInr(seed.catalogueInr)}` : ""}.
        </p>
        <button type="button" onClick={onRemove} className="text-sm text-rose-300">
          Remove product
        </button>
      </div>
    </div>
  );
}

function StockSwitch({ label, name, on, disabled, onChange }: { label: string; name: string; on: boolean; disabled?: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={`${name}: ${label}`}
      disabled={disabled}
      title={disabled ? "Set a permanent price first" : on ? "In stock. Click to mark out of stock" : "Out of stock. Click to mark in stock"}
      onClick={() => onChange(!on)}
      className="flex items-center gap-2 rounded-lg px-1 py-0.5 text-xs text-zinc-300 disabled:cursor-not-allowed disabled:opacity-50"
    >
      {label}
      <span className={`flex h-5 w-9 items-center rounded-full p-0.5 transition-colors ${on ? "bg-emerald-400" : "bg-zinc-600"}`}>
        <span className={`h-4 w-4 rounded-full bg-white transition-transform ${on ? "translate-x-4" : ""}`} />
      </span>
    </button>
  );
}

function PaymentSettings({ settings, mode, onSaved, onToast }: { settings: ShopSettings; mode: AuthMode; onSaved: (next: ShopSettings) => void; onToast: (message: string) => void }) {
  const [discord, setDiscord] = useState(settings.discordUrl);
  const [error, setError] = useState("");

  async function save(next: ShopSettings, message: string) {
    setError("");
    try {
      await saveSettings(mode, next);
      onSaved(next);
      onToast(message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save.");
    }
  }

  return (
    <div className="space-y-4 border-b border-white/10 pb-5">
      <div className="grid gap-4 sm:grid-cols-[160px_1fr]">
        {settings.qrImage ? (
          <img src={settings.qrImage} alt="Current payment QR code" className="w-full rounded-xl bg-white p-2" />
        ) : (
          <div className="flex h-40 items-center justify-center rounded-xl border border-dashed border-amber-300/50 p-3 text-center text-sm text-amber-100">No QR yet</div>
        )}
        <div className="text-sm">
          <h3 className="font-display text-lg font-bold">Payment QR</h3>
          <p className="mt-1 text-zinc-300">Customers scan this to pay. Checkout stays paused until it is added. Scan it with your own phone after uploading to check it opens your account.</p>
          <label className="mt-3 inline-block cursor-pointer rounded-xl border border-cyan-300/40 px-4 py-2 text-cyan-50">
            {settings.qrImage ? "Replace QR" : "Upload QR"}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={async (e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (!file) return;
                try {
                  await save({ ...settings, qrImage: await uploadPicture(mode, await fileToQr(file)) }, "Payment QR saved.");
                } catch (err) {
                  setError(err instanceof Error ? err.message : "Could not read that image.");
                }
              }}
            />
          </label>
        </div>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const url = discord.trim();
          if (url && !/^https:\/\/(www\.)?(discord\.gg|discord\.com\/invite)\/[A-Za-z0-9-]+\/?$/.test(url)) {
            setError("Use a Discord invite link, like https://discord.gg/yourserver");
            return;
          }
          void save({ ...settings, discordUrl: url }, "Discord link saved.");
        }}
      >
        <Field label="Discord invite link">
          <span className="flex gap-2">
            <input value={discord} onChange={(e) => setDiscord(e.target.value)} placeholder="https://discord.gg/yourserver" className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5" />
            <button type="submit" className="rounded-xl bg-cyan-300 px-4 text-sm font-semibold text-black">Save</button>
          </span>
        </Field>
      </form>
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
    </div>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block text-zinc-400">{label}</span>
      {children}
    </label>
  );
}

function AddProduct({
  mode,
  products,
  onClose,
  onCreate,
}: {
  mode: AuthMode;
  products: Product[];
  onClose: () => void;
  onCreate: (product: Product) => void;
}) {
  const [name, setName] = useState("");
  const [officialName, setOfficialName] = useState("");
  const [category, setCategory] = useState<Category>("fruit");
  const [price, setPrice] = useState(100);
  const [availability, setAvailability] = useState<Availability>("in_stock");
  const [description, setDescription] = useState("");
  const [rarity, setRarity] = useState("Custom");
  const [itemType, setItemType] = useState("Custom");
  const [featured, setFeatured] = useState(false);
  const [image, setImage] = useState(PLACEHOLDER_IMAGE);
  const [imageKind, setImageKind] = useState<Product["imageKind"]>("placeholder");
  const [error, setError] = useState("");

  async function onFile(file: File | undefined) {
    if (!file) return;
    try {
      setImage(await uploadPicture(mode, await fileToIcon(file)));
      setImageKind("upload");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Upload failed.");
    }
  }

  function create(event: FormEvent) {
    event.preventDefault();
    if (!name.trim()) {
      setError("Name is required so the card can stand alone.");
      return;
    }
    if (!(price >= 0)) {
      setError("Enter a listed INR price.");
      return;
    }
    const id = `custom-${Date.now()}`;
    onCreate({
      id,
      sku: nextCustomSku(products),
      name: name.trim(),
      officialName: officialName.trim() || name.trim(),
      category,
      priceInr: price,
      catalogueInr: price,
      image,
      imageKind,
      availability,
      description: description.trim() || "Custom listing. Replace the artwork slot if you have the correct icon.",
      featured,
      rarity,
      itemType,
      aliases: [],
      order: 1000 + products.length,
    });
  }

  return (
    <div className="overlay-in fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-3 sm:items-center">
      <form onSubmit={create} className="panel-in hud-card max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-3xl p-5">
        <div className="mb-4 flex items-center justify-between">
          <h3 className="font-display text-2xl font-bold">New product card</h3>
          <button type="button" onClick={onClose} className="text-sm text-zinc-400">
            Cancel
          </button>
        </div>
        <div className="space-y-3">
          <Field label="Name">
            <input value={name} onChange={(e) => setName(e.target.value)} className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2" />
          </Field>
          <Field label="In-game identity">
            <input value={officialName} onChange={(e) => setOfficialName(e.target.value)} className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Listed INR">
              <input type="number" min={0} value={price} onChange={(e) => setPrice(Number(e.target.value))} className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2" />
            </Field>
            <Field label="Category">
              <select value={category} onChange={(e) => setCategory(e.target.value as Category)} className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2">
                {Object.entries(CATEGORY_LABEL).map(([value, label]) => (
                <option key={value} value={value}>{label}</option>
              ))}
              </select>
            </Field>
          </div>
          <Field label="Availability">
            <select value={availability} onChange={(e) => setAvailability(e.target.value as Availability)} className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2">
              {AVAILABILITIES.map((value) => (
                <option key={value} value={value}>
                  {AVAILABILITY_LABEL[value]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Description">
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2" />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Rarity">
              <input value={rarity} onChange={(e) => setRarity(e.target.value)} className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2" />
            </Field>
            <Field label="Type">
              <input value={itemType} onChange={(e) => setItemType(e.target.value)} className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2" />
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={featured} onChange={(e) => setFeatured(e.target.checked)} />
            Featured
          </label>
          <label className="block cursor-pointer rounded-xl border border-dashed border-cyan-300/40 px-3 py-3 text-center text-sm text-cyan-50">
            {imageKind === "placeholder" ? "Upload icon (optional — placeholder until then)" : "Icon attached"}
            <input type="file" accept="image/*" className="sr-only" onChange={(e) => onFile(e.target.files?.[0])} />
          </label>
          {error && <p className="text-sm text-rose-300">{error}</p>}
          <button type="submit" className="w-full rounded-xl btn-primary py-3 text-sm font-semibold">
            Add as its own card
          </button>
        </div>
      </form>
    </div>
  );
}
