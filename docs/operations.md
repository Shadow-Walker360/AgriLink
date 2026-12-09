# Operations runbook

For whoever runs AgriLink. Setup on a development machine is in the [README](../README.md) and [development.md](development.md).

## 1. Environments

| Item | Development | Staging | Production |
|---|---|---|---|
| `NODE_ENV` | `development` | `staging` | `production` |
| M-Pesa | Optional | Daraja sandbox (`MPESA_ENV=sandbox`) | Approved live credentials (`MPESA_ENV=production`) |
| Search engines | n/a | Blocked: `robots.txt` disallows everything and every page is sent with `noindex` | Allowed |
| Database | `agrilink` | A throwaway database | A separate, backed-up database |
| HTTPS | Not needed on localhost | Required | Required |
| `TRUST_PROXY` | `false` | `true` behind a proxy or hosting platform | `true` behind a proxy or hosting platform |

Staging and production enforce the same security rules: an `https://` `SITE_URL`, a strong `JWT_SECRET`, no test switches. Production additionally refuses to start without live M-Pesa settings and Buy Goods. Step by step deployment is in [deployment.md](deployment.md).

## 2. Configuration

`SITE_URL` is the public address of the site (for example `https://agrilink.co.ke`). It is required in production and drives the canonical addresses, share tags, `robots.txt` and the sitemaps. Change it here when the domain changes.

All settings are environment variables, listed in `api/.env.example` and the README. Real environment variables override `api/.env`. Keep secrets out of version control.

## 3. Releasing

1. Back up the database (section 5).
2. Get the new code and run `npm run setup` then `npm run build`.
3. Run `npm run migrate`. Migrations are forward-only and run before the new code starts. Take a short maintenance window for any release that changes payment, order or ledger tables.
4. Restart the server (`npm start`, or `pm2 restart agrilink`).
5. Check `GET /api/v1/health` returns 200 and sign in as an administrator.

To roll back code, redeploy the previous build. To roll back a migration, restore the backup taken in step 1: migrations have no down scripts by design, because a ledger must not be edited backwards.

## 4. Monitoring

| What | How |
|---|---|
| Is it up | `GET /api/v1/health`: 200 healthy, 503 database unreachable |
| Logs | Standard output. Look for `ERROR` lines from `Payments`, `MpesaWebhook`, `Reconciler`, `Exceptions` |
| Money health | Admin, then Books: it must say the books balance |
| Work waiting | Admin overview: red counts for farmers to pay, refunds to pay, disputes and payments to review |

Not yet in place: metrics, uptime alerts and log shipping. Add an external uptime check on the health endpoint before launch.

## 5. Backup and restore

Nightly backup, kept off the server:

```
pg_dump --format=custom --file=agrilink-YYYY-MM-DD.dump "postgresql://USER:PASSWORD@HOST:5432/agrilink"
```

Restore into an empty database:

```
pg_restore --no-owner --dbname="postgresql://USER:PASSWORD@HOST:5432/agrilink_restore" agrilink-YYYY-MM-DD.dump
```

Test a restore before launch and then monthly. A backup that has never been restored is a hope, not a backup. Because the ledger is append-only, a restore to an earlier point loses recent transactions: reconcile against the till statement afterwards.

## 6. Daily routine

1. Open Admin. Work through the red counts.
2. **Pay farmers:** send each farmer the amount shown by M-Pesa from the till, then enter the receipt. The order closes.
3. **Refunds:** the same for buyers.
4. **Disputes:** read both sides. Decide refund or pay.
5. **Payments to review:** confirm only with a matching entry on the till statement (same amount and phone).
6. **Books:** confirm they balance. Compare `MPESA_CLEARING` with the till balance after your payouts. Investigate any difference before paying out more.

## 6a. Setting up USSD

Create a USSD service with Africa's Talking (or a gateway that posts `sessionId`, `phoneNumber` and `text`) and set its callback address to
`https://YOUR-ADDRESS/api/v1/webhooks/ussd/YOUR_USSD_SECRET`. The secret is the `USSD_SECRET` setting. A short code needs the operator's approval; until then the gateway's sandbox simulator works for testing.

## 7. Incidents

| Symptom | Likely cause and action |
|---|---|
| Buyer says they paid, order still unpaid | Wait a minute: the re-check job settles it. If still unpaid, look under Payments to review. Find the M-Pesa receipt on the till statement and confirm it with the receipt number |
| Payments to review keeps growing | Check logs for `STK push ... ended as REQUIRES_REVIEW` (Safaricom unreachable or credentials wrong) and for callbacks that never arrive (callback address not reachable, wrong secret, proxy blocking) |
| Callback address returns 404 | The secret in the address does not match `MPESA_CALLBACK_SECRET`, the source-address allowlist rejects Safaricom, or `TRUST_PROXY` is wrong |
| `Callback ... matches no payment` in logs | Money may have been received for a payment we do not know. Find it in `provider_events` by checkout request id and match it to the till statement by hand |
| 503 "Payments are not available right now" | M-Pesa settings missing or incomplete |
| Books do not balance | Should be impossible, because the database refuses unbalanced entries. Stop payouts, take a backup, and investigate before anything else |
| Suspected secret leak | See the last section of [security.md](security.md) |
| Server will not start | Read the first log line. It names the missing or invalid setting |

### Inspecting a payment by hand

```sql
SELECT id, status, amount, checkout_request_id, provider_reference, failure_reason, created_at
  FROM payments WHERE order_id = '<order id>' ORDER BY created_at;

SELECT event_id, outcome, received_at FROM provider_events
 WHERE event_id LIKE '<checkout request id>%';
```

## 8. Capacity notes

Measured: about 100 MB of memory at idle. The database is the limit before the server is. Listing search is indexed on status, crop and county. If load grows, add instances behind a load balancer: the only shared state is the database, and the housekeeping job is protected by an advisory lock. Rate limits are then per instance.

## 9. Known operational gaps

- No automatic payouts, so a person must act promptly.
- No alerting. Someone has to look at Admin each day.
- No SMS to tell farmers about offers or payments. They see it in the app or through USSD.
- No scheduled backup is set up by the application. Configure one on the host.
