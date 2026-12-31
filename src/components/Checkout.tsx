import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { resolveItem, type Product } from "../data/catalog";
import type { AuthMode } from "../lib/auth";
import { formatInr, formatUsd, inrToUsd, type Currency, type RateInfo } from "../lib/money";
import { placeOrder, type BuyerDetails, type OrderRecord } from "../lib/orders";
import { PLATFORM_FEE_PERCENT, priceCartLocally, type CartLine } from "../lib/shop";
import type { ShopSettings } from "../lib/store";
import { ProductImage } from "./bits";
import { DeliveryNotice } from "./DeliveryNotice";
import { LockIcon, Spinner } from "./icons";

const BUYER_KEY = "bloxxy-buyer-v1";
const INPUT = "w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5";

function loadBuyer(): BuyerDetails {
  const empty = { name: "", email: "", robloxUsername: "", note: "" };
  try {
    return { ...empty, ...JSON.parse(localStorage.getItem(BUYER_KEY) ?? "{}") };
  } catch {
    return empty;
  }
}

/** Step 1: customer details. Placing the order opens the order screen, where the QR is. */
export function Checkout({
  lines,
  products,
  currency,
  rate,
  mode,
  settings,
  account,
  onClose,
  onPlaced,
}: {
  lines: CartLine[];
  products: Product[];
  currency: Currency;
  rate: RateInfo;
  mode: AuthMode;
  settings: ShopSettings;
  /** Signed-in account, used to prefill empty billing fields. */
  account: { name: string; email: string } | null;
  onClose: () => void;
  onPlaced: (order: OrderRecord) => void;
}) {
  const [buyer, setBuyer] = useState<BuyerDetails>(() => {
    const saved = loadBuyer();
    return { ...saved, name: saved.name || account?.name || "", email: saved.email || account?.email || "" };
  });
  const [errors, setErrors] = useState<Partial<Record<keyof BuyerDetails, string>>>({});
  const [banner, setBanner] = useState("");
  const [busy, setBusy] = useState(false);

  const view = useMemo(() => priceCartLocally(lines, products), [lines, products]);
  const money = (inr: number) => (currency === "INR" ? formatInr(inr) : formatUsd(inrToUsd(inr, rate.usdPerInr)));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  function update(field: keyof BuyerDetails, value: string) {
    const next = { ...buyer, [field]: value };
    setBuyer(next);
    setErrors((current) => ({ ...current, [field]: undefined }));
    try {
      localStorage.setItem(BUYER_KEY, JSON.stringify({ ...next, note: "" }));
    } catch {
      /* storage may be unavailable */
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const robloxUsername = buyer.robloxUsername.trim().replace(/^@/, "");
    const next: typeof errors = {};
    if (buyer.name.trim().length < 2) next.name = "Enter your name.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(buyer.email.trim())) next.email = "Enter a valid email.";
    if (!/^[A-Za-z0-9_]{3,20}$/.test(robloxUsername)) {
      next.robloxUsername = "Enter your Roblox username (3-20 letters, numbers or underscores).";
    }
    setErrors(next);
    if (Object.keys(next).length || view.lines.length === 0) return;

    setBanner("");
    setBusy(true);
    try {
      const order = await placeOrder(
        mode,
        lines,
        { name: buyer.name.trim(), email: buyer.email.trim(), robloxUsername, note: buyer.note.trim() },
        { items: view.lines, subtotalInr: view.subtotalInr, feeInr: view.feeInr, totalInr: view.totalInr },
      );
      onPlaced(order);
    } catch (error) {
      setBanner(error instanceof Error ? error.message : "Could not place the order. Try again.");
      setBusy(false);
    }
  }

  return (
    <div className="overlay-in fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-[#07060c]/95 p-3 backdrop-blur-md sm:p-6">
      <div role="dialog" aria-modal="true" aria-label="Checkout" className="panel-in w-full max-w-5xl">
        <header className="mb-4 flex items-center justify-between gap-4">
          <h2 className="font-display text-3xl font-bold sm:text-4xl">Checkout</h2>
          <button type="button" onClick={onClose} disabled={busy} className="rounded-full border border-white/12 px-4 py-2 text-sm text-zinc-300 hover:text-white">
            Close
          </button>
        </header>

        <form
          onSubmit={submit}
          noValidate
          className="grid gap-4 lg:grid-cols-[1fr_380px]">
          <section className="hud-card space-y-4 rounded-3xl p-5 sm:p-6">
            <DeliveryNotice items={view.lines} discordUrl={settings.discordUrl} />

            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Roblox username (required)" error={errors.robloxUsername} wide>
                <input
                  value={buyer.robloxUsername}
                  onChange={(e) => update("robloxUsername", e.target.value)}
                  autoComplete="off"
                  required
                  spellCheck={false}
                  className={INPUT}
                  placeholder="Your username, not your display name"
                />
              </Field>
              <Field label="Full name" error={errors.name}>
                <input value={buyer.name} onChange={(e) => update("name", e.target.value)} autoComplete="name" className={INPUT} placeholder="Your name" />
              </Field>
              <Field label="Email" error={errors.email}>
                <input value={buyer.email} onChange={(e) => update("email", e.target.value)} type="email" autoComplete="email" className={INPUT} placeholder="you@example.com" />
              </Field>
              <Field label="Order note (optional)" wide>
                <input value={buyer.note} onChange={(e) => update("note", e.target.value)} maxLength={400} className={INPUT} placeholder="Anything the shop should know" />
              </Field>
            </div>
          </section>

          <aside className="hud-card h-fit rounded-3xl p-5 lg:sticky lg:top-6">
            <h3 className="font-display text-xl font-bold">Order summary</h3>
            <ul className="mt-3 max-h-64 space-y-2 overflow-y-auto">
              {view.lines.map((line) => (
                <li key={line.id} className="flex items-center gap-3 rounded-2xl border border-white/8 bg-white/[0.03] p-2.5">
                  <div className="icon-well h-11 w-11 shrink-0 rounded-lg p-1">
                    <ProductImage src={resolveItem(line.id, products)?.image ?? ""} alt="" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{line.name}</p>
                    <p className="price-num text-xs text-zinc-400">
                      {formatInr(line.unitInr)} × {line.qty}
                    </p>
                  </div>
                  <span className="price-num text-sm font-semibold">{formatInr(line.lineInr)}</span>
                </li>
              ))}
            </ul>
            <dl className="mt-4 space-y-1.5 border-t border-white/10 pt-3 text-sm">
              <div className="flex justify-between text-zinc-400">
                <dt>Subtotal</dt>
                <dd className="price-num">{money(view.subtotalInr)}</dd>
              </div>
              <div className="flex justify-between text-zinc-400">
                <dt>Platform charge ({PLATFORM_FEE_PERCENT}%)</dt>
                <dd className="price-num">{money(view.feeInr)}</dd>
              </div>
              <div className="flex items-baseline justify-between pt-2">
                <dt className="font-medium">Total</dt>
                <dd className="price-num font-display text-3xl font-bold">{money(view.totalInr)}</dd>
              </div>
            </dl>
            {currency === "USD" && (
              <p className="mt-1 text-xs text-zinc-400">You pay {formatInr(view.totalInr)}. USD is an estimate.</p>
            )}

            {!settings.qrImage && (
              <p className="mt-4 rounded-xl border border-amber-300/40 bg-amber-400/10 px-3 py-2 text-sm text-amber-100">
                Orders are paused: the shop has not added its payment QR yet.
              </p>
            )}
            {banner && (
              <p role="alert" className="mt-4 rounded-xl border border-rose-300/40 bg-rose-400/10 px-3 py-2 text-sm text-rose-100">
                {banner}
              </p>
            )}
            <button
              type="submit"
              disabled={busy || view.lines.length === 0 || !settings.qrImage}
              className="btn-primary mt-4 flex w-full items-center justify-center gap-2.5 rounded-2xl px-5 py-4 text-base font-bold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              {busy ? <Spinner className="h-5 w-5" /> : <LockIcon className="h-5 w-5" />}
              Continue to payment
            </button>
          </aside>
        </form>
      </div>
    </div>
  );
}

function Field({ label, error, wide, children }: { label: string; error?: string; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`block text-sm ${wide ? "sm:col-span-2" : ""}`}>
      <span className="mb-1 block text-zinc-300">{label}</span>
      {children}
      {error && <span className="mt-1 block text-xs text-rose-300">{error}</span>}
    </label>
  );
}

