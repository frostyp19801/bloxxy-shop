import { resolveItem, type Product } from "../data/catalog";
import { formatInr, formatUsd, inrToUsd, type Currency, type RateInfo } from "../lib/money";
import { MAX_QTY, PLATFORM_FEE_PERCENT, priceCartLocally, removeFromCart, setQty, type CartLine } from "../lib/shop";
import { ProductImage } from "./bits";
import { LockIcon } from "./icons";

const EASE = "ease-[cubic-bezier(0.16,1,0.3,1)]";

export function CartIcon({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
      <path d="M3 4h2.2l2 11.2a2 2 0 0 0 2 1.6h7.9a2 2 0 0 0 2-1.55L20.5 8H6.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="10" cy="20" r="1.4" />
      <circle cx="17.5" cy="20" r="1.4" />
    </svg>
  );
}

export function CartDrawer({
  open,
  lines,
  products,
  currency,
  rate,
  onClose,
  onChange,
  onCheckout,
  onBrowse,
}: {
  open: boolean;
  lines: CartLine[];
  products: Product[];
  currency: Currency;
  rate: RateInfo;
  onClose: () => void;
  onChange: (next: CartLine[]) => void;
  onCheckout: () => void;
  onBrowse: () => void;
}) {
  const view = priceCartLocally(lines, products);
  const inr = currency === "INR";
  const money = (value: number) => (inr ? formatInr(value) : formatUsd(inrToUsd(value, rate.usdPerInr)));

  return (
    <div className={`fixed inset-0 z-40 ${open ? "" : "pointer-events-none"}`} aria-hidden={!open}>
      <button
        aria-label="Close cart"
        onClick={onClose}
        className={`absolute inset-0 bg-black/70 backdrop-blur-sm transition-opacity duration-500 ${open ? "opacity-100" : "opacity-0"}`}
        tabIndex={open ? 0 : -1}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Your cart"
        className={`absolute right-0 top-0 flex h-full w-full max-w-md flex-col border-l border-violet-300/20 bg-[#0a0812]/95 shadow-2xl backdrop-blur-xl transition-transform duration-700 ${EASE} ${
          open ? "translate-x-0" : "translate-x-full"
        }`}
      >
        <header className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="text-cyan-300">
              <CartIcon />
            </span>
            <div>
              <h2 className="font-display text-xl font-bold leading-none">Your cart</h2>
              <p className="mt-1 font-desk text-[10px] tracking-[0.18em] text-zinc-500">
                {view.count} {view.count === 1 ? "ITEM" : "ITEMS"}
              </p>
            </div>
          </div>
          <button onClick={onClose} className="rounded-full border border-white/10 px-3 py-1.5 text-sm text-zinc-300 hover:border-cyan-300/40 hover:text-white">
            Close
          </button>
        </header>

        <div className="flex-1 overflow-y-auto px-4 py-4">
          {view.lines.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-4 text-center">
              <div className="flex h-16 w-16 items-center justify-center rounded-full border border-white/10 text-zinc-600">
                <CartIcon className="h-7 w-7" />
              </div>
              <div>
                <p className="font-display text-lg font-bold">Nothing here yet</p>
                <p className="mt-1 max-w-[16rem] text-sm text-zinc-400">
                  Add a fruit or special from the catalogue. Every item stays its own line.
                </p>
              </div>
              <button
                onClick={() => {
                  onClose();
                  onBrowse();
                }}
                className="btn-ghost rounded-xl border border-cyan-300/40 px-4 py-2.5 text-sm text-cyan-50"
              >
                Browse catalogue
              </button>
            </div>
          ) : (
            <ul className="space-y-2.5">
              {view.lines.map((line) => {
                const product = resolveItem(line.id, products);
                const unavailable = product?.availability === "out_of_stock";
                return (
                  <li key={line.id} className="panel-in flex gap-3 rounded-2xl border border-white/8 bg-white/[0.03] p-3">
                    <div className="icon-well h-16 w-16 shrink-0 rounded-xl p-1.5">
                      {product && <ProductImage src={product.image} alt="" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <p className="font-display text-base font-bold leading-tight">{line.name}</p>
                          <p className="price-num text-xs text-zinc-400">{formatInr(line.unitInr)} each</p>
                        </div>
                        <button
                          onClick={() => onChange(removeFromCart(lines, line.id))}
                          className="shrink-0 rounded-lg px-1.5 py-0.5 text-xs text-zinc-500 hover:text-rose-300"
                          aria-label={`Remove ${line.name}`}
                        >
                          Remove
                        </button>
                      </div>
                      {unavailable && (
                        <p className="mt-1 text-[11px] text-rose-300">Out of stock. Remove it to check out.</p>
                      )}
                      <div className="mt-2 flex items-center justify-between gap-2">
                        <div className="flex items-center rounded-lg border border-white/12">
                          <button
                            onClick={() => onChange(setQty(lines, line.id, line.qty - 1))}
                            className="px-2.5 py-1 text-zinc-300 hover:text-white disabled:opacity-30"
                            disabled={line.qty <= 1}
                            aria-label="Decrease quantity"
                          >
                            −
                          </button>
                          <span key={line.qty} className="pop price-num w-8 text-center text-sm">
                            {line.qty}
                          </span>
                          <button
                            onClick={() => onChange(setQty(lines, line.id, line.qty + 1))}
                            className="px-2.5 py-1 text-zinc-300 hover:text-white disabled:opacity-30"
                            disabled={line.qty >= MAX_QTY}
                            aria-label="Increase quantity"
                          >
                            +
                          </button>
                        </div>
                        <span className="price-num font-display text-base font-bold">{formatInr(line.lineInr)}</span>
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {view.lines.length > 0 && (
          <footer className="border-t border-white/10 bg-black/40 px-5 py-4">
            <dl className="space-y-1.5 text-sm">
              <div className="flex justify-between gap-3 text-zinc-400">
                <dt>Subtotal</dt>
                <dd className="price-num">{money(view.subtotalInr)}</dd>
              </div>
              <div className="flex justify-between gap-3 text-zinc-400">
                <dt>Platform charge ({PLATFORM_FEE_PERCENT}%)</dt>
                <dd className="price-num">{money(view.feeInr)}</dd>
              </div>
            </dl>
            <div className="mt-3 flex items-end justify-between border-t border-white/10 pt-3">
              <div>
                <p className="font-desk text-[10px] uppercase tracking-[0.2em] text-cyan-200/70">
                  {inr ? "Total INR" : "Total USD"}
                </p>
                <p className="price-num font-display text-3xl font-bold">{money(view.totalInr)}</p>
              </div>
              <p className="price-num text-sm text-violet-200">
                {inr ? formatUsd(inrToUsd(view.totalInr, rate.usdPerInr)) : formatInr(view.totalInr)}
              </p>
            </div>
            <p className="mt-1 text-[11px] text-zinc-500">Charged in INR. USD is an indicative conversion.</p>
            <button
              onClick={onCheckout}
              disabled={view.unavailable.length > 0}
              className="btn-primary mt-3 flex w-full items-center justify-center gap-2 rounded-xl py-3.5 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-45"
            >
              <LockIcon />
              Proceed to checkout
            </button>
          </footer>
        )}
      </aside>
    </div>
  );
}
