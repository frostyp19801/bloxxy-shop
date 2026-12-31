import { useState, type ReactNode } from "react";
import { AVAILABILITY_LABEL, type Availability, type Product } from "../data/catalog";
import { formatInr, formatUsd, inrToUsd, type Currency, type RateInfo } from "../lib/money";
import { cn } from "../utils/cn";

export function Logo({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <svg viewBox="0 0 48 48" className={className} aria-hidden="true">
      <rect x="1" y="1" width="46" height="46" rx="12" fill="#100c1c" stroke="#5ef2ff" strokeWidth="1.4" />
      <path d="M14 24 L24 11 L34 24 L24 37 Z" fill="none" stroke="#c084fc" strokeWidth="1.6" />
      <path d="M18 24h12" stroke="#5ef2ff" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="24" cy="24" r="2.2" fill="#5ef2ff" />
    </svg>
  );
}

export function availabilityTone(value: Availability) {
  switch (value) {
    case "in_stock":
      return "border-emerald-300/30 bg-emerald-400/10 text-emerald-200";
    case "low_stock":
      return "border-amber-300/35 bg-amber-400/10 text-amber-100";
    case "limited":
      return "border-fuchsia-300/35 bg-fuchsia-400/10 text-fuchsia-100";
    default:
      return "border-rose-300/35 bg-rose-400/10 text-rose-100";
  }
}

export function AvailabilityPill({ value }: { value: Availability }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium tracking-wide",
        availabilityTone(value),
      )}
    >
      <span className={cn("h-1.5 w-1.5 rounded-full bg-current", value !== "out_of_stock" && "live-dot")} />
      {AVAILABILITY_LABEL[value]}
    </span>
  );
}

export function ProductImage({
  src,
  alt,
  className,
}: {
  src: string;
  alt: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-2 text-center">
        <span className="font-desk text-[10px] tracking-[0.28em] text-cyan-200/80">ARTWORK SLOT</span>
        <span className="max-w-[12rem] text-xs text-zinc-400">Replace this image from the admin desk.</span>
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      draggable={false}
      className={className ?? "h-full w-full object-contain"}
      onError={() => setFailed(true)}
    />
  );
}

export function PriceStack({
  product,
  currency,
  rate,
  large = false,
}: {
  product: Product;
  currency: Currency;
  rate: RateInfo;
  large?: boolean;
}) {
  const usd = inrToUsd(product.priceInr, rate.usdPerInr);
  const inrPrimary = currency === "INR";
  if (!Number.isFinite(product.priceInr)) {
    return <p className="font-display text-[1.65rem] font-bold leading-none text-zinc-400">Not on sale</p>;
  }
  return (
    <div>
      <div className="flex items-end justify-between gap-3">
        <div>
          <p className="font-desk text-[10px] uppercase tracking-[0.22em] text-cyan-200/70">
            {inrPrimary ? "INR price" : "USD equivalent"}
          </p>
          <p className={cn("price-num font-display font-bold text-white", large ? "text-4xl" : "text-[1.65rem] leading-none")}>
            {inrPrimary ? formatInr(product.priceInr) : formatUsd(usd)}
          </p>
        </div>
        <div className="text-right">
          <p className="font-desk text-[10px] uppercase tracking-[0.18em] text-zinc-500">
            {inrPrimary ? "USD equivalent" : "INR base"}
          </p>
          <p className="price-num text-sm font-medium text-violet-200">
            {inrPrimary ? formatUsd(usd) : formatInr(product.priceInr)}
          </p>
        </div>
      </div>
      {product.priceInr !== product.catalogueInr && (
        <p className="mt-2 font-desk text-[11px] text-amber-200/90">
          Catalogue original {formatInr(product.catalogueInr)} · listed price edited
        </p>
      )}
      <p className="mt-2 font-desk text-[10px] uppercase tracking-[0.16em] text-zinc-500">
        INR base locked · USD is display only
      </p>
    </div>
  );
}

export function ModalFrame({
  title,
  kicker,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  kicker?: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
}) {
  return (
    <div className="overlay-in fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center sm:p-6">
      <button aria-label="Close dialog" className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="modal-title"
        className={cn(
          "panel-in hud-card relative max-h-[92vh] w-full overflow-y-auto rounded-3xl p-5 sm:p-7",
          wide ? "max-w-5xl" : "max-w-2xl",
        )}
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            {kicker && (
              <p className="font-desk text-[10px] uppercase tracking-[0.28em] text-cyan-300">{kicker}</p>
            )}
            <h2 id="modal-title" className="font-display text-2xl font-bold tracking-tight text-white sm:text-3xl">
              {title}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="rounded-full border border-white/10 px-3 py-1.5 text-sm text-zinc-300 hover:border-cyan-300/40 hover:text-white"
          >
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
