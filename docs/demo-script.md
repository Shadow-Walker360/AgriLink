# Demo script (5 to 7 minutes)

A running order for presenting AgriLink. Adjust to your own words.

## Before you start

- The live site is open in a browser, signed out, in one window. A second window is signed in as a farmer, a third as a buyer, a fourth as the administrator.
- Demo data is loaded ([README](../README.md#demo-data)) so the market is not empty.
- If your M-Pesa sandbox or live payment works, have the phone ready. If not, have a **short screen recording** of a payment, and say clearly that it is a recording.
- Know your fallback: if the site is slow, switch to the recording rather than waiting.

## Running order

| Time | Show | Say |
|---|---|---|
| 0:00 | The landing page, then the marketplace | The problem: farmers sell to middlemen who know prices they do not. AgriLink makes prices visible and payment safe |
| 0:45 | The price board and filters | Sold prices come from completed orders and are kept apart from asking prices, so a seller cannot dress an asking price up as a market price |
| 1:30 | Farmer window: list produce. Mention USSD | Listing takes seconds. On a basic phone the same can be done over USSD |
| 2:15 | Buyer window: make an offer; farmer counters; buyer accepts | Every offer is kept, nothing is overwritten. Accepting reserves the stock |
| 3:15 | Pay by M-Pesa | The idempotency key means a double tap never prompts twice. The page updates by itself when the PIN is entered |
| 4:00 | Farmer dispatches and records delivery; buyer accepts part of it | Partial acceptance: only what was accepted is paid for, and the rest is refunded |
| 4:45 | Admin: pay the farmer, refund the buyer, open Books | The ledger balances. The database itself refuses an entry that does not |
| 5:30 | Tests and architecture in one slide | 229 tests: 118 unit and 111 end-to-end. A strict stand-in for Safaricom. The riskiest logic is money and stock |
| 6:15 | Limitations and next steps | Be honest: payouts are manual, no SMS yet, payments tested against a stand-in until the live check |

## Questions to expect

| Question | Short answer |
|---|---|
| How do you stop a customer being charged twice? | An idempotency key, one active payment per order, and a unique database rule on the payment and on the ledger entry |
| What if Safaricom's callback never arrives? | A background job asks Safaricom for the result after a minute and settles the payment |
| What if the callback is forged? | The address contains a secret, and a success is verified with Safaricom before money is recorded |
| How do you stop two buyers getting the same stock? | The listing row is locked while stock is reserved, and a database rule forbids reserved plus sold exceeding the quantity. There is a concurrency test |
| Why Drizzle and not Prisma? | See [ADR 0001](adr/0001-drizzle-orm-and-sql-migrations.md): rules in the database, explicit locking, a light install |
| What is hardest to get right? | Money. Every decision about it is in the [decision records](adr/README.md) |
| What would you build next? | SMS alerts, automatic payouts, produce photos, cooperative accounts |
| Is it secure? | Say what is done, and say what is not: [security.md](security.md) lists the known gaps |
