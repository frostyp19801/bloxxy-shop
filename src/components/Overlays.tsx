import { useMemo, useState, type FormEvent } from "react";
import { AVAILABILITY_LABEL, CATEGORY_LABEL, type Product } from "../data/catalog";
import { formatInr, formatRate, formatUsd, inrToUsd, type RateInfo } from "../lib/money";
import type { Enquiry } from "../lib/store";
import { AvailabilityPill, ModalFrame, PriceStack, ProductImage } from "./bits";

export function DetailModal({
  product,
  rate,
  currency,
  onClose,
  onEnquiry,
}: {
  product: Product;
  rate: RateInfo;
  currency: "INR" | "USD";
  onClose: () => void;
  onEnquiry: () => void;
}) {
  const usd = inrToUsd(product.priceInr, rate.usdPerInr);
  const kind =
    product.imageKind === "verified"
      ? "Verified in-game icon"
      : product.imageKind === "upload"
        ? "Admin-uploaded artwork"
        : "Placeholder — replace in admin";

  return (
    <ModalFrame title={product.name} kicker={`${product.sku} · separate listing`} onClose={onClose} wide>
      <div className="grid gap-6 md:grid-cols-[280px_1fr]">
        <div className="icon-well relative flex h-72 items-center justify-center rounded-2xl border border-white/10 p-6">
          <ProductImage src={product.image} alt={`${product.name} icon`} />
        </div>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <AvailabilityPill value={product.availability} />
            <span className="rounded-full border border-white/10 px-2.5 py-1 text-xs text-zinc-300">
              {CATEGORY_LABEL[product.category]}
            </span>
            <span className="rounded-full border border-white/10 px-2.5 py-1 text-xs text-zinc-300">{product.rarity}</span>
            <span className="rounded-full border border-cyan-300/20 px-2.5 py-1 text-xs text-cyan-100">{kind}</span>
          </div>
          <p className="text-sm leading-relaxed text-zinc-300">{product.description}</p>
          <dl className="grid grid-cols-2 gap-3 text-sm">
            <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-3">
              <dt className="font-desk text-[10px] uppercase tracking-[0.18em] text-zinc-500">In-game identity</dt>
              <dd className="mt-1 text-white">{product.officialName}</dd>
            </div>
            <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-3">
              <dt className="font-desk text-[10px] uppercase tracking-[0.18em] text-zinc-500">Type</dt>
              <dd className="mt-1 text-white">{product.itemType}</dd>
            </div>
            <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-3">
              <dt className="font-desk text-[10px] uppercase tracking-[0.18em] text-zinc-500">Catalogue INR</dt>
              <dd className="price-num mt-1 text-white">{formatInr(product.catalogueInr)}</dd>
            </div>
            <div className="rounded-2xl border border-white/8 bg-white/[0.03] p-3">
              <dt className="font-desk text-[10px] uppercase tracking-[0.18em] text-zinc-500">Listed INR</dt>
              <dd className="price-num mt-1 text-white">{formatInr(product.priceInr)}</dd>
            </div>
          </dl>
          <div className="rounded-2xl border border-cyan-300/15 bg-cyan-400/5 p-4">
            <PriceStack product={product} currency={currency} rate={rate} large />
            <p className="mt-3 text-xs leading-relaxed text-zinc-400">
              USD {formatUsd(usd)} = listed INR × {formatRate(rate.usdPerInr)}. Switching currency only changes the
              display. The rupee figures above are not rewritten.
            </p>
          </div>
          <p className="text-xs text-zinc-500">
            Availability: {AVAILABILITY_LABEL[product.availability]}. Add this item to your cart and pay by UPI
            QR, or send an enquiry. An order is confirmed once the shop has checked your payment.
          </p>
          <button
            type="button"
            onClick={onEnquiry}
            className="rounded-xl btn-primary px-5 py-3 text-sm font-semibold text-white"
          >
            Order Enquiry
          </button>
        </div>
      </div>
    </ModalFrame>
  );
}

export function EnquiryModal({
  product,
  rate,
  deskEmail,
  onClose,
  onSubmit,
}: {
  product: Product;
  rate: RateInfo;
  deskEmail: string;
  onClose: () => void;
  /** Sends it and returns the enquiry as it was stored. */
  onSubmit: (enquiry: Enquiry) => Promise<Enquiry>;
}) {
  const [username, setUsername] = useState("");
  const [method, setMethod] = useState<Enquiry["contactMethod"]>("discord");
  const [contact, setContact] = useState("");
  const [quantity, setQuantity] = useState(1);
  const [windowPref, setWindowPref] = useState("Evening IST");
  const [note, setNote] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<Enquiry | null>(null);
  const [sending, setSending] = useState(false);

  const usd = inrToUsd(product.priceInr, rate.usdPerInr);

  const summary = useMemo(() => {
    if (!sent) return "";
    return [
      `BLOXXY SHOP enquiry ${sent.id}`,
      `Item: ${sent.productName} (${sent.sku})`,
      `Listed INR: ${formatInr(sent.listedInr)}`,
      `Catalogue INR: ${formatInr(sent.catalogueInr)}`,
      `USD display only: ${formatUsd(sent.usdDisplay)} at ${formatRate(sent.rate)} USD per INR`,
      `Roblox username: ${sent.username}`,
      `Contact (${sent.contactMethod}): ${sent.contact}`,
      `Quantity requested: ${sent.quantity}`,
      `Reply window: ${sent.window}`,
      `Note: ${sent.note || "—"}`,
      "This is an enquiry only. No payment has been taken and no item has been reserved.",
    ].join("\n");
  }, [sent]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending) return;
    if (username.trim().length < 2 || contact.trim().length < 3) {
      setError("Add a Roblox username and a way to reply.");
      return;
    }
    if (!agreed) {
      setError("Confirm this is an enquiry, not a payment.");
      return;
    }
    const enquiry: Enquiry = {
      id: `ENQ-${Date.now().toString().slice(-6)}`,
      createdAt: new Date().toISOString(),
      productId: product.id,
      productName: product.name,
      sku: product.sku,
      listedInr: product.priceInr,
      catalogueInr: product.catalogueInr,
      usdDisplay: usd,
      rate: rate.usdPerInr,
      username: username.trim(),
      contactMethod: method,
      contact: contact.trim(),
      quantity,
      window: windowPref,
      note: note.trim(),
      status: "new",
    };
    setSending(true);
    setError("");
    try {
      setSent(await onSubmit(enquiry));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send the enquiry. Try again.");
    } finally {
      setSending(false);
    }
  }

  async function copySummary() {
    try {
      await navigator.clipboard.writeText(summary);
    } catch {
      /* clipboard may be blocked; the text is still on screen */
    }
  }

  return (
    <ModalFrame title={sent ? "Enquiry recorded" : "Order enquiry"} kicker={product.sku} onClose={onClose}>
      {sent ? (
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-zinc-300">
            {sent.id} was sent to the shop. Nothing was charged, and no payment processor was contacted.
            Share the summary with the shop if you have an off-site contact.
          </p>
          <pre className="overflow-x-auto rounded-2xl border border-white/10 bg-black/40 p-4 font-desk text-xs leading-relaxed text-cyan-50">
            {summary}
          </pre>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={copySummary} className="rounded-xl border border-cyan-300/40 px-4 py-2 text-sm text-cyan-50">
              Copy summary
            </button>
            {deskEmail && (
              <a
                className="rounded-xl bg-white/10 px-4 py-2 text-sm text-white"
                href={`mailto:${encodeURIComponent(deskEmail)}?subject=${encodeURIComponent(`BLOXXY enquiry ${sent.id}`)}&body=${encodeURIComponent(summary)}`}
              >
                Open email draft
              </a>
            )}
            <button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-sm text-zinc-300">
              Done
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          <div className="flex items-center gap-4 rounded-2xl border border-white/10 bg-black/30 p-3">
            <div className="icon-well h-16 w-16 shrink-0 rounded-xl p-1.5">
              <ProductImage src={product.image} alt="" />
            </div>
            <div className="min-w-0">
              <p className="font-display text-lg font-bold">{product.name}</p>
              <p className="price-num text-sm text-zinc-300">
                {formatInr(product.priceInr)} · {formatUsd(usd)} display
              </p>
              <p className="text-xs text-zinc-500">{AVAILABILITY_LABEL[product.availability]}</p>
            </div>
          </div>

          {product.availability === "out_of_stock" && (
            <p className="rounded-xl border border-rose-300/30 bg-rose-400/10 px-3 py-2 text-sm text-rose-100">
              This listing is unavailable. An enquiry asks to be notified. It does not reserve stock or take payment.
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">
              <span className="mb-1 block text-zinc-400">Roblox username</span>
              <input
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5"
                autoComplete="username"
                required
              />
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-zinc-400">Reply window</span>
              <select
                value={windowPref}
                onChange={(e) => setWindowPref(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5"
              >
                <option>Morning IST</option>
                <option>Afternoon IST</option>
                <option>Evening IST</option>
                <option>Anytime</option>
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-zinc-400">Contact method</span>
              <select
                value={method}
                onChange={(e) => setMethod(e.target.value as Enquiry["contactMethod"])}
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5"
              >
                <option value="discord">Discord</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="email">Email</option>
              </select>
            </label>
            <label className="block text-sm">
              <span className="mb-1 block text-zinc-400">Handle or number</span>
              <input
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5"
                placeholder="No payment details"
                required
              />
            </label>
            <label className="block text-sm sm:col-span-2">
              <span className="mb-1 block text-zinc-400">Quantity to ask about</span>
              <input
                type="number"
                min={1}
                max={20}
                value={quantity}
                onChange={(e) => setQuantity(Number(e.target.value))}
                className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5"
              />
            </label>
          </div>
          <label className="block text-sm">
            <span className="mb-1 block text-zinc-400">Note</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5"
              placeholder="Stock question, timing, or which account to discuss. Do not send card or UPI details."
            />
          </label>
          <label className="flex items-start gap-3 text-sm text-zinc-300">
            <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1" />
            <span>
              I understand this form only records an enquiry and takes no payment. To buy, I should add the item to my
              cart and check out. Never send card, UPI or account login details here.
            </span>
          </label>
          {error && <p className="text-sm text-rose-300">{error}</p>}
          <button
            type="submit"
            className="w-full rounded-xl btn-primary py-3 text-sm font-semibold text-white"
          >
            Send enquiry
          </button>
        </form>
      )}
    </ModalFrame>
  );
}
