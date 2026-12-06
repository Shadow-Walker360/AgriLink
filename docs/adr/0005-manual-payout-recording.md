# 0005. Record payouts instead of sending them

Status: Accepted for the first release.

## Context

Paying farmers and refunding buyers automatically needs Daraja B2C (business payments), which requires separate approval from Safaricom and a separate security review of the initiator credentials.

## Decision

For the first release, an administrator sends each farmer payout and refund through M-Pesa, then records the M-Pesa receipt number in the admin screens. Recording the payout posts the ledger entry and closes the order.

The system still calculates exactly who is owed what, blocks payout while a dispute is open, refuses to pay the same settlement twice, and keeps the receipt as an audit trail.

## Consequences

Good:

- No outbound money credentials in the application, which reduces the damage a breach could do.
- Ships without waiting for B2C approval.

Costs:

- Payouts depend on an administrator acting. Delay is possible.
- The receipt is typed in by a person. A typo is detectable but not prevented.
- An administrator needs access to the till.

## Next step

Add B2C behind the same settlement and refund records, so approval stays a human decision and sending becomes automatic. The ledger entries do not change.
