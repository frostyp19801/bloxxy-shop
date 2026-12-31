import { useState, type CSSProperties } from "react";
import { CATEGORY_LABEL, asVariant, hasPermanent, type Product, type Variant } from "../data/catalog";
import type { Currency, RateInfo } from "../lib/money";
import { cn } from "../utils/cn";
import { AvailabilityPill, PriceStack, ProductImage } from "./bits";
import { CartIcon } from "./CartDrawer";
import { trackPointer, useReveal } from "./Reveal";

export function ProductCard({
  product: base,
  currency,
  rate,
  admin,
  qtyInCart,
  onAdd,
  onDetails,
  onEnquiry,
  onEdit,
  onStock,
  index,
}: {
  product: Product;
  currency: Currency;
  rate: RateInfo;
  admin: boolean;
  qtyInCart: (id: string) => number;
  /** These receive the version being shown, physical or permanent. */
  onAdd: (item: Product) => void;
  onDetails: (item: Product) => void;
  onEnquiry: (item: Product) => void;
  onEdit: () => void;
  onStock: (patch: Partial<Product>) => void;
  index: number;
}) {
  const [variant, setVariant] = useState<Variant>("physical");
  const switchable = hasPermanent(base);
  const product = asVariant(base, variant);
  const cartQty = qtyInCart(product.id);
  const soldOut = product.availability === "out_of_stock";
  const { ref, inView } = useReveal<HTMLDivElement>();

  return (
    <div
      ref={ref}
      className={cn("lift-host reveal", inView && "is-in")}
      style={{ "--d": `${(index % 4) * 80}ms` } as CSSProperties}
    >
      <article
        onMouseMove={trackPointer}
        className={cn(
          "hud-card card-lift flex h-full flex-col overflow-hidden rounded-3xl",
          product.featured && "is-featured",
        )}
      >
        <div className="relative">
          <span className="bracket bracket-tl left-2.5 top-2.5 border-l border-t" />
          <span className="bracket bracket-tr right-2.5 top-2.5 border-r border-t" />
          <span className="bracket bracket-bl bottom-2.5 left-2.5 border-b border-l" />
          <span className="bracket bracket-br bottom-2.5 right-2.5 border-b border-r" />
          <div className="icon-well flex h-56 items-center justify-center px-6 pb-5 pt-12 sm:h-60">
            <span className="icon-sheen" aria-hidden="true" />
            <span className="icon-floor" aria-hidden="true" />
            <ProductImage
              src={product.image}
              alt={`${product.name} in-game icon`}
              className="card-icon relative z-[1] h-full w-full object-contain"
            />
          </div>
          <div className="absolute left-5 top-5 z-[2] flex gap-2">
            <span className="rounded-full border border-white/10 bg-black/55 px-2.5 py-1 font-desk text-[10px] uppercase tracking-[0.18em] text-zinc-200 backdrop-blur">
              {CATEGORY_LABEL[product.category]}
            </span>
            {product.featured && (
              <span className="rounded-full border border-cyan-300/30 bg-cyan-400/10 px-2.5 py-1 font-desk text-[10px] uppercase tracking-[0.18em] text-cyan-100 backdrop-blur">
                Featured
              </span>
            )}
          </div>
          <div className="absolute right-5 top-5 z-[2]">
            <AvailabilityPill value={product.availability} />
          </div>
          {cartQty > 0 && (
            <div
              key={cartQty}
              className="pop absolute bottom-4 left-1/2 z-[2] -translate-x-1/2 rounded-full border border-cyan-300/50 bg-black/75 px-3 py-1 font-desk text-[10px] uppercase tracking-[0.16em] text-cyan-100 backdrop-blur"
            >
              {cartQty} in cart
            </div>
          )}
        </div>

        <div className="flex flex-1 flex-col gap-4 p-4 sm:p-5">
          <div>
            <p className="font-desk text-[10px] tracking-[0.22em] text-zinc-500">{product.sku}</p>
            <h3 className="font-display mt-0.5 text-[1.35rem] font-bold leading-tight text-white">{base.name}</h3>
            <p className="mt-1 text-sm text-zinc-400">
              {product.itemType} · {product.rarity}
            </p>
          </div>

          {switchable && (
            <div className="tabs w-full" role="group" aria-label={`${base.name} version`} data-tab={variant === "permanent" ? "items" : "home"}>
              {(["physical", "permanent"] as Variant[]).map((option) => (
                <button key={option} type="button" aria-pressed={variant === option} onClick={() => setVariant(option)} className="tab capitalize">
                  {option}
                </button>
              ))}
            </div>
          )}

          <PriceStack product={product} currency={currency} rate={rate} />

          <div className="mt-auto space-y-2">
            <button
              type="button"
              onClick={() => onAdd(product)}
              disabled={soldOut}
              className="btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-3 py-3 text-sm font-semibold text-white disabled:cursor-not-allowed disabled:opacity-40"
            >
              <CartIcon className="h-4 w-4" />
              {soldOut ? "Out of stock" : cartQty > 0 ? "Add another" : "Add to cart"}
            </button>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onDetails(product)}
                className="btn-ghost rounded-xl border border-cyan-300/30 bg-cyan-400/5 px-3 py-2.5 text-sm font-medium text-cyan-50 hover:border-cyan-200/70 hover:bg-cyan-400/10"
              >
                View Details
              </button>
              <button
                type="button"
                onClick={() => onEnquiry(product)}
                className="btn-ghost rounded-xl border border-violet-300/35 bg-violet-400/5 px-3 py-2.5 text-sm font-medium text-violet-50 hover:border-violet-200/70 hover:bg-violet-400/10"
              >
                Order Enquiry
              </button>
            </div>
          </div>

          {admin && (
            <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={!Number.isFinite(product.priceInr)}
              title={Number.isFinite(product.priceInr) ? undefined : "Set a permanent price first"}
              onClick={() => onStock({ [variant === "permanent" ? "permanentAvailability" : "availability"]: soldOut ? "in_stock" : "out_of_stock" })}
              className="rounded-xl border border-dashed border-violet-300/40 px-3 py-2 text-xs text-violet-100 hover:border-violet-200 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {soldOut ? "Mark in stock" : "Mark out of stock"}
            </button>
            <button
              type="button"
              onClick={onEdit}
              className="rounded-xl border border-dashed border-violet-300/40 px-3 py-2 text-xs tracking-wide text-violet-100 hover:border-violet-200"
            >
              Edit this listing
            </button>
            </div>
          )}
        </div>
      </article>
    </div>
  );
}
