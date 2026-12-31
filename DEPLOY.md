# Put BLOXXY SHOP online for free

Everything here uses Cloudflare's **Free** plan and a free Gmail account. If
Cloudflare ever offers an upgrade or asks for a card, you can say no.

Your shop will live at `https://bloxxy-shop.<your-name>.workers.dev`.

## 1. Create the database tables

1. Open <https://dash.cloudflare.com> and go to **Storage & databases > D1 SQL
   database > bloxxy-shop-db**.
2. Copy the **Database ID**. You need it in step 2. It is not a password.
3. Open the **Console** tab.
4. Open `migrations/0001_init.sql` from this project in Notepad, copy all of it,
   paste it into the Console and press **Execute**.
5. Open the **Tables** tab. You should see 8 tables, such as `users` and
   `shop_orders`.

If the database already had tables from an earlier attempt, stop and check them
first: this file does not change tables that already exist.

## 2. Add your database ID

Open `wrangler.jsonc` in Notepad and replace `PASTE_YOUR_D1_DATABASE_ID_HERE`
with the Database ID you copied. Keep the quotes. Save.

## 3. Put the project on GitHub

1. Install [GitHub Desktop](https://desktop.github.com) and sign in.
2. **File > Clone repository**, choose `frostyp19801/bloxxy-shop`.
3. **Repository > Show in Explorer**. Delete everything in that folder except the
   hidden `.git` folder.
4. Unzip `bloxxy-shop.zip` and copy everything inside it into that folder.
5. In GitHub Desktop, type a summary such as `Move to Cloudflare`, press
   **Commit to main**, then **Push origin**.

## 4. Connect Cloudflare to GitHub

1. In Cloudflare, go to **Workers & Pages > Create** and choose to import a Git
   repository. Pick the **Workers** option, not Pages.
2. When GitHub asks, allow access to **only** the `bloxxy-shop` repository.
3. Use exactly these settings:

| Setting | Value |
| --- | --- |
| Project / Worker name | `bloxxy-shop` |
| Production branch | `main` |
| Build command | `npm run build:live` |
| Deploy command | `npx wrangler deploy` |
| Root directory | leave empty |
| Builds for non-production branches | off |

4. Press **Deploy** and wait for the green tick.

From now on, every push to `main` updates the live site by itself.

If an older Cloudflare **Pages** project is connected to the same repository,
disconnect it so the two do not both deploy.

## 5. Create a Gmail app password

Verification codes are sent from a Gmail account.

1. Turn on 2-Step Verification: <https://myaccount.google.com/security>
2. Create an app password: <https://myaccount.google.com/apppasswords>
3. Google shows 16 letters. You paste them into Cloudflare in the next step.

## 6. Add your secrets in Cloudflare

Open **Workers & Pages > bloxxy-shop > Settings > Variables and Secrets**. Add
each one with the type **Secret**, then press **Deploy**.

| Name | Value |
| --- | --- |
| `OWNER_EMAIL` | The email you will log in with as the owner |
| `ADMIN_SECRET_KEY` | A **new** admin key, 12 or more characters |
| `GMAIL_USER` | The Gmail address that sends the codes |
| `GMAIL_APP_PASSWORD` | The 16-letter app password from step 5 |

Do not add these under "Build variables", and never put them in GitHub or a chat.

## 7. Check it

Open `https://bloxxy-shop.<your-name>.workers.dev/api/health`. It should say:

```json
{"database":"ready","email":"configured","admin":"configured"}
```

(with a few other words around it).

## 8. Finish setting up the shop

1. Open the shop and press **Sign up** with your owner email. It asks for your
   admin key, then emails you a code.
2. Press **Admin > Settings**, upload your **payment QR**, and scan it with your
   phone to check your own name appears.
3. Paste a **Discord invite that never expires**.
4. Place a small test order from another device and confirm it in **Admin**.

## If something goes wrong

| What you see | What to do |
| --- | --- |
| Build fails, mentions `database_id` | Step 2: paste the Database ID and push again |
| Build fails, mentions the Worker name | The project in step 4 must be called `bloxxy-shop` |
| `"database":"tables missing..."` | Do step 1 again |
| `"email":"not configured"` | `GMAIL_USER` or `GMAIL_APP_PASSWORD` is missing in step 6 |
| "We could not send the verification email" | Open the Worker's **Logs**. `535` means the app password is wrong. If Gmail refuses Cloudflare, use Brevo below |
| "The admin key is not set up" | `ADMIN_SECRET_KEY` is shorter than 12 characters, or missing |
| Anything else | **Workers & Pages > bloxxy-shop > Logs** shows the error |

**Brevo instead of Gmail:** make a free account at <https://www.brevo.com>, verify
your `GMAIL_USER` address as a sender, create an API key, and add it as the secret
`BREVO_API_KEY`. The shop then uses Brevo by itself.

## What the free plan allows

| | Free allowance |
| --- | --- |
| Visits to the website itself | Unlimited |
| Shop actions (log in, order, status checks) | 100,000 a day |
| Database size | 500 MB |
| Verification emails | About 500 a day from Gmail; the shop stops at 400 |

If the daily limit is ever reached, the shop pauses until midnight UTC. You are
not charged.

## Backups

D1 keeps 7 days of history (**bloxxy-shop-db > Time Travel**). For a copy on your
computer, install [Node.js 22](https://nodejs.org), then run in the project folder:

```bash
npm install
npx wrangler login
npx wrangler d1 export bloxxy-shop-db --remote --output=backup.sql
```

## Later database changes

New changes go in new files, such as `migrations/0002_something.sql`. Run them in
the D1 Console, or with `npm run db:migrate` after `npx wrangler login`.
