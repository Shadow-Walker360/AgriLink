# Architecture

## 1. Purpose and scope

AgriLink lets farmers in Uasin Gishu and Nandi sell produce to buyers at visible prices. Buyers pay through M-Pesa Buy Goods. The farmer is paid after the buyer confirms receipt. Farmers on basic phones use USSD.

This document describes how the system is built. Decisions and their reasons are in [adr/](adr/README.md). Statuses are in [state-machines.md](state-machines.md) and money movements in [money-flow.md](money-flow.md).

### Quality goals

| Priority | Goal | How it is met |
|---|---|---|
| 1 | Money is never lost, duplicated or silently changed | Double-entry ledger, rules enforced inside the database, idempotent payment handling, reconciliation job |
| 2 | Stock is never oversold | Row locks and a database check on every stock change |
| 3 | Everything that matters can be explained afterwards | Append-only audit log, status history and stored provider callbacks |
| 4 | Usable on a basic phone and a poor connection | Responsive web app of about 75 KB of script, USSD for feature phones |
| 5 | Cheap to run and simple to deploy | One Node process and one PostgreSQL database |

### Constraints

- Developed and operated on modest hardware (a Windows 10 machine with 4 GB of RAM). The running server uses about 100 MB.
- No Docker requirement.
- Payments go through Safaricom Daraja, which signs nothing and can repeat or lose callbacks.

## 2. System context

```
 Buyer / Farmer / Admin            Farmer on a basic phone
        (browser)                         (USSD)
            |                                 |
            | HTTPS                           | via Africa's Talking
            v                                 v
   +-----------------------------------------------------+        +-----------------+
   |                  AgriLink server (Node)             | -----> |  Safaricom      |
   |  web app (static)  |  REST API  |  webhooks  | jobs |  STK   |  Daraja         |
   +-----------------------------------------------------+ <----- |  (STK Push)     |
                              |                            callback+query
                              v
                       PostgreSQL
```

External systems: Safaricom Daraja (STK Push, STK query, callback) and a USSD gateway that posts form fields to a webhook.

## 3. Components

| Component | Location | Responsibility |
|---|---|---|
| Web app | `client/` | React single-page app: market, listings, offers, orders, payment, admin. English and Swahili |
| API | `api/src` | Domain rules, authentication, payment flow, ledger, admin, USSD |
| Database | PostgreSQL | System of record. Enforces the invariants that must never break |
| Migrations | `api/migrations` | Versioned SQL, applied in order by `npm run migrate` |

The API serves the built web app from the same process when `client/dist` exists, so there is one thing to deploy and no cross-origin traffic. See [ADR 0002](adr/0002-single-deployable-modular-monolith.md).

### Server modules

| Module | Owns |
|---|---|
| `auth` | Registration, sign-in, refresh-token rotation, the global authentication and role guard |
| `listings`, `farms` | Produce for sale, farms, search |
| `offers` | Offers, counteroffers, expiry |
| `orders` | Orders, delivery, stock movement, the shared acceptance path |
| `payments` | STK Push start, callback webhook, payment application, the re-check job |
| `mpesa` | Daraja HTTP client: token cache, STK Push, STK query |
| `ledger` | Posting balanced journal entries, balances |
| `settlements`, `refunds` | What the farmer is owed and what a buyer is owed back |
| `disputes` | Raising and ruling on problems |
| `admin` | Overview, users, payout approval, trial balance |
| `market` | Sold and asking price statistics |
| `ussd` | Stateless USSD menus |
| `web` | Serves the built web app, `robots.txt`, the sitemaps, real 404s and per-listing page tags. See [seo-and-launch.md](seo-and-launch.md) |
| `audit` | Audit log and status history writes |
| `config`, `db`, `common` | Environment, connection pool, shared helpers |

### Dependency direction

Modules depend downward only. Nothing lower in this list imports anything higher.

```
admin, reconciler
   |
payments, disputes, offers
   |
orders
   |
settlements, refunds
   |
ledger, audit, db
```

This keeps cycles out and makes it safe to change a lower module without reading the higher ones. Controllers contain no business rules; they validate input and call one service method.

## 4. Request lifecycle

1. **Rate limit.** 120 requests per minute per address by default. Sign-in and registration allow 10 per minute, refresh 30. Webhooks and the health check are exempt.
2. **Authentication guard.** Every route requires a valid access token unless marked `@Public()`. The guard verifies the signature, then loads the user and rejects the request if the account is not active. A suspension therefore takes effect on the next request.
3. **Role check.** `@Roles(...)` limits the route to the listed roles.
4. **Validation.** Request bodies are checked against typed classes. Unknown fields are rejected, not ignored.
5. **Service call.** One public method per use case. State changes run in a single database transaction.
6. **Audit.** The audit row and the status-history row are written inside the same transaction as the change they describe, so they commit or roll back together.
7. **Errors.** One response shape: `{ statusCode, message }`. Unexpected errors are logged with their stack and shown to the client as a generic message.

## 5. Consistency and concurrency

| Risk | Control |
|---|---|
| Two buyers accepted for the same stock | The listing row is locked (`SELECT ... FOR UPDATE`) while stock is reserved. A database check also forbids reserved plus sold exceeding the quantity |
| Two edits to one listing or order | Optimistic version numbers. A stale edit is refused with 409 |
| Callback delivered twice | Stored once per provider event (unique key). A second copy changes nothing |
| Payment applied twice | The payment row is locked, only accepted from allowed states, and its ledger entry has a unique reference |
| Same button pressed twice | Payments require an `Idempotency-Key`. The same key returns the same payment and never prompts the phone twice |
| Ledger drift | Entries must balance (checked at commit by a database trigger) and posted rows cannot be changed or deleted |
| Two server instances running the housekeeping job | A database advisory lock lets only one run at a time |

## 6. Payment flow

```
Buyer taps Pay
   |  POST /orders/:id/pay  (Idempotency-Key)
   v
payment row CREATED ----> Daraja STK Push ----> payment PENDING
                                                    |
        +-------------------------------------------+
        |                                           |
   Daraja callback                       job: no callback after 60 s
        |                                           |
   store event, verify with STK query        STK query for the result
        |                                           |
        +---------------> apply result <------------+
                               |
              one transaction: payment SUCCEEDED, ledger entry, order CONFIRMED
```

Failure cases (cancelled prompt, wrong PIN, timeout, wrong amount, late payment after cancellation, request that may or may not have reached Safaricom) each have a defined outcome. See [ADR 0004](adr/0004-payment-confirmation-strategy.md) and the table in section 8.

## 7. Background job

A single in-process timer runs every 30 seconds, guarded by an advisory lock.

| Task | Rule |
|---|---|
| Resolve pending payments | Query Safaricom for payments still pending after 60 seconds and apply the result |
| Expire payments | A payment pending for over 10 minutes becomes EXPIRED |
| Flag stuck requests | A payment still CREATED after 2 minutes moves to REQUIRES_REVIEW |
| Cancel unpaid orders | After 30 minutes with no payment in flight, cancel the order and release its stock |
| Expire offers | Pending offers past their expiry become EXPIRED |

## 8. Failure modes

| Failure | Result |
|---|---|
| Callback never arrives | The job queries Safaricom and settles the payment |
| Callback arrives twice | Second copy ignored |
| Callback says success, query says failed | Not trusted. Payment stays pending and an error is logged |
| Callback success but Safaricom cannot confirm yet | Payment stays pending. The job settles it later |
| Amount paid differs from amount asked | Payment goes to REQUIRES_REVIEW. No ledger entry, order not confirmed |
| Money arrives after the order was cancelled | Recorded in the ledger, payment becomes REFUND_PENDING, refund is queued |
| STK Push request times out | Payment goes to REQUIRES_REVIEW because the prompt may still reach the phone. The buyer is told not to pay twice |
| Callback for an unknown payment | Stored in `provider_events` and logged as an error for investigation |
| Server stops mid-request | Transactions roll back. The job and stored events recover the rest on restart |
| Database unavailable | `/api/v1/health` returns 503. Requests fail without partial changes |

## 9. Deployment view

One Node process and one PostgreSQL database. The process is stateless apart from in-memory rate-limit counters and the Daraja token cache, so it can be restarted at any time and more instances can be added behind a load balancer. Rate limits are then per instance, not global.

| Item | Value |
|---|---|
| Health check | `GET /api/v1/health` |
| Memory | About 100 MB at idle |
| Static files | Hashed asset names, cached for a year. `index.html` is never cached |
| Port | `PORT`, default 3000 |

Full steps are in [operations.md](operations.md).

## 10. Observability

- Server logs through the Nest logger to standard output.
- `audit_log`: who did what, with the address of the caller.
- `status_history`: every status change of every entity, with the actor and reason.
- `provider_events`: every Daraja callback, exactly as received.

Not yet in place: metrics, tracing and alerting.

## 11. Known limitations

- Payouts and refunds are recorded by an administrator, not sent by the system ([ADR 0005](adr/0005-manual-payout-recording.md)).
- Accounts are personal. There are no organisation or cooperative accounts.
- No notifications other than in the app and USSD. SMS is planned.
- No multi-factor sign-in and no row-level security.
- The Daraja integration has been exercised against a stand-in for Safaricom, not the live service.
