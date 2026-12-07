# Security

This describes what the system does today, what it does not, and how each control can be checked. It is not a penetration test. Have the payment and authentication paths reviewed independently before handling significant money.

## Assets

Money records (ledger, payments), personal data (name, phone, email, county, delivery place), credentials (password hashes, refresh tokens, Daraja keys, secrets), and the integrity of orders and stock.

## Controls

| Area | Control | Where |
|---|---|---|
| Passwords | Argon2id. Minimum 8 characters | `auth.service.ts` |
| Sign-in | Same error for wrong password and unknown account. A decoy hash keeps response time similar. Five failures lock the account for 15 minutes | `auth.service.ts` |
| Sessions | Access tokens (HS256) last 15 minutes. Refresh tokens are random, stored only as a SHA-256 hash, last 30 days and rotate on every use. Presenting a used one revokes the whole session family | `auth.service.ts` |
| Account state | Checked against the database on every request, so a suspension is immediate | `auth.guard.ts` |
| Authorisation | Every route requires a token unless marked public. Roles on every protected route. Records are checked for ownership in the service. Another person's order, offer or payment returns 404 and another person's listing returns 403 | controllers, services |
| Input | Typed validation, unknown fields rejected, UUID parameters validated | `app.setup.ts`, DTOs |
| Rate limiting | 120 per minute per address, 10 on sign-in and registration | `app.module.ts`, `auth.controller.ts` |
| Transport headers | Helmet: content security policy (`script-src 'self'`, images only from this site and Unsplash for the landing page), no sniffing, frame restrictions, HSTS | `app.setup.ts` |
| Money integrity | Balanced, append-only ledger enforced in the database | [ADR 0003](adr/0003-double-entry-ledger-with-database-invariants.md) |
| Callbacks | Secret path compared in constant time, optional source-address allowlist, stored first, success verified with Safaricom before use | [ADR 0004](adr/0004-payment-confirmation-strategy.md) |
| Privacy between users | Public listings show the seller's name and verified status, never their phone. Phone numbers are shared between buyer and seller only after payment | `listings.service.ts`, `orders.service.ts` |
| Audit | Immutable audit log and status history, written in the same transaction as the change | `audit.service.ts` |
| Deployed sites | Staging and production share the same strict rules. Test switches (disabled rate limiting, a fake Safaricom address) are honoured in development and tests only. Database connections can require encryption (`DATABASE_SSL`) | `config/env.ts`, `db/pool-config.ts` |
| Secrets | Read from the environment. The app refuses weak or missing secrets and refuses to start in production without M-Pesa settings | `config/env.ts` |
| Error handling | Stack traces never reach clients | `all-exceptions.filter.ts` |
| Page tags | Anything a seller typed that is written into a page's head is HTML-escaped, and tested with hostile input | `serve-web.ts` |
| Injection | All queries are parameterised through the query builder. No string-built SQL | services |
| Test safety | Tests refuse to run unless the database name contains "test" | `test/helpers.ts` |

## Threats and responses

| Threat | Response |
|---|---|
| Forged payment callback | A forger needs the secret path (and, if configured, a permitted source address). Even then, a success is checked with Safaricom before any money is recorded |
| Replayed callback | Stored once per event. A repeat changes nothing |
| Double charge from a double tap | Idempotency key and one active payment per order |
| Buyer pays a different amount | Moves to review. Nothing posted |
| Stolen refresh token | Reuse is detected and revokes the session. Rotation limits the window |
| Brute-forced password | Rate limit and lockout |
| Account enumeration | Identical errors and similar timing |
| Admin abuse | Every admin action is audited with the actor. Payout needs a receipt reference. A dispute blocks payout. Administrators cannot suspend administrators |
| Ledger tampering | The database refuses edits, even to the application's own login |
| Cross-user data access | Ownership checked per request. Others' orders, offers and payments return 404, and others' listings return 403 |
| Oversell by racing requests | Row locks and a database check. Covered by a concurrency test |

## Known gaps

State these plainly in any review.

- **Tokens in browser storage.** The refresh token is kept in `localStorage`. This is common, but a script injected into the page could read it. The strict content security policy and the absence of third-party scripts are the mitigation. An HttpOnly cookie design would remove this risk.
- **No multi-factor sign-in** and no transaction PIN for administrators.
- **Single shared secret** (HS256) signs access tokens. Rotating it signs everyone out.
- **Rate-limit counters are in memory.** With several instances, limits are per instance.
- **Callback address allowlist depends on a correct proxy setting.** Set `TRUST_PROXY=true` behind a proxy, or the caller's address will be wrong.
- **No automatic fraud scoring.** The design documents describe extensive monitoring. None is built. Administrators review unusual payments manually.
- **No dependency or container scanning in the repository.** Run `npm audit` and review the results before release.
- **Request body size** uses the framework default.
- **Not independently reviewed.**

## Personal data

The system stores names, phone numbers, optional emails, counties and delivery places. It stores no card data and no identity document numbers. Administrators can see names and phone numbers because they must pay people.

Before launch, take advice on obligations under the Kenya Data Protection Act, 2019 (including registration with the Data Protection Commissioner, a privacy notice, retention periods and a process for access and correction requests). None of those are implemented in code yet. This is not legal advice.

## Reporting a problem

Treat suspected exposure of a secret as an incident: rotate `JWT_SECRET`, `MPESA_CALLBACK_SECRET` (and re-register the callback with Daraja), and Daraja credentials, then revoke sessions with `UPDATE refresh_tokens SET revoked_at = now() WHERE revoked_at IS NULL;`. Changing `JWT_SECRET` also ends every access token.
