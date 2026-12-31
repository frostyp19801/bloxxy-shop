import { useCallback, useEffect, useState } from "react";
import type { AuthMode } from "../lib/auth";
import { formatInr } from "../lib/money";
import { STATUS_META, adminListOrders, adminSetStatus, isConfirmed, type OrderRecord, type OrderStatus } from "../lib/orders";
import { cn } from "../utils/cn";
import { OrderLines, StatusChip } from "./OrderScreen";

type View = "check" | "active" | "all";

/** The admin checks each payment, then moves the order along. */
export function AdminOrders({ mode, onToast, onChanged }: { mode: AuthMode; onToast: (message: string) => void; onChanged: () => void }) {
  const [orders, setOrders] = useState<OrderRecord[] | null>(null);
  const [error, setError] = useState("");
  const [view, setView] = useState<View>("check");
  const [busy, setBusy] = useState("");

  const load = useCallback(async () => {
    try {
      setOrders(await adminListOrders(mode));
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load orders.");
    }
  }, [mode]);

  useEffect(() => {
    void load();
    // Only while the page is on screen, to stay well inside the free daily requests.
    const id = window.setInterval(() => document.visibilityState === "visible" && void load(), 15000);
    return () => window.clearInterval(id);
  }, [load]);

  async function setStatus(order: OrderRecord, status: OrderStatus) {
    setBusy(order.id);
    try {
      const next = await adminSetStatus(mode, order, status);
      setOrders((list) => list?.map((item) => (item.id === next.id ? next : item)) ?? null);
      onToast(`${order.id}: ${STATUS_META[status].label}.`);
      onChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : "Could not update that order.");
    } finally {
      setBusy("");
    }
  }

  const match: Record<View, (order: OrderRecord) => boolean> = {
    check: (order) => order.status === "checking",
    active: (order) => order.status === "paid" || order.status === "processing",
    all: () => true,
  };
  const list = orders ?? [];
  const shown = list.filter(match[view]);

  return (
    <div className="space-y-4">
      {mode === "local" && (
        <p className="rounded-2xl border border-amber-300/50 bg-amber-400/10 p-4 text-sm leading-relaxed text-amber-100">
          <strong>Preview.</strong> Without the shop server you only see orders made in this browser, not your customers' orders.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ["check", "Check payment"],
            ["active", "To deliver"],
            ["all", "All orders"],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={view === id}
            onClick={() => setView(id)}
            className={cn("rounded-full px-4 py-2 text-sm", view === id ? "bg-white text-black" : "border border-white/10 text-zinc-300")}
          >
            {label} ({list.filter(match[id]).length})
          </button>
        ))}
      </div>
      {error && <p role="alert" className="text-sm text-rose-300">{error}</p>}
      {orders && shown.length === 0 && (
        <p className="hud-card rounded-3xl p-8 text-zinc-400">{view === "check" ? "No payments waiting to be checked." : "No orders here."}</p>
      )}

      {shown.map((order) => (
        <article key={order.id} className="hud-card grid gap-5 rounded-3xl p-5 lg:grid-cols-[1fr_1fr]">
          <div className="space-y-3 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="font-desk text-base font-semibold">{order.id}</h3>
              <StatusChip status={order.status} />
            </div>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
              <dt className="text-zinc-400">Transaction ID</dt>
              <dd className="font-desk font-semibold">{order.paymentRef ?? "Not sent yet"}</dd>
              <dt className="text-zinc-400">Amount due</dt>
              <dd className="price-num font-semibold">{formatInr(order.amountInr)}</dd>
              <dt className="text-zinc-400">Roblox</dt>
              <dd>{order.customer.robloxUsername || "Not given"}</dd>
              <dt className="text-zinc-400">Customer</dt>
              <dd className="break-words">
                {[order.customer.name, order.customer.email, order.customer.contact].filter(Boolean).join(", ")}
              </dd>
              <dt className="text-zinc-400">Placed</dt>
              <dd>{new Date(order.createdAt).toLocaleString("en-IN")}</dd>
              {order.note && (
                <>
                  <dt className="text-zinc-400">Note</dt>
                  <dd className="break-words">{order.note}</dd>
                </>
              )}
            </dl>
          </div>
          <div className="space-y-4">
            <OrderLines order={order} />
            {isConfirmed(order.status) || order.status === "cancelled" ? (
              <label className="block text-sm">
                <span className="mb-1 block text-zinc-300">Order status</span>
                <select
                  value={order.status}
                  disabled={busy === order.id}
                  onChange={(e) => setStatus(order, e.target.value as OrderStatus)}
                  className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2.5"
                >
                  {order.paidAt && <option value="paid">Payment confirmed</option>}
                  {order.paidAt && <option value="processing">Being prepared</option>}
                  {order.paidAt && <option value="delivered">Delivered</option>}
                  <option value="cancelled">Cancelled</option>
                  <option value="checking">Undo: check payment again</option>
                </select>
              </label>
            ) : (
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy === order.id}
                  onClick={() => setStatus(order, "paid")}
                  className="rounded-xl bg-emerald-300 px-4 py-2.5 text-sm font-semibold text-black hover:brightness-110 disabled:opacity-50"
                >
                  Payment received
                </button>
                {order.status === "checking" && (
                  <button
                    type="button"
                    disabled={busy === order.id}
                    onClick={() => setStatus(order, "rejected")}
                    className="rounded-xl border border-rose-300/50 px-4 py-2.5 text-sm text-rose-100 hover:bg-rose-400/10 disabled:opacity-50"
                  >
                    Payment not found
                  </button>
                )}
                <button
                  type="button"
                  disabled={busy === order.id}
                  onClick={() => window.confirm(`Cancel ${order.id}?`) && setStatus(order, "cancelled")}
                  className="rounded-xl px-4 py-2.5 text-sm text-zinc-300 hover:text-white disabled:opacity-50"
                >
                  Cancel order
                </button>
              </div>
            )}
          </div>
        </article>
      ))}
    </div>
  );
}
