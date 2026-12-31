import { useEffect, useState, type FormEvent } from "react";
import type { AuthMode } from "../lib/auth";
import { formatInr } from "../lib/money";
import { STATUS_META, isConfirmed, sendPaymentRef, type OrderRecord, type OrderStatus } from "../lib/orders";
import type { ShopSettings } from "../lib/store";
import { cn } from "../utils/cn";
import { ModalFrame } from "./bits";
import { DeliveryNotice } from "./DeliveryNotice";
import { Spinner } from "./icons";

export function StatusChip({ status }: { status: OrderStatus }) {
  const meta = STATUS_META[status];
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-medium", meta.tone)}>
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {meta.label}
    </span>
  );
}

const STEPS: { status: OrderStatus; label: string }[] = [
  { status: "paid", label: "Payment confirmed" },
  { status: "processing", label: "Being prepared" },
  { status: "delivered", label: "Delivered" },
];

/** One order: the QR while it is unpaid, then its status as set by the admin. */
export function OrderScreen({
  order,
  mode,
  settings,
  onChanged,
  onClose,
  onAll,
}: {
  order: OrderRecord;
  mode: AuthMode;
  settings: ShopSettings;
  onChanged: () => void;
  onClose: () => void;
  onAll: () => void;
}) {
  const confirmed = isConfirmed(order.status);
  const unpaid = order.status === "awaiting_payment" || order.status === "rejected";
  const reached = STEPS.findIndex((step) => step.status === order.status);

  return (
    <ModalFrame title={unpaid ? "Pay for your order" : "Your order"} kicker={order.id} onClose={onClose} wide>
      <div className="mb-5 flex flex-wrap items-center gap-3" aria-live="polite">
        <StatusChip status={order.status} />
        <p className="text-sm text-zinc-300">{STATUS_META[order.status].text}</p>
      </div>

      {unpaid && <PaymentStep order={order} mode={mode} settings={settings} onSent={onChanged} />}

      {order.status === "checking" && (
        <div className="mb-5 flex items-center gap-4 rounded-2xl border border-amber-300/35 bg-amber-400/[0.07] p-4 text-amber-50">
          <Spinner className="h-6 w-6 shrink-0" />
          <p className="text-sm leading-relaxed">
            Transaction ID <strong className="font-desk">{order.paymentRef}</strong> was sent. You can close this and come
            back with <strong>View order</strong>.
          </p>
        </div>
      )}

      {confirmed && (
        <ol className="mb-5 grid gap-2 sm:grid-cols-3" aria-label="Order progress">
          {STEPS.map((step, i) => (
            <li
              key={step.status}
              aria-current={i === reached ? "step" : undefined}
              className={cn(
                "flex items-center gap-3 rounded-2xl border px-4 py-3 text-sm font-medium",
                i <= reached ? "border-emerald-300/40 bg-emerald-400/10 text-emerald-50" : "border-white/10 text-zinc-400",
              )}
            >
              <span className={cn("flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs", i <= reached ? "border-emerald-300 bg-emerald-300 text-black" : "border-white/20")}>
                {i <= reached ? "✓" : i + 1}
              </span>
              {step.label}
            </li>
          ))}
        </ol>
      )}

      {(confirmed || order.status === "checking") && order.status !== "delivered" && (
        <div className="mb-5">
          <DeliveryNotice items={order.items} discordUrl={settings.discordUrl} username={order.customer.robloxUsername} />
        </div>
      )}

      <OrderLines order={order} />

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-sm text-zinc-400">
        <p>
          Placed {new Date(order.createdAt).toLocaleString("en-IN")}
          {order.customer.robloxUsername && ` for ${order.customer.robloxUsername}`}
        </p>
        <button type="button" onClick={onAll} className="text-cyan-300 underline-offset-4 hover:underline">
          All my orders
        </button>
      </div>
    </ModalFrame>
  );
}

export function OrderLines({ order }: { order: OrderRecord }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-sm">
      <ul className="space-y-1.5">
        {order.items.map((line) => (
          <li key={line.id} className="flex justify-between gap-3">
            <span>
              {line.name} <span className="text-zinc-400">× {line.qty}</span>
            </span>
            <span className="price-num">{formatInr(line.lineInr)}</span>
          </li>
        ))}
      </ul>
      <dl className="mt-3 space-y-1.5 border-t border-white/10 pt-3">
        <div className="flex justify-between text-zinc-400">
          <dt>Platform charge</dt>
          <dd className="price-num">{formatInr(order.platformFeeInr)}</dd>
        </div>
        <div className="flex justify-between text-base font-semibold">
          <dt>Total</dt>
          <dd className="price-num">{formatInr(order.amountInr)}</dd>
        </div>
      </dl>
    </div>
  );
}

function PaymentStep({ order, mode, settings, onSent }: { order: OrderRecord; mode: AuthMode; settings: ShopSettings; onSent: () => void }) {
  const [reference, setReference] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => setError(""), [reference]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await sendPaymentRef(mode, order, reference);
      onSent();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not send that. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mb-5">
      {mode === "local" && (
        <p className="mb-4 rounded-2xl border border-amber-300/50 bg-amber-400/10 p-4 text-sm leading-relaxed text-amber-100">
          <strong>Preview only. Do not send money.</strong> The shop server is not running, so this order is saved in this
          browser and the shop will not receive it.
        </p>
      )}
      <div className="grid items-center gap-6 md:grid-cols-[280px_1fr]">
        <div className="text-center">
          {settings.qrImage ? (
            <>
              <img src={settings.qrImage} alt="Payment QR code" className="mx-auto w-full max-w-[280px] rounded-2xl bg-white p-3" />
              <a href={settings.qrImage} download="bloxxy-payment-qr" className="mt-2 inline-block text-sm text-cyan-300 underline-offset-4 hover:underline">
                Save QR image
              </a>
            </>
          ) : (
            <p className="rounded-2xl border border-dashed border-amber-300/50 p-8 text-sm text-amber-100">
              The shop has not added its payment QR yet.
            </p>
          )}
        </div>
        <form onSubmit={submit} noValidate className="space-y-4">
          <div>
            <p className="text-sm text-zinc-300">Pay exactly</p>
            <p className="price-num font-display text-5xl font-bold">{formatInr(order.amountInr)}</p>
          </div>
          <ol className="list-decimal space-y-1 pl-5 text-sm leading-relaxed text-zinc-300">
            <li>Scan the QR with any UPI app and enter the amount above.</li>
            <li>After paying, copy the UPI transaction ID (UTR) from the app.</li>
            <li>Send it here so the shop can match your payment.</li>
          </ol>
          <label className="block text-sm">
            <span className="mb-1 block text-zinc-300">UPI transaction ID (UTR)</span>
            <input
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              autoComplete="off"
              spellCheck={false}
              placeholder="12-digit number"
              className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-3 font-desk text-base"
            />
          </label>
          {error && (
            <p role="alert" className="rounded-xl border border-rose-300/40 bg-rose-400/10 px-3 py-2 text-sm text-rose-100">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={busy || !settings.qrImage}
            className="btn-primary flex w-full items-center justify-center gap-2 rounded-xl py-3.5 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy && <Spinner />}I have paid
          </button>
        </form>
      </div>
    </div>
  );
}
