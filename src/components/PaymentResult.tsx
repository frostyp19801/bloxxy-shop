import { formatInr, formatUsd, inrToUsd, type RateInfo } from "../lib/money";
import { STATUS_META } from "../lib/shop";
import type { OrderRecord } from "../lib/payments";
import { cn } from "../utils/cn";
import { Spinner } from "./GatewayStatus";

export function StatusChip({ status }: { status: OrderRecord["status"] }) {
  const meta = STATUS_META[status] ?? STATUS_META.created;
  return (
    <span className={cn("inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium", meta.tone)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", meta.dot)} />
      {meta.label}
    </span>
  );
}

/** Shown while the server creates the order / verifies the signature. */
export function PaymentProgress({ stage, amountInr }: { stage: string; amountInr: number }) {
  const steps = ["Order created", "Razorpay Checkout", "Signature verified", "Order marked paid"];
  const active = stage === "creating" ? 0 : stage === "opening" ? 1 : stage === "verifying" ? 2 : 3;
  return (
    <div className="flex flex-col items-center justify-center gap-6 py-14 text-center">
      <div className="relative">
        <div className="absolute inset-0 animate-ping rounded-full bg-cyan-400/20" />
        <div className="relative flex h-16 w-16 items-center justify-center rounded-full border border-cyan-300/40 bg-black/60 text-cyan-200">
          <Spinner className="h-7 w-7" />
        </div>
      </div>
      <div>
        <p className="font-display text-2xl font-bold">
          {stage === "creating" && "Creating your order"}
          {stage === "opening" && "Opening Razorpay Checkout"}
          {stage === "verifying" && "Verifying your payment"}
        </p>
        <p className="price-num mt-1 text-sm text-zinc-400">{formatInr(amountInr)} · do not refresh this page</p>
      </div>
      <ol className="w-full max-w-sm space-y-2 text-left">
        {steps.map((label, i) => (
          <li
            key={label}
            className={cn(
              "flex items-center gap-3 rounded-xl border px-3 py-2 text-sm transition",
              i < active
                ? "border-emerald-300/30 bg-emerald-400/[0.07] text-emerald-100"
                : i === active
                  ? "border-cyan-300/40 bg-cyan-400/[0.07] text-cyan-50"
                  : "border-white/8 text-zinc-500",
            )}
          >
            <span className="font-desk text-[11px]">{i < active ? "✓" : `0${i + 1}`}</span>
            {label}
          </li>
        ))}
      </ol>
    </div>
  );
}

export function PaymentResult({
  order,
  rate,
  message,
  onRetry,
  onOrders,
  onClose,
}: {
  order: OrderRecord;
  rate: RateInfo;
  message?: string;
  onRetry: () => void;
  onOrders: () => void;
  onClose: () => void;
}) {
  const paid = order.status === "paid";
  const sandbox = order.status === "sandbox";
  const pending = order.status === "processing" || order.status === "review";
  const payment = order.payments?.[0];

  const accent = paid
    ? "emerald"
    : sandbox
      ? "amber"
      : pending
        ? "sky"
        : order.status === "cancelled"
          ? "zinc"
          : "rose";

  const heading = paid
    ? "Payment verified"
    : sandbox
      ? "Sandbox run complete"
      : pending
        ? "Confirmation pending"
        : order.status === "cancelled"
          ? "Checkout closed"
          : "Payment not completed";

  return (
    <div className="py-4">
      <div
        className={cn(
          "relative overflow-hidden rounded-3xl border p-6 text-center",
          accent === "emerald" && "border-emerald-300/40 bg-emerald-400/[0.08]",
          accent === "amber" && "border-amber-300/45 bg-amber-400/[0.08]",
          accent === "sky" && "border-sky-300/40 bg-sky-400/[0.08]",
          accent === "zinc" && "border-white/12 bg-white/[0.03]",
          accent === "rose" && "border-rose-300/40 bg-rose-400/[0.08]",
        )}
      >
        <div
          className={cn(
            "result-badge mx-auto flex h-16 w-16 items-center justify-center rounded-full border-2",
            paid ? "border-emerald-300/60 text-emerald-200" : sandbox ? "border-amber-300/60 text-amber-200" : pending ? "border-sky-300/60 text-sky-200" : order.status === "cancelled" ? "border-zinc-400/50 text-zinc-300" : "border-rose-300/60 text-rose-200",
          )}
        >
          {paid ? (
            <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <path d="m5 12.5 4.5 4.5L19 7.5" />
            </svg>
          ) : sandbox ? (
            <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M12 8v5M12 16.5v.01" />
              <circle cx="12" cy="12" r="9" />
            </svg>
          ) : pending ? (
            <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7.5V12l3 2" />
            </svg>
          ) : order.status === "cancelled" ? (
            <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
              <path d="M7 7l10 10M17 7 7 17" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" className="h-8 w-8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
              <path d="M12 7.5v6M12 16.8v.01" />
              <path d="M10.3 3.9 2.6 17.4A2 2 0 0 0 4.3 20.4h15.4a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" />
            </svg>
          )}
        </div>

        <h3 className="font-display mt-4 text-3xl font-extrabold tracking-tight">{heading}</h3>
        <p className="price-num mt-2 text-lg text-white">
          {formatInr(order.amountInr)}
          <span className="ml-2 text-sm text-zinc-400">≈ {formatUsd(inrToUsd(order.amountInr, rate.usdPerInr))}</span>
        </p>
        <div className="mt-3 flex justify-center">
          <StatusChip status={order.status} />
        </div>

        {message && <p className="mx-auto mt-4 max-w-md text-sm leading-relaxed text-zinc-200">{message}</p>}
        {!message && order.failureReason && (
          <p className="mx-auto mt-4 max-w-md text-sm leading-relaxed text-zinc-200">{order.failureReason}</p>
        )}

        {sandbox && (
          <p className="mx-auto mt-4 max-w-md rounded-xl border border-amber-300/40 bg-black/40 px-3 py-2 text-xs leading-relaxed text-amber-100">
            This ran in the offline simulator. No gateway was contacted, no money moved, and the order is stored as{" "}
            <strong>unverified</strong>. It can never become “paid” without a server-verified signature.
          </p>
        )}
      </div>

      <dl className="mt-4 grid gap-2 sm:grid-cols-2">
        <Row label="Order reference" value={order.id} mono />
        <Row label="Razorpay order id" value={order.razorpayOrderId ?? "—"} mono />
        <Row label="Payment id" value={payment?.id ?? "—"} mono />
        <Row
          label="Method"
          value={
            payment?.method
              ? `${payment.method.toUpperCase()}${payment.cardLast4 ? ` ···· ${payment.cardLast4}` : ""}${payment.vpa ? ` · ${payment.vpa}` : ""}`
              : "—"
          }
        />
        <Row label="Signature verified" value={payment?.signatureVerified ? "Yes — server HMAC" : "No"} />
        <Row label="Placed" value={new Date(order.createdAt).toLocaleString()} />
      </dl>

      <div className="mt-4 rounded-2xl border border-white/8 bg-white/[0.02] p-4">
        <p className="font-desk text-[10px] uppercase tracking-[0.2em] text-zinc-500">Items</p>
        <ul className="mt-2 space-y-1.5">
          {order.items.map((line) => (
            <li key={line.id} className="flex items-center justify-between gap-3 text-sm">
              <span className="text-zinc-200">
                {line.name} <span className="text-zinc-500">× {line.qty}</span>
              </span>
              <span className="price-num text-zinc-300">{formatInr(line.lineInr)}</span>
            </li>
          ))}
        </ul>
        <FeeBreakdown order={order} />
      </div>

      <div className="mt-5 flex flex-wrap gap-2">
        {!paid && !sandbox && (
          <button
            type="button"
            onClick={onRetry}
            className="rounded-xl btn-primary px-5 py-3 text-sm font-semibold text-white"
          >
            Try payment again
          </button>
        )}
        <button type="button" onClick={onOrders} className="rounded-xl border border-cyan-300/40 px-5 py-3 text-sm text-cyan-50 hover:bg-cyan-400/10">
          View my orders
        </button>
        <button type="button" onClick={onClose} className="rounded-xl px-5 py-3 text-sm text-zinc-300 hover:text-white">
          Continue browsing
        </button>
      </div>
    </div>
  );
}

/** Subtotal → platform charge → total. Hidden for older orders that carried no charge. */
export function FeeBreakdown({ order }: { order: OrderRecord }) {
  const subtotal = order.subtotalInr ?? order.items.reduce((sum, line) => sum + line.lineInr, 0);
  const fee = order.platformFeeInr ?? Math.max(0, Math.round((order.amountInr - subtotal) * 100) / 100);
  if (!(fee > 0)) return null;
  const percent = order.platformFeePercent || Math.round((fee / subtotal) * 100);
  return (
    <dl className="mt-3 space-y-1.5 border-t border-white/10 pt-3 text-sm">
      <div className="flex justify-between gap-3 text-zinc-400">
        <dt>Subtotal</dt>
        <dd className="price-num">{formatInr(subtotal)}</dd>
      </div>
      <div className="flex justify-between gap-3 text-zinc-400">
        <dt>Platform charge ({percent}%)</dt>
        <dd className="price-num">{formatInr(fee)}</dd>
      </div>
      <div className="flex justify-between gap-3 font-semibold text-white">
        <dt>Total</dt>
        <dd className="price-num">{formatInr(order.amountInr)}</dd>
      </div>
    </dl>
  );
}

function Row({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="rounded-2xl border border-white/8 bg-white/[0.03] px-3 py-2.5">
      <dt className="font-desk text-[10px] uppercase tracking-[0.16em] text-zinc-500">{label}</dt>
      <dd className={cn("mt-0.5 break-all text-sm text-zinc-100", mono && "font-desk text-xs")}>{value}</dd>
    </div>
  );
}
