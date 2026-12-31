import { formatInr } from "../lib/money";
import type { OrderRecord } from "../lib/orders";
import { ModalFrame } from "./bits";
import { StatusChip } from "./OrderScreen";

export function OrdersPanel({
  orders,
  onView,
  onClose,
  onBrowse,
}: {
  orders: OrderRecord[];
  onView: (id: string) => void;
  onClose: () => void;
  onBrowse: () => void;
}) {
  return (
    <ModalFrame title="My orders" onClose={onClose} wide>
      {orders.length === 0 ? (
        <div className="py-10 text-center">
          <p className="font-display text-xl font-bold">No orders yet</p>
          <p className="mt-1 text-sm text-zinc-400">Orders you place show up here with their status.</p>
          <button type="button" onClick={onBrowse} className="btn-ghost mt-5 rounded-full border border-cyan-300/40 px-5 py-2.5 text-sm text-cyan-50">
            Browse items
          </button>
        </div>
      ) : (
        <ul className="divide-y divide-white/10">
          {orders.map((order) => (
            <li key={order.id} className="flex flex-wrap items-center gap-x-4 gap-y-3 py-4">
              <div className="min-w-[12rem] flex-1">
                <p className="font-medium">{order.items.map((line) => `${line.name} × ${line.qty}`).join(", ")}</p>
                <p className="mt-0.5 font-desk text-xs text-zinc-400">
                  {order.id} · {new Date(order.createdAt).toLocaleDateString("en-IN")}
                </p>
              </div>
              <StatusChip status={order.status} />
              <span className="price-num font-semibold">{formatInr(order.amountInr)}</span>
              <button type="button" onClick={() => onView(order.id)} className="btn-ghost rounded-xl border border-cyan-300/40 px-4 py-2 text-sm text-cyan-50">
                View order
              </button>
            </li>
          ))}
        </ul>
      )}
    </ModalFrame>
  );
}
