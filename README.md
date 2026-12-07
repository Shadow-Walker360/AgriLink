# AgriLink

A produce marketplace for farmers and buyers in Uasin Gishu and Nandi. Buyers see what produce really sold for, make offers, and pay by M-Pesa (Buy Goods). The farmer is paid after the buyer confirms the goods arrived. Farmers on basic phones can list and check prices over USSD.

One Node process serves both the website (a company landing page at `/`, and the marketplace at `/market`) and the API, with PostgreSQL for data. No Docker is needed.

```
api/    NestJS, TypeScript, PostgreSQL (Drizzle). The API, the payment logic, USSD, admin
web/    React and TypeScript. The website for farmers, buyers and admin
docs/   State machines and how the money moves
```

## What it does

- **Farmers:** register, list produce with a price, reply to offers (accept, counter, decline), dispatch, record what was delivered, and see orders.
- **Buyers:** browse and filter, see a live price board of real sold prices beside asking prices, make offers, pay by STK Push, confirm receipt (fully or partly), report problems.
- **M-Pesa:** real Daraja STK Push for a Buy Goods till, confirmed by a callback and double-checked with a query to Safaricom, with a background job that resolves anything left unclear.
- **Admin:** pay farmers and refund buyers (recording the M-Pesa receipt), rule on disputes, review payments that could not be confirmed automatically, verify or suspend people, and see a balance check of the whole ledger.
- **USSD:** farmers register, list produce, see their listings and orders, and check prices from any phone.
- **English and Swahili** for the main screens.
- **Search ready:** page titles and descriptions, share previews for WhatsApp, structured data, `robots.txt` and sitemaps. See [Search visibility and launch](docs/seo-and-launch.md) for the domain and Google Search Console checklist.

## Set up on Windows 10

You need Node.js 20 or newer and PostgreSQL. This works on a machine with 4 GB of RAM: the running app uses about 100 MB, and PostgreSQL's defaults are fine.

1. **Install** [Node.js LTS](https://nodejs.org) and [PostgreSQL for Windows](https://www.postgresql.org/download/windows/). Remember the password you give the `postgres` user.
2. **Create two databases.** Open "SQL Shell (psql)" from the Start menu and run:
   ```sql
   CREATE DATABASE agrilink;
   CREATE DATABASE agrilink_test;
   ```
   The second is for the automated tests. They erase everything in the database they use, and they refuse to run unless its name contains "test".
3. **Create your settings file.** In PowerShell, from the project folder:
   ```powershell
   copy api\.env.example api\.env
   notepad api\.env
   ```
   Set `DATABASE_URL` (with your password) and `JWT_SECRET`. Generate a secret with:
   ```powershell
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```
4. **Install, build, create tables, create the first admin:**
   ```powershell
   npm run setup
   npm run build
   npm run migrate
   npm run create-admin -- "Your Name" 0712345678 "a password of at least 12 characters"
   ```
5. **Start it** and open http://localhost:3000:
   ```powershell
   npm start
   ```

M-Pesa is optional while you are looking around. Until it is configured the app refuses to take payments instead of pretending to.

### Working on the code

Run these in two PowerShell windows. The website reloads as you edit and talks to the API through a proxy.

```powershell
npm run dev:api
npm run dev:web      # opens on http://localhost:5173
```

Tests (use a separate database, see step 2). Put the test database in the environment first:

```powershell
$env:DATABASE_URL = "postgresql://postgres:YOUR_PASSWORD@localhost:5432/agrilink_test"
npm test
```

109 tests cover the database rules, sign-in, listings, offers, orders, payments, settlement, disputes, admin and USSD. Close other heavy programs while they run on a 4 GB machine.

## Settings (`api/.env`)

| Name | Needed | Meaning |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `JWT_SECRET` | yes | At least 32 random characters |
| `PORT` | no | Defaults to 3000 |
| `NODE_ENV` | no | `development` (default), `staging` or `production` |
| `DATABASE_SSL` | no | `disable` (default), `require` or `verify`. Hosted databases usually need `require` |
| `SITE_URL` | in staging and production | Public address of the site, such as `https://agrilink.co.ke`. Drives search tags, `robots.txt` and the sitemaps |
| `TRUST_PROXY` | no | `true` when a proxy or host forwards the real visitor address |
| `CORS_ORIGINS` | no | Leave empty: the API serves the website itself |
| `MPESA_ENV` | for payments | `sandbox` or `production` |
| `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET` | for payments | From your Daraja app |
| `MPESA_SHORTCODE` | for payments | The store (head office) number your till belongs to |
| `MPESA_TILL` | for payments | The Buy Goods till number that receives the money |
| `MPESA_PASSKEY` | for payments | From Daraja |
| `MPESA_CALLBACK_BASE_URL` | for payments | Public HTTPS address of this app, no trailing slash |
| `MPESA_CALLBACK_SECRET` | for payments | 24 or more random characters, becomes part of the callback address |
| `MPESA_CALLBACK_IPS` | no | Comma-separated Safaricom addresses allowed to call back |
| `USSD_SECRET` | for USSD | 24 or more random characters, part of the USSD callback address |
| `ORDER_PAYMENT_WINDOW_MINUTES` | no | How long an unpaid order holds its stock. Default 30 |

In production the app will not start without the M-Pesa settings, and `MPESA_ENV` must be `production`.

## Going live with M-Pesa

The payment code has been tested against a local stand-in that follows Daraja's documented formats, not against Safaricom itself. Do these checks yourself before real money moves.

1. Create an app on the Safaricom Daraja developer portal and copy the sandbox consumer key, secret, shortcode and passkey into `api/.env`.
2. Daraja must reach your callback, so the app needs a public HTTPS address. For a sandbox test from your own computer, use a tunnelling tool and put the address in `MPESA_CALLBACK_BASE_URL`.
3. Create a buyer and a farmer, make a listing, make and accept an offer, then pay a small amount. Check that the page says "Check your phone", that the order becomes Paid after you enter the PIN, and that Admin, then Books, shows the entry.
4. Try the failure cases on your phone: cancel the prompt, enter a wrong PIN, and let it time out. Each should show a clear message and let the buyer try again.
5. For live use, move to your approved production credentials, set `MPESA_ENV=production`, and repeat the test with a small real payment.

Your Buy Goods till receives the money. If AgriLink holds buyers' money until delivery is confirmed, discuss with a lawyer or your institution whether the till must belong to an authorised payment provider. The design documents raise this question, and it is not a software setting.

## USSD

Create a USSD service with Africa's Talking (or a similar gateway that posts `sessionId`, `phoneNumber` and `text`) and set its callback address to
`https://YOUR-ADDRESS/api/v1/webhooks/ussd/YOUR_USSD_SECRET`. A short code needs the operator's approval. Until then the sandbox simulator works for testing.

## Putting it online

The full guide is [docs/deployment.md](docs/deployment.md): a managed platform or your own Ubuntu server, a staging stage with Safaricom's sandbox, then going live. A summary follows.

The app is one Node process plus PostgreSQL, so either of these works.

**A hosting service with Node support and managed PostgreSQL.** Set the build command to `npm run setup && npm run build`, the command that runs before each release to `npm run migrate`, and the start command to `npm start`. Add the settings above. Choose a plan that stays running: a service that sleeps when idle will miss M-Pesa callbacks. Set `TRUST_PROXY=true`.

**Your own Linux server.** Install Node 20+ and PostgreSQL, clone the project, follow the steps above, and keep it running with a process manager such as `pm2 start "npm start" --name agrilink`. Put Caddy or nginx in front for HTTPS and set `TRUST_PROXY=true`.

Either way: use HTTPS, keep `.env` out of version control, and take a nightly backup with `pg_dump`.

## Running it day to day

Open Admin each day. The red numbers show what needs you:

- **Pay farmers:** send each farmer their money from the till by M-Pesa, then enter the M-Pesa receipt. The order closes.
- **Refunds:** the same, for buyers.
- **Disputes:** read what each side reported, then refund the buyer or pay the seller.
- **Payments to review:** payments the system could not confirm. Check the till statement for a matching amount and phone number before confirming.
- **Books:** should always say the books balance. Compare the till balance with the MPESA_CLEARING line at the end of each day.

## Security

The full list of controls, threats and known gaps is in [docs/security.md](docs/security.md). In short: passwords use Argon2id. Sessions are short-lived with rotating refresh tokens, and a refresh token used twice ends that whole session. Accounts lock after repeated failed sign-ins. All input is validated and unknown fields are rejected. Posted ledger entries, the audit log and status history cannot be changed or deleted, even by the app. Callbacks are protected by a secret path, optional address checks, and a confirmation query to Safaricom. A suspended account stops working immediately. Sign-in tokens live in the browser's local storage, which is common for this design and is why the site sends strict security headers and no third-party scripts.

## Where this differs from the design documents

Be ready to say these in your submission.

- **Drizzle instead of Prisma** for the data layer, for engineering reasons recorded in [ADR 0001](docs/adr/0001-drizzle-orm-and-sql-migrations.md). The tables and rules follow the design.
- **Personal accounts only.** No organisation or cooperative workspaces yet.
- **Not built:** row-level security, multi-factor sign-in, the transaction PIN, live chat, the AI assistant, KYC provider checks (verification is an admin decision), the transporter, input and traceability modules, and Capacitor mobile builds. The responsive website works on phones, and USSD covers basic phones.
- **Payouts are recorded, not sent.** The admin sends farmer payouts and refunds by M-Pesa and records the receipt. Automating them needs Daraja B2C approval.
- **No SMS notifications yet.** People see offers and orders in the app, or by USSD. SMS is the next feature.
- **Fee model:** the buyer pays a 2% fee on top, so the farmer receives the full goods value.

## Documentation

Start with [docs/README.md](docs/README.md). It links the architecture, decision records, data model, API reference, state machines, money flow, security, operations, testing and development guide. Changes are listed in [CHANGELOG.md](CHANGELOG.md).
