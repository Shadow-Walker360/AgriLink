# State machines

These tables are the single source of truth for every status in AgriLink. The code enforces them: a move that is not listed is refused. Order, payment and delivery are separate lifecycles on purpose, so a payment problem never silently changes an order, and the reverse.

Statuses are written in capitals exactly as they appear in the database and the API.

## Listing

| From | Can become |
|---|---|
| DRAFT | ACTIVE, WITHDRAWN |
| ACTIVE | PAUSED, WITHDRAWN, SOLD_OUT, EXPIRED |
| PAUSED | ACTIVE, WITHDRAWN |
| EXPIRED | ACTIVE, WITHDRAWN |
| SOLD_OUT, WITHDRAWN | (final) |

Stock is tracked as three numbers that can never add up to more than the quantity listed (a database rule): reserved (held for orders awaiting payment or delivery), sold (accepted by buyers) and available (what is left).

## Offer

A counteroffer is a new offer linked to the one it answers. Nothing is overwritten, so the whole negotiation is kept.

| From | Can become |
|---|---|
| PENDING | ACCEPTED, REJECTED, COUNTERED, WITHDRAWN, EXPIRED |
| all others | (final) |

Only the side that did not make the latest proposal can accept, decline or counter. Only the side that made it can withdraw. A buyer can have one PENDING offer per listing.

## Order

| From | Can become | Trigger |
|---|---|---|
| AWAITING_PAYMENT | CONFIRMED | payment confirmed |
| AWAITING_PAYMENT | CANCELLED | buyer cancels, or 30 minutes pass with no payment in flight |
| CONFIRMED | IN_FULFILMENT | seller dispatches |
| CONFIRMED, IN_FULFILMENT | DISPUTED | either party reports a problem |
| IN_FULFILMENT | FULFILLED | buyer confirms the goods |
| FULFILLED | CLOSED | farmer's payout recorded |
| DISPUTED | FULFILLED | admin rules for the seller |
| DISPUTED | CANCELLED | admin rules for the buyer |
| CLOSED, CANCELLED | (final) | |

## Delivery

| From | Can become |
|---|---|
| NOT_SCHEDULED | SCHEDULED, DISPATCHED |
| SCHEDULED | DISPATCHED |
| DISPATCHED | DELIVERED |
| DELIVERED | ACCEPTED, PARTIALLY_ACCEPTED, REJECTED |

## Payment

| From | Can become | Trigger |
|---|---|---|
| CREATED | PENDING | Safaricom accepted the STK Push |
| CREATED | FAILED | Safaricom rejected the request |
| CREATED | REQUIRES_REVIEW | we could not tell whether Safaricom got it |
| PENDING | SUCCEEDED | confirmed result, amount matches |
| PENDING | FAILED | customer cancelled, wrong PIN, no balance and so on |
| PENDING | EXPIRED | no answer within 10 minutes |
| PENDING | REQUIRES_REVIEW | amount differs from the amount asked |
| EXPIRED | SUCCEEDED, REFUND_PENDING | a late success arrives |
| REQUIRES_REVIEW | SUCCEEDED, REFUND_PENDING, FAILED | an admin checks the till statement |
| REFUND_PENDING | REFUNDED | the refund is paid out |

REFUND_PENDING means money arrived for an order that was already cancelled.

## Settlement (the farmer's payout)

PENDING_APPROVAL to COMPLETED, when an admin records the M-Pesa receipt of the payout. It cannot complete while the order has an open dispute.

## Refund

PENDING to COMPLETED, when an admin records the M-Pesa receipt of the refund.

## Dispute

OPEN to RESOLVED, by an admin, with one of two outcomes: REFUND_BUYER or PAY_SELLER. Only one dispute can be open per order (a database rule). PAY_SELLER needs a recorded delivery.
