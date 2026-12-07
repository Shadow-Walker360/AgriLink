# Testing

## Approach

Tests run the real thing: the real application, a real PostgreSQL with the real migrations, and a strict stand-in for Safaricom. There are no mocks of the database or of internal services, so a test fails when behaviour is wrong, not when an internal call changes.

| Layer | What it proves | Files |
|---|---|---|
| Database rules | Constraints and triggers hold even against raw SQL | `db-integrity.spec.ts` (13) |
| Authentication and listings | Registration, sign-in, lockout, token rotation and reuse, suspension, listing lifecycle, search, versioned edits, rate limiting | `auth-listings.e2e.spec.ts` (22) |
| Offers and orders | Negotiation history, one-pending-offer rule, stock reservation, concurrent acceptance, delivery, partial acceptance | `offers-orders.e2e.spec.ts` (14) |
| Payments | STK Push request shape, idempotency, callbacks, verification, mismatch, late payment, housekeeping, Paybill sandbox type, behaviour when unconfigured | `payments.e2e.spec.ts` (23) |
| Settlement and admin | Payout and refund ledger results, disputes, review queue, role access, balance check | `settlement-admin.e2e.spec.ts` (12) |
| USSD and market | Menus, registration, selling, length limit, price statistics | `ussd-market.e2e.spec.ts` (12) |
| Search visibility | `robots.txt`, both sitemaps, real 404s, noindex on private pages, listing page tags, escaping of seller-typed text, the site address setting, a staging site hidden from search | `seo.e2e.spec.ts` (15) |
| Configuration | Environment names, what staging and production require and forbid, M-Pesa transaction type, database encryption modes | `env.spec.ts` (10) |

Total: 121 tests.

### The Safaricom stand-in

`test/fake-daraja.ts` is a local HTTP server that follows Daraja's documented requests and responses. It checks the OAuth credentials, the password and timestamp, the transaction type (`CustomerBuyGoodsOnline`), the till, a whole-number amount, the phone format and field lengths. A malformed request is recorded as a problem and the test fails. It can also refuse a request, drop the connection, and report configured results to the status query.

It is a stand-in, not Safaricom. It proves the application's logic. It does not prove Safaricom accepts your credentials.

## Running the tests

Tests erase the schema of the database they use, so they refuse to run unless its name contains `test`.

```
createdb agrilink_test
DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/agrilink_test npm test
```

On Windows PowerShell set the variable first:

```
$env:DATABASE_URL = "postgresql://postgres:PASSWORD@localhost:5432/agrilink_test"
npm test
```

Tests run one file at a time (`--runInBand`) because they share a database. The full run took roughly half a minute during development. Expect longer on a weaker machine.

## What a new feature needs

- A test for the happy path through the real HTTP API.
- Tests for each refusal: wrong role, wrong owner, wrong state, bad input.
- If it touches money or stock, a test of the database rule behind it and of the concurrent case.
- If it adds a status or move, update [state-machines.md](state-machines.md) in the same change.

## Not covered

- **Coverage is not measured.** The suites are behavioural, not line-coverage driven.
- **Browser tests are not committed.** The whole journey was driven through a real browser during development (register, list, offer, counter, accept, pay, deliver, partly accept, payout, refund, books). That script is not in the repository. Add Playwright tests before relying on the interface for regression protection.
- **No contract test against live Safaricom** and no load or soak test.
- **No dependency or security scanning** in the repository. Run `npm audit`.
- **The landing page photographs** are loaded from Unsplash, so they were not exercised in the development environment, which had no internet access.
- **Accessibility** was designed in (labels, focus, contrast, large targets) and checked by eye, not by an automated audit.
