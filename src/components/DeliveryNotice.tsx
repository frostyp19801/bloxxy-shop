import type { PricedLine } from "../lib/shop";

/** How each kind of item in the order gets to the customer. Only shows what applies. */
export function DeliveryNotice({ items, discordUrl, username }: { items: PricedLine[]; discordUrl: string; username?: string }) {
  const names = (kind: PricedLine["delivery"]) => items.filter((line) => line.delivery === kind).map((line) => line.name).join(", ");
  const permanent = names("permanent");
  const direct = names("username");
  const ticket = names("ticket");
  const account = username ? <strong>{username}</strong> : "your Roblox account";

  return (
    <div className="space-y-2.5 text-sm leading-relaxed">
      {permanent && (
        <div className="rounded-2xl border border-violet-300/40 bg-violet-400/10 p-4">
          <p className="font-display text-base font-bold text-violet-100">Permanent fruits: delivered in 3-4 hours</p>
          <p className="mt-1 text-zinc-200">
            {permanent} will be sent to {account} within 3-4 hours of your payment being confirmed.
            {!username && " You must submit your Roblox username below."}
          </p>
        </div>
      )}
      {direct && (
        <div className="rounded-2xl border border-cyan-300/30 bg-cyan-400/[0.07] p-4">
          <p className="font-display text-base font-bold text-cyan-100">Gamepasses and chromatic boxes</p>
          <p className="mt-1 text-zinc-200">
            {direct} will be sent to {account} once your payment is confirmed.
          </p>
        </div>
      )}
      {ticket && (
        <div className="rounded-2xl border border-indigo-300/40 bg-indigo-400/10 p-4">
          <p className="font-display text-base font-bold text-indigo-100">Physical items: collect through Discord</p>
          <p className="mt-1 text-zinc-200">
            To receive {ticket}, join our Discord server and make a ticket with your order number.
          </p>
          {discordUrl ? (
            <a
              href={discordUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="mt-3 inline-flex rounded-xl bg-[#5865f2] px-4 py-2.5 font-semibold text-white hover:brightness-110"
            >
              Join the Discord server
            </a>
          ) : (
            <p className="mt-2 text-amber-200">The shop has not added its Discord link yet.</p>
          )}
        </div>
      )}
    </div>
  );
}
