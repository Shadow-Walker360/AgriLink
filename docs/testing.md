# Testing

## Approach

Two kinds of test, chosen for what they prove.

**Unit tests** (`api/src/**/*.spec.ts`, 118 tests in 14 suites) test one piece of logic with its dependencies mocked. They need no database and run in a few seconds. They cover the logic where a mistake would be costly: the ledger refusing unbalanced entries, settlement maths with partial acceptance and rounding, the M-Pesa request format and error handling (a dropped connection is an unknown outcome, a rejection is a clean failure), the order and delivery state machines, USSD menus, payment checks made before money moves, and input rules.

**End-to-end tests** (`api/test/*.e2e-spec.ts`, 111 tests in 7 suites) run the real application against a real PostgreSQL with the real migrations and a strict stand-in for Safaricom. They prove behaviour through the real HTTP API, including concurrency, and that the database rules hold even against raw SQL.

| Suite | What it proves |
|---|---|
| `db-integrity.e2e-spec.ts` (13) | Constraints and triggers hold even against raw SQL |
| `auth-listings.e2e-spec.ts` (22) | Registration, sign-in, lockout, token rotation and reuse, suspension, listing lifecycle, search, versioned edits, rate limiting |
| `offers-orders.e2e-spec.ts` (14) | Negotiation history, one-pending-offer rule, stock reservation, concurrent acceptance, delivery, partial acceptance |
| `payments.e2e-spec.ts` (23) | STK Push request shape, idempotency, callbacks, verification, mismatch, late payment, housekeeping, Paybill sandbox type, behaviour when unconfigured |
| `settlement-admin.e2e-spec.ts` (12) | Payout and refund ledger results, disputes, review queue, role access, balance check |
| `ussd-market.e2e-spec.ts` (12) | Menus, registration, selling, length limit, price statistics |
| `seo.e2e-spec.ts` (15) | `robots.txt`, both sitemaps, real 404s, noindex on private pages, listing page tags, escaping of seller-typed text, the site address setting, a staging site hidden from search |

Total: 229 tests (118 unit and 111 end-to-end). There are no mocks of the database or of internal services in the end-to-end tests, so a test fails when behaviour is wrong, not when an internal call changes.

CI runs formatting, type checks, the build, the unit tests and the end-to-end tests on every push and pull request ([workflow](../.github/workflows/ci.yml)).

### The Safaricom stand-in

`test/fake-daraja.ts` is a local HTTP server that follows Daraja's documented requests and responses. It checks the OAuth credentials, the password and timestamp, the transaction type (`CustomerBuyGoodsOnline`), the till, a whole-number amount, the phone format and field lengths. A malformed request is recorded as a problem and the test fails. It can also refuse a request, drop the connection, and report configured results to the status query.

It is a stand-in, not Safaricom. It proves the application's logic. It does not prove Safaricom accepts your credentials.

## Running the tests

Tests erase the schema of the database they use, so they refuse to run unless its name contains `test`.

```
createdb agrilink_test
DATABASE_URL=postgresql://USER:PASSWORD@localhost:5432/agrilink_test npm test
npm run test:unit        (no database needed)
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
- **CI has not yet run on GitHub.** Its steps (install, formatting, type check, build, unit tests, end-to-end tests) were replayed on a clean copy of the project and all passed. Confirm it passes after your first push.
- **Browser tests are not committed.** The whole journey was driven through a real browser during development (register, list, offer, counter, accept, pay, deliver, partly accept, payout, refund, books). That script is not in the repository. Add Playwright tests before relying on the interface for regression protection.
- **No contract test against live Safaricom** and no load or soak test.
- **No dependency or security scanning** in the repository. Run `npm audit`.
- **The landing page photographs** are loaded from Unsplash, so they were not exercised in the development environment, which had no internet access.
- **Accessibility** was designed in (labels, focus, contrast, large targets) and checked by eye, not by an automated audit.
