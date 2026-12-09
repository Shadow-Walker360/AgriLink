# AgriLink

**A farm-produce marketplace for farmers and buyers in Uasin Gishu and Nandi, Kenya.** Buyers see what produce really sold for, agree a price directly with the farmer, and pay by M-Pesa. The farmer is paid after the buyer confirms the goods arrived. Farmers without a smartphone can list produce over USSD.

## Live application

> **Replace before submitting.** Fill in the real addresses once the app is deployed, and delete this note.

| What | Address |
|---|---|
| Website (frontend) | `https://agrilink-40fk.onrender.com` |
| API (backend) | `https://agrilink-40fk.onrender.com/api/v1` (the same server) |
| Health check | `https://agrilink-40fk.onrender.com/api/v1/health` |
| Demo accounts | Phone numbers and password are in the submission document. See [Demo data](#demo-data) |

The frontend and backend are one deployable: a single Node process serves the website and the API, so both are reachable at the same address. See [DEPLOYMENT.md](DEPLOYMENT.md).

## The problem

Smallholder farmers in the Eldoret region sell to middlemen who know prices the farmer does not. Buyers cannot see what produce really sells for, deals are agreed by phone with no record, and payment on delivery is a risk for both sides. Many farmers do not have smartphones or reliable data.

AgriLink gives both sides the same information and a safe way to pay:

- **Visible prices.** A price board shows what each crop actually sold for in the last 30 days, kept apart from what sellers are asking today.
- **A written deal.** Offers and counteroffers are kept as a full history. An accepted offer becomes an order with the price, quantity and fee fixed.
- **Safer payment.** The buyer pays by M-Pesa STK Push. The farmer is paid once the buyer confirms what arrived, and a dispute freezes the money until an administrator decides.
- **Works on a basic phone.** Farmers can register, list produce, see orders and check prices over USSD.

## Screenshots

| Market and price board | Market on a phone |
|---|---|
| ![Market with the price board](docs/screenshots/market-desktop.png) | ![Market on a phone](docs/screenshots/market-mobile.png) |

| Making an offer | Farmer replying to offers (phone) |
|---|---|
| ![Offer form with cost estimate](docs/screenshots/offer-form-desktop.png) | ![Farmer's offers on a phone](docs/screenshots/farmer-offers-mobile.png) |

| Order waiting for payment | Waiting for the M-Pesa PIN |
|---|---|
| ![Order awaiting payment](docs/screenshots/order-awaiting-payment-desktop.png) | ![Waiting for the M-Pesa PIN](docs/screenshots/order-waiting-for-pin-desktop.png) |

| Paid order with receipt | Buyer confirms what arrived |
|---|---|
| ![Paid order](docs/screenshots/order-paid-desktop.png) | ![Buyer accepting part of a delivery](docs/screenshots/buyer-confirm-desktop.png) |

| Farmer listing produce (phone) | Farmer's order (phone) |
|---|---|
| ![Sell form on a phone](docs/screenshots/sell-form-mobile.png) | ![Farmer's order on a phone](docs/screenshots/farmer-order-mobile.png) |

| Admin overview | Paying a farmer |
|---|---|
| ![Admin overview](docs/screenshots/admin-overview-desktop.png) | ![Admin paying a farmer](docs/screenshots/admin-pay-farmer-desktop.png) |

| The ledger balance check |
|---|
| ![The books balance](docs/screenshots/admin-books-desktop.png) |

The company landing page, at `/`, is not shown here because its photographs load from Unsplash.

## Features

### For farmers

- Register, then list produce with crop, grade, quantity, price, location and an optional farm and harvest date.
- Edit price or quantity (two edits cannot overwrite each other), pause, resume or withdraw a listing.
- Reply to offers: accept, counter or decline. Accepting reserves the stock.
- Dispatch an order, record the weight delivered, and see when the buyer confirms.
- Use USSD from any phone to register, list produce, see listings and orders, and check prices.

### For buyers

- Browse and filter produce by crop, county, price and quantity, sorted by newest or price.
- See sold prices beside asking prices on the price board.
- Make offers and counteroffers, with a live estimate of the cost and the fee.
- Pay by M-Pesa STK Push and watch the order update by itself.
- Confirm what arrived, in full or in part, and report a problem.

### For administrators

- A single overview of what needs attention.
- Pay farmers and refund buyers (recording the M-Pesa receipt), rule on disputes, review payments the system could not confirm, verify or suspend people, and check that the ledger balances.

### Across the product

- English and Swahili on the main screens, responsive from phone to desktop, accessible forms and focus handling.
- Search-ready: titles and descriptions per page, share previews, structured data, `robots.txt` and sitemaps ([details](docs/seo-and-launch.md)).
- A company landing page at `/` with sign in and create account.

## Advanced feature: M-Pesa payments with a double-entry ledger

The advanced feature is a complete, safe payment flow, not a button:

- **M-Pesa Buy Goods STK Push** through Safaricom Daraja: an idempotent start (a double tap never prompts the phone twice), a protected callback, a verification query before any success is trusted, and a background job that settles anything left unclear.
- **A double-entry ledger** where every entry balances and posted rows cannot be edited or deleted, enforced by the database itself.
- **Settlement, refunds and disputes** that move money correctly when a buyer accepts only part of a delivery, a dispute is ruled, or money arrives after an order was cancelled.
- **USSD access** for farmers on basic phones.

Where to look: [money flow](docs/money-flow.md), [payment decision record](docs/adr/0004-payment-confirmation-strategy.md), `api/src/payments`, `api/src/ledger`, `api/src/settlements`, `api/src/ussd`.

## Tech stack

| Layer | Technology |
|---|---|
| Backend (`api/`) | NestJS 11, TypeScript (strict), REST API |
| Database | PostgreSQL, Drizzle ORM, versioned SQL migrations ([why Drizzle](docs/adr/0001-drizzle-orm-and-sql-migrations.md)) |
| Frontend (`client/`) | React 18, TypeScript, Vite, React Router, hand-written CSS with self-hosted fonts |
| Payments | Safaricom Daraja (STK Push and STK query) |
| USSD | Africa's Talking compatible webhook |
| Security | Argon2id, short-lived JWT access tokens with rotating refresh tokens, Helmet, rate limiting, input validation |
| Testing | Jest and ts-jest, Supertest, a strict local stand-in for Daraja |
| Tooling | Prettier, GitHub Actions CI |

## Architecture

```
 Browser (React)   Farmer on a basic phone (USSD)
        |                     |
        v                     v
 +----------------------------------------------+        +-------------------+
 |  One Node process (NestJS)                   | -----> |  Safaricom Daraja |
 |  web app | REST API | webhooks | housekeeping| <----- |  (STK Push)       |
 +----------------------------------------------+        +-------------------+
                      |
                      v
                 PostgreSQL
```

More in [docs/architecture.md](docs/architecture.md).

## Project structure

```
agrilink/
├── api/                       NestJS backend
│   ├── src/
│   │   ├── auth/              sign-in, refresh-token rotation, role guard
│   │   ├── listings/ farms/   produce and farms
│   │   ├── offers/ orders/    negotiation, orders, delivery
│   │   ├── payments/ mpesa/   STK Push, callbacks, re-check job
│   │   ├── ledger/ settlements/ refunds/ disputes/
│   │   ├── admin/ market/ ussd/ audit/ web/
│   │   ├── db/                schema, migration runner, scripts
│   │   └── **/*.spec.ts       unit tests
│   ├── migrations/            versioned SQL
│   └── test/*.e2e-spec.ts     end-to-end tests
├── client/                    React frontend
│   └── src/ components/ pages/ lib/
├── docs/                      architecture, decisions, API, security, operations, screenshots, Postman collection
├── README.md
├── DEPLOYMENT.md
└── CONTRIBUTIONS.md
```

## Setup

You need Node.js 20 or newer and PostgreSQL. Full Windows steps, with troubleshooting, are in [docs/development.md](docs/development.md); the short version:

```
createdb agrilink
createdb agrilink_test
copy api\.env.example api\.env      (then fill in DATABASE_URL and JWT_SECRET)
npm run setup
npm run build
npm run migrate
npm run create-admin -- "Your Name" 0712345678 "a password of at least 12 characters"
npm start
```

Open http://localhost:3000. The landing page is at `/` and the marketplace at `/market`.

For development with reloading, run `npm run dev:api` and `npm run dev:client` in two terminals and open http://localhost:5173.

### Settings

All settings are environment variables in `api/.env`, explained in `api/.env.example`.

| Name | Needed | Meaning |
|---|---|---|
| `DATABASE_URL` | yes | PostgreSQL connection string |
| `JWT_SECRET` | yes | At least 32 random characters |
| `NODE_ENV` | no | `development` (default), `staging` or `production` |
| `SITE_URL` | staging and production | Public address, such as `https://agrilink.co.ke` |
| `DATABASE_SSL` | no | `disable`, `require` or `verify`. Hosted databases usually need `require` |
| `MPESA_*` | for payments | Daraja credentials, your store number, till and callback address |
| `USSD_SECRET` | for USSD | Part of the USSD callback address |

Without the M-Pesa settings the app refuses to take payments. It never pretends.

### Demo data

To look around without creating everything by hand, add clearly labelled demo accounts and produce. It creates no orders or money records.

```
npm run seed-demo -- --password "a long password of your choice"
npm run seed-demo -- --remove
```

It refuses to run in production unless you add `--allow-production`, and it prints the demo phone numbers. The demo accounts are farmers and buyers only. Create your own administrator with `npm run create-admin`.

## Testing

| Command | Runs |
|---|---|
| `npm run test:unit` | 118 unit tests in `api/src/**/*.spec.ts`. They use mocked dependencies, need no database and take a few seconds |
| `npm run test:e2e` | 111 end-to-end tests in `api/test/*.e2e-spec.ts`, against a real PostgreSQL and a strict stand-in for Safaricom |
| `npm test` | Both |

The tests concentrate on the riskiest logic:

- **Money:** the ledger refuses unbalanced entries, settlement maths with partial acceptance and rounding, whole-shilling amounts, the M-Pesa request format.
- **Payments:** duplicate callbacks, wrong amounts, late payments, unknown outcomes, idempotency.
- **Stock:** concurrent acceptance of offers on the same produce never oversells.
- **Access:** role checks, ownership checks, suspended accounts, token reuse, lockout.
- **State machines:** every status and every allowed move.
- **Database rules:** the rules hold even against raw SQL.

The e2e tests erase the database they use, so they refuse to run unless its name contains `test`. Details in [docs/testing.md](docs/testing.md). CI runs formatting, type checks, the build and all tests on every pull request ([workflow](.github/workflows/ci.yml)).

## API

Every route, with its access rule, is in [docs/api.md](docs/api.md). Import [docs/postman_collection.json](docs/postman_collection.json) into Postman: it covers all 54 requests, saves tokens and ids as you go, and sends the idempotency key for payments.

## Security

Passwords use Argon2id. Access tokens last 15 minutes and refresh tokens rotate, with reuse detected and the whole session revoked. Accounts lock after repeated failures. Input is validated and unknown fields are rejected. The ledger, audit log and history cannot be changed by the application. Payment callbacks are protected and verified with Safaricom before money is recorded. The full list, including known gaps, is in [docs/security.md](docs/security.md).

## Design decisions

The reasons behind the main choices are in the [decision records](docs/adr/README.md): Drizzle with SQL migrations, one deployable, the ledger, how payments are confirmed, and manual payouts. The statuses and allowed moves are in [docs/state-machines.md](docs/state-machines.md).

## Limitations

Stated plainly, because an honest README is more useful than a flattering one.

- **Payments are exercised against a stand-in for Safaricom,** not the live service, until you run a sandbox payment and a small live payment ([checklist](docs/deployment.md#6-going-live)).
- **Payouts and refunds are recorded by an administrator,** who sends the money through M-Pesa. Automatic payouts need Safaricom's business payment approval.
- **No SMS notifications yet.** People see offers and orders in the app, or over USSD.
- Accounts are personal. There are no cooperative or organisation accounts, no multi-factor sign-in, and no row-level security.
- Seller verification is an administrator decision, not an identity check.
- The landing page photographs are loaded from Unsplash.

## Documentation

[Architecture](docs/architecture.md) · [Decision records](docs/adr/README.md) · [Data model](docs/data-model.md) · [API reference](docs/api.md) · [State machines](docs/state-machines.md) · [Money flow](docs/money-flow.md) · [Security](docs/security.md) · [Operations](docs/operations.md) · [Testing](docs/testing.md) · [Deployment guide](docs/deployment.md) · [Search visibility and launch](docs/seo-and-launch.md) · [Demo script](docs/demo-script.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md)

## Contributors

See [CONTRIBUTIONS.md](CONTRIBUTIONS.md).
