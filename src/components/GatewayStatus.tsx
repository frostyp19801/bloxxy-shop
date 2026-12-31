import type { GatewayStatus } from "../lib/payments";
import { cn } from "../utils/cn";

export function LockIcon({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className={className} aria-hidden="true">
      <rect x="4" y="10.5" width="16" height="10" rx="2.5" />
      <path d="M8 10.5V7.5a4 4 0 0 1 8 0v3" strokeLinecap="round" />
      <circle cx="12" cy="15.5" r="1.4" fill="currentColor" stroke="none" />
    </svg>
  );
}

export function Spinner({ className = "h-4 w-4" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("animate-spin", className)} aria-hidden="true">
      <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="2.5" opacity="0.25" fill="none" />
      <path d="M21 12a9 9 0 0 0-9-9" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" fill="none" />
    </svg>
  );
}

/** Compact gateway indicator for the navigation bar. */
export function GatewayBadge({ status, onClick }: { status: GatewayStatus; onClick: () => void }) {
  const live = status.online && status.credentialsReady && status.mode === "live";
  const test = status.online && status.credentialsReady && status.mode === "test";

  const tone = status.checking
    ? "border-white/15 text-zinc-300"
    : live
      ? "border-emerald-300/45 text-emerald-100"
      : test
        ? "border-cyan-300/45 text-cyan-100"
        : "border-amber-300/45 text-amber-100";

  const label = status.checking
    ? "Checking gateway"
    : live
      ? "Razorpay Live"
      : test
        ? "Razorpay Test"
        : status.online
          ? "Keys missing"
          : "Gateway offline";

  return (
    <button
      type="button"
      onClick={onClick}
      title="Payment gateway status and setup"
      className={cn(
        "inline-flex items-center gap-2 rounded-full border bg-black/40 px-3 py-1.5 font-desk text-[10px] uppercase tracking-[0.16em] transition hover:brightness-125",
        tone,
      )}
    >
      <span
        className={cn(
          "h-1.5 w-1.5 rounded-full",
          status.checking ? "bg-zinc-400" : live ? "bg-emerald-300 live-dot" : test ? "bg-cyan-300 live-dot" : "bg-amber-300",
        )}
      />
      {label}
    </button>
  );
}

/** Full setup / diagnostics panel. */
export function GatewayPanel({
  status,
  onRecheck,
  onClose,
}: {
  status: GatewayStatus;
  onRecheck: () => void;
  onClose: () => void;
}) {
  const rows: [string, string, boolean][] = [
    ["API reachable", status.online ? "Yes" : "No", status.online],
    ["Mode", status.mode === "unconfigured" ? "Not set" : status.mode.toUpperCase(), status.mode !== "unconfigured"],
    ["Test keys loaded", status.credentialsReady ? "Yes" : "No", status.credentialsReady],
    ["Webhook secret", status.webhookConfigured ? "Configured" : "Not set", status.webhookConfigured],
    ["Publishable key", status.keyId ? `${status.keyId.slice(0, 13)}…` : "Not issued to browser", Boolean(status.keyId)],
    ["Secret key", "Server-side only", true],
  ];

  return (
    <div className="overlay-in fixed inset-0 z-50 flex items-end justify-center p-3 sm:items-center sm:p-6">
      <button aria-label="Close" className="absolute inset-0 bg-black/75 backdrop-blur-sm" onClick={onClose} />
      <div
        role="dialog"
        aria-modal="true"
        className="panel-in hud-card relative max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-3xl p-5 sm:p-7"
      >
        <div className="mb-5 flex items-start justify-between gap-4">
          <div>
            <p className="font-desk text-[10px] uppercase tracking-[0.28em] text-cyan-300">Payments</p>
            <h2 className="font-display text-2xl font-bold sm:text-3xl">Gateway status</h2>
          </div>
          <button onClick={onClose} className="rounded-full border border-white/10 px-3 py-1.5 text-sm text-zinc-300">
            Close
          </button>
        </div>

        <dl className="grid gap-2 sm:grid-cols-2">
          {rows.map(([label, value, good]) => (
            <div key={label} className="flex items-center justify-between gap-3 rounded-2xl border border-white/8 bg-white/[0.03] px-3 py-2.5">
              <dt className="text-sm text-zinc-400">{label}</dt>
              <dd className={cn("font-desk text-xs", good ? "text-emerald-200" : "text-amber-200")}>{value}</dd>
            </div>
          ))}
        </dl>

        {!status.online && (
          <div className="mt-5 rounded-2xl border border-amber-300/35 bg-amber-400/[0.07] p-4">
            <p className="font-display text-lg font-bold text-amber-100">Backend not running</p>
            <p className="mt-1 text-sm leading-relaxed text-amber-50/85">
              The shop is being served as a static page, so orders cannot be created or signatures verified.
              Checkout stays usable in a clearly-labelled sandbox that never marks anything as paid.
            </p>
            <ol className="mt-3 space-y-2 text-sm text-zinc-200">
              <li>
                <span className="font-desk text-cyan-300">1.</span> Copy <code className="rounded bg-black/50 px-1.5 py-0.5 font-desk text-xs">.env.example</code> to{" "}
                <code className="rounded bg-black/50 px-1.5 py-0.5 font-desk text-xs">.env</code> and add your <strong>test</strong> keys.
              </li>
              <li>
                <span className="font-desk text-cyan-300">2.</span> Start the API:{" "}
                <code className="rounded bg-black/50 px-1.5 py-0.5 font-desk text-xs">node server/index.js</code>
              </li>
              <li>
                <span className="font-desk text-cyan-300">3.</span> Run the shop with{" "}
                <code className="rounded bg-black/50 px-1.5 py-0.5 font-desk text-xs">npm run dev</code>, or build and let the API serve{" "}
                <code className="rounded bg-black/50 px-1.5 py-0.5 font-desk text-xs">dist/</code>.
              </li>
            </ol>
          </div>
        )}

        {status.online && !status.credentialsReady && (
          <div className="mt-5 rounded-2xl border border-amber-300/35 bg-amber-400/[0.07] p-4 text-sm text-amber-50">
            {status.liveBlocked
              ? "Live keys were detected but ALLOW_LIVE_MODE is not true, so payments are refused. Set test keys to continue."
              : "The API is running but RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET are missing. Add them to the server environment and restart."}
          </div>
        )}

        <div className="mt-5 rounded-2xl border border-white/8 bg-white/[0.02] p-4 text-xs leading-relaxed text-zinc-400">
          <p className="mb-1 font-desk uppercase tracking-[0.18em] text-zinc-500">How a payment is trusted</p>
          The browser sends product ids only. The server prices the cart, creates the Razorpay order, and keeps the
          secret. After Checkout returns, the server recomputes{" "}
          <code className="font-desk text-cyan-200">HMAC_SHA256(order_id|payment_id, key_secret)</code>, compares it in
          constant time, re-fetches the payment from Razorpay, and only then marks the order paid. A signed webhook
          reconciles anything the browser misses.
        </div>

        <button
          type="button"
          onClick={onRecheck}
          className="mt-5 inline-flex items-center gap-2 rounded-xl border border-cyan-300/40 px-4 py-2.5 text-sm text-cyan-50 hover:bg-cyan-400/10"
        >
          {status.checking ? <Spinner /> : null}
          Re-check connection
        </button>
      </div>
    </div>
  );
}
