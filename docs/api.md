# API reference

Base path: `/api/v1`. Format: JSON over HTTPS. The routes below are generated from the controllers; if you add a route, add it here.

## Conventions

| Topic | Rule |
|---|---|
| Authentication | `Authorization: Bearer <access token>`. Access tokens last 15 minutes. Renew with `POST /auth/refresh` |
| Money | Strings with up to 4 decimals, for example `"20400.0000"`. Currency is KES. Never parsed as floating point |
| Quantities | Strings with up to 3 decimals, in kilograms |
| Times | ISO 8601 in UTC |
| Identifiers | UUIDs. Order numbers look like `AL-2026-000123` |
| Unknown fields | Rejected with 400 |
| Pagination | `limit` (1 to 100, default 20) and `offset` on listing search |
| Rate limits | 120 requests per minute per address. Sign-in and registration 10, refresh 30. Webhooks exempt. Exceeding returns 429 |

### Errors

Every error has one shape:

```json
{ "statusCode": 409, "message": "Only 600.000 kg is still available, which is less than this offer" }
```

Validation failures also include an `errors` array of messages.

| Status | Meaning |
|---|---|
| 400 | Invalid input |
| 401 | Not signed in, token expired, or account suspended |
| 403 | Signed in but not allowed (wrong role, someone else's record, locked account) |
| 404 | Not found, or not yours to see |
| 409 | The action conflicts with the current state: a stale edit, an illegal status move, stock gone, an existing pending offer |
| 429 | Too many requests |
| 503 | Payments not configured, or a payment request that could not be confirmed |
| 500 | Unexpected error, logged on the server |

### Idempotency

`POST /orders/:id/pay` requires an `Idempotency-Key` header of 8 to 64 letters, digits, dashes or underscores. Sending the same key again returns the same payment and sends no second prompt. A key used for a different order returns 409.

## Routes

Access: **public** needs no token. A role list means a signed-in user with one of those roles.

### Authentication

| Method and path | Access | Purpose |
|---|---|---|
| POST /auth/register | public | Create a farmer or buyer account |
| POST /auth/login | public | Sign in with phone or email |
| POST /auth/refresh | public | Exchange a refresh token for new tokens. A used token cannot be reused |
| POST /auth/logout | public | End the session |
| GET /auth/me | signed in | The current user |

### Catalogue and market

| Method and path | Access | Purpose |
|---|---|---|
| GET /meta | public | Crops, grades, counties, currency, fee rate |
| GET /market/prices | public | Sold and asking prices by crop. Optional `crop`, `county` |
| GET /listings | public | Search. Filters: `crop`, `grade`, `county`, `maxPrice`, `minQuantityKg`, `sort` |
| GET /listings/:id | public | One listing |
| GET /listings/mine | FARMER | The farmer's own listings |
| POST /listings | FARMER | Create a listing |
| PATCH /listings/:id | FARMER | Change price or quantity. Needs the current `version` |
| POST /listings/:id/pause, /resume, /withdraw | FARMER | Change listing status |
| GET /farms, POST /farms | FARMER | The farmer's farms |

### Offers

| Method and path | Access | Purpose |
|---|---|---|
| POST /listings/:listingId/offers | BUYER | Make an offer |
| GET /offers | FARMER, BUYER | Offers the user is part of, with crop and counterparty names |
| GET /offers/:id/thread | FARMER, BUYER | The full negotiation |
| POST /offers/:id/accept | FARMER, BUYER | Accept the other side's latest offer. Creates the order and reserves stock |
| POST /offers/:id/reject | FARMER, BUYER | Decline |
| POST /offers/:id/counter | FARMER, BUYER | Propose different terms |
| POST /offers/:id/withdraw | FARMER, BUYER | Take back your own pending offer |

### Orders and delivery

| Method and path | Access | Purpose |
|---|---|---|
| GET /orders, GET /orders/:id | FARMER, BUYER | Orders the user is part of. Phone numbers appear only after payment |
| POST /orders/:id/cancel | BUYER | Cancel before paying |
| POST /orders/:id/dispatch | FARMER | Mark as dispatched or ready for collection |
| POST /orders/:id/delivered | FARMER | Record the weight delivered |
| POST /orders/:id/accept | BUYER | Confirm receipt, optionally a smaller `acceptedKg` |
| POST /orders/:id/disputes | FARMER, BUYER | Report a problem |
| GET /disputes | FARMER, BUYER | The user's disputes |

### Payments

| Method and path | Access | Purpose |
|---|---|---|
| POST /orders/:id/pay | BUYER | Send an STK Push. Requires `Idempotency-Key` |
| GET /payments/:id | BUYER | Payment status, for polling |
| POST /webhooks/mpesa/:secret | public (secret in path) | Daraja callback |

Daraja callback body (the fields the server reads):

```json
{ "Body": { "stkCallback": {
  "CheckoutRequestID": "ws_CO_...", "ResultCode": 0, "ResultDesc": "...",
  "CallbackMetadata": { "Item": [
    { "Name": "Amount", "Value": 20400 },
    { "Name": "MpesaReceiptNumber", "Value": "SLF3Z8K1QX" } ] } } } }
```

The server always answers `{ "ResultCode": 0, "ResultDesc": "Accepted" }` to a well-addressed callback, so Safaricom does not retry forever. A wrong secret returns 404.

### USSD

| Method and path | Access | Purpose |
|---|---|---|
| POST /webhooks/ussd/:secret | public (secret in path) | Gateway posts `sessionId`, `serviceCode`, `phoneNumber`, `text` as a form. Replies in plain text starting `CON ` or `END `, at most 182 characters |

### Files for search engines and the web app

These are served at the site root, not under `/api/v1`.

| Method and path | Access | Purpose |
|---|---|---|
| GET /robots.txt | public | Crawl rules, with the address taken from `SITE_URL` |
| GET /sitemap.xml | public | The fixed public pages |
| GET /sitemap-listings.xml | public | Produce that is for sale, built from the database |
| GET /listings/:id | public | The web app, with that listing's title, description and canonical address in the page head |
| any other web page | public | The web app. An address the app does not have answers 404 |

### Platform

| Method and path | Access | Purpose |
|---|---|---|
| GET /health | public | 200 when the database answers, 503 otherwise |

### Administration

All require the ADMIN role.

| Method and path | Purpose |
|---|---|
| GET /admin/overview | Counts, completed value, and what needs attention |
| GET /admin/ledger/trial-balance | Every account's debits and credits, and whether they balance |
| GET /admin/users, POST /admin/users/:id | Search people. Verify, reject, suspend or reinstate |
| GET /admin/payments/review | Payments that could not be confirmed automatically |
| POST /admin/payments/:id/review | Confirm (with the M-Pesa receipt) or reject |
| GET /admin/settlements, POST /admin/settlements/:id/pay | Farmer payouts. Record the M-Pesa receipt of the payout |
| GET /admin/refunds, POST /admin/refunds/:id/pay | Buyer refunds. Record the M-Pesa receipt |
| GET /admin/disputes, POST /admin/disputes/:id/resolve | Rule `REFUND_BUYER` or `PAY_SELLER` with a note |

## Example: paying for an order

```http
POST /api/v1/orders/6f1c.../pay
Authorization: Bearer eyJ...
Idempotency-Key: 9b2f4a60-1c3d-4e1a-9f55-2d1b0c7e8a11
Content-Type: application/json

{ "phone": "0712345678" }
```

```json
{ "id": "a8d0...", "orderId": "6f1c...", "status": "PENDING",
  "amount": "20400.0000", "currency": "KES", "phone": "+254712345678",
  "receipt": null, "failureReason": null }
```

Poll `GET /payments/a8d0...` until `status` is `SUCCEEDED`, `FAILED` or `EXPIRED`. A `REQUIRES_REVIEW` status means automation could not decide and an administrator will.
