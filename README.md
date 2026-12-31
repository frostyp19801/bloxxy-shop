# BLOXXY SHOP

Blox Fruits shop with UPI QR payments that the owner checks by hand. Runs entirely
on Cloudflare's free plan. **To put it online, follow [DEPLOY.md](DEPLOY.md).**

| Part | Technology | Where |
| --- | --- | --- |
| Website | React 19, TypeScript, Vite, Tailwind CSS | `src/` |
| Server | Cloudflare Worker, serves `/api/*` | `worker/` |
| Database | Cloudflare D1 | `migrations/` |
| Emails | Gmail over SMTP, or Brevo | `worker/mail.ts` |
| Settings | Cloudflare configuration | `wrangler.jsonc` |

## Commands

Needs Node.js 22.19 or newer.

| Command | What it does |
| --- | --- |
| `npm run cf:dev` | Runs the whole shop on your computer at <http://localhost:8787>. Copy `.dev.vars.example` to `.dev.vars` first |
| `npm test` | Runs the real Worker, database and emails locally and checks them |
| `npm run check` | Checks the types |
| `npm run build:live` | Builds the website for Cloudflare |
| `npm run build` | Builds a stand-alone preview that works without a server and stores everything in the browser |
| `npm run db:migrate` | Applies database changes to the live database |

## How an order works

1. The customer places an order and pays by scanning the QR.
2. They send their UPI transaction ID. The order shows **Checking payment**.
3. The owner finds the payment in their own UPI app, then presses **Payment
   received** in **Admin > Orders**. A transaction ID alone proves nothing.
4. The owner moves it to **Being prepared** and **Delivered**. The customer's order
   page updates by itself.

Every order has a 10% platform charge (`worker/shop.ts` and `src/lib/shop.ts`).
Starting prices are in `src/data/catalog.ts` and `worker/catalog.ts`; `npm test`
checks that they agree. Changes made in the admin desk are stored in D1.

## Security

- Prices always come from the server. Only the admin can change an order's status.
- Passwords never leave the browser. It stretches them with 600,000 rounds of
  PBKDF2 and sends the result, which the server salts and hashes again. The free
  plan has no computing time for that work on the server.
- Accounts exist only after the emailed code is entered.
- The admin desk needs the owner's email, password and secret key. The key lives
  only in Cloudflare's encrypted secrets.
- Attempts at logging in, codes, keys and orders are limited, counted in D1.
- There is no password reset. To reset an account, delete its row from the `users`
  table in the D1 Console and sign up again.

## Legal

Fan-run shop, not affiliated with Roblox or the Blox Fruits developers. Game
artwork belongs to its owners. You are responsible for holding the rights and
approvals needed to sell what you list.
