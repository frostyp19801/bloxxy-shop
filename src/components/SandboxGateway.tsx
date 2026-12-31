import { useState } from "react";
import { formatInr } from "../lib/money";
import type { PricedLine } from "../lib/payments";
import { Spinner } from "./GatewayStatus";

/**
 * Offline simulator. Deliberately NOT styled like Razorpay and labelled on
 * every surface, so nobody can mistake it for a real gateway. It can only ever
 * produce an `unverified` sandbox record — it has no path to `paid`.
 */
export function SandboxGateway({
  amountInr,
  subtotalInr,
  feeInr,
  feePercent,
  items,
  onCancel,
  onSettle,
}: {
  amountInr: number;
  subtotalInr: number;
  feeInr: number;
  feePercent: number;
  items: PricedLine[];
  onCancel: () => void;
  onSettle: (outcome: "success" | "failure") => void;
}) {
  const [running, setRunning] = useState<null | "success" | "failure">(null);

  function run(outcome: "success" | "failure") {
    setRunning(outcome);
    window.setTimeout(() => onSettle(outcome), 1400);
  }

  return (
    <div className="overlay-in fixed inset-0 z-[55] flex items-end justify-center bg-black/80 p-3 sm:items-center sm:p-6">
      <div className="panel-in relative w-full max-w-md overflow-hidden rounded-3xl border-2 border-dashed border-amber-300/60 bg-[#12100a] p-5 sm:p-6">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.06]"
          style={{
            backgroundImage:
              "repeating-linear-gradient(45deg, #fbbf24 0 14px, transparent 14px 28px)",
          }}
        />
        <div className="relative">
          <div className="flex items-center gap-2">
            <span className="rounded-md bg-amber-300 px-2 py-0.5 font-desk text-[10px] font-bold uppercase tracking-[0.16em] text-black">
              Simulator
            </span>
            <span className="font-desk text-[10px] uppercase tracking-[0.18em] text-amber-200/80">Not Razorpay</span>
          </div>

          <h3 className="font-display mt-3 text-2xl font-extrabold text-amber-50">Offline payment sandbox</h3>
          <p className="mt-2 text-sm leading-relaxed text-amber-100/80">
            The payments backend is not running, so no Razorpay order can be created and no signature can be
            verified. This screen only exercises the checkout UI. Nothing is charged and the result is stored as{" "}
            <strong>unverified</strong>.
          </p>

          <div className="mt-4 rounded-2xl border border-amber-300/25 bg-black/40 p-3">
            <p className="font-desk text-[10px] uppercase tracking-[0.18em] text-amber-200/70">Simulated total</p>
            <p className="price-num font-display text-3xl font-extrabold text-amber-50">{formatInr(amountInr)}</p>
            <ul className="mt-2 space-y-1 text-xs text-amber-100/70">
              {items.map((l) => (
                <li key={l.id} className="flex justify-between gap-3">
                  <span>
                    {l.name} × {l.qty}
                  </span>
                  <span className="price-num">{formatInr(l.lineInr)}</span>
                </li>
              ))}
            </ul>
            <dl className="mt-2 space-y-1 border-t border-amber-300/20 pt-2 text-xs text-amber-100/70">
              <div className="flex justify-between gap-3">
                <dt>Subtotal</dt>
                <dd className="price-num">{formatInr(subtotalInr)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt>Platform charge ({feePercent}%)</dt>
                <dd className="price-num">{formatInr(feeInr)}</dd>
              </div>
            </dl>
          </div>

          {running ? (
            <div className="mt-5 flex items-center justify-center gap-3 rounded-xl border border-amber-300/30 bg-black/40 py-4 text-sm text-amber-100">
              <Spinner className="h-5 w-5" />
              Simulating {running === "success" ? "a successful" : "a failed"} payment…
            </div>
          ) : (
            <div className="mt-5 grid gap-2">
              <button
                onClick={() => run("success")}
                className="rounded-xl border border-amber-300/50 bg-amber-300/15 py-3 text-sm font-semibold text-amber-50 hover:bg-amber-300/25"
              >
                Simulate successful payment
              </button>
              <button
                onClick={() => run("failure")}
                className="rounded-xl border border-rose-300/40 bg-rose-400/10 py-3 text-sm font-medium text-rose-100 hover:bg-rose-400/20"
              >
                Simulate failed payment
              </button>
              <button onClick={onCancel} className="py-2 text-sm text-amber-100/70 hover:text-amber-50">
                Cancel
              </button>
            </div>
          )}

          <p className="mt-4 border-t border-amber-300/20 pt-3 text-[11px] leading-relaxed text-amber-100/60">
            To take real test payments, add your <code className="font-desk">rzp_test_</code> keys to{" "}
            <code className="font-desk">.env</code> and run <code className="font-desk">node server/index.js</code>.
          </p>
        </div>
      </div>
    </div>
  );
}
