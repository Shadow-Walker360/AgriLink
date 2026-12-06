# 0004. Confirm payments by callback, verification query and reconciliation

Status: Accepted.

## Context

Safaricom's STK Push callback is not signed. Callbacks can arrive twice, late or not at all. A request can time out after Safaricom has already accepted it. Recording money that did not arrive, or missing money that did, are both serious errors.

## Decision

1. **Idempotent start.** A payment needs an `Idempotency-Key`. The same key returns the same payment and never prompts the phone twice. Only one payment can be active per order.
2. **Authenticate the callback.** The callback address contains a secret compared in constant time. An optional list of allowed source addresses adds a second check.
3. **Store first.** Every callback is stored exactly as received, keyed by checkout request and result code, before anything else happens. A duplicate is ignored.
4. **Verify success.** A success callback is not trusted on its own. The server asks Safaricom for the transaction status. Only a confirmed success is applied. If Safaricom reports failure the callback is distrusted. If it cannot answer yet, the payment stays pending.
5. **Check the amount.** A success for a different amount moves the payment to review and posts nothing.
6. **Apply in one transaction.** The payment, its ledger entry and the order change together or not at all.
7. **Reconcile.** A background job queries Safaricom for payments still pending after 60 seconds, expires those unanswered after 10 minutes, and flags requests that never completed.
8. **Never guess.** If it is unknown whether Safaricom received a push, the payment goes to review, and the buyer is told to check their messages before paying again.
9. **Late money is still money.** A success for an order that was cancelled or an expired payment is recorded in the ledger and a refund is queued.

## Consequences

Good:

- No single lost or repeated message can create or lose money.
- Every unusual case ends in a defined state that an administrator can see and resolve.

Costs:

- An extra network call per successful payment (the verification query).
- A short delay when Safaricom cannot confirm immediately. The job settles it within a minute or so.
- An administrator must handle payments that need review. This is deliberate.

## Verification status

All of this is covered by automated tests against a strict local stand-in for Daraja that rejects malformed requests. It has not been exercised against Safaricom. A sandbox payment and a small live payment are required before launch (see the README).

## Alternatives considered

| Option | Why not |
|---|---|
| Trust the callback | Unsigned, so anyone who learned the address could forge a payment |
| Poll only | Slower for the buyer and wasteful. Polling remains as the fallback |
| Mark unknown outcomes as failed | The buyer might still be charged and the order never confirmed |
