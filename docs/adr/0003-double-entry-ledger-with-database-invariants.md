# 0003. Double-entry ledger with rules enforced by the database

Status: Accepted.

## Context

The system holds and moves other people's money. Totals must be explainable, mistakes must be correctable without erasing history, and no bug in application code should be able to unbalance the books.

## Decision

- Record every money movement as a journal entry with two or more lines. Debits equal credits.
- Enforce this in PostgreSQL, not just in code: a deferred constraint trigger rejects any entry that does not balance or has fewer than two lines when the transaction commits. A check forbids a line that is both a debit and a credit, or neither.
- Forbid `UPDATE`, `DELETE` and `TRUNCATE` on journal entries and lines, and `UPDATE` and `DELETE` on the audit log, status history and stored provider events. Corrections are new reversing entries.
- Give every entry a unique `reference` per business event (for example `payment:<id>:received`). Posting the same reference twice is a no-op, so retries are safe.
- Store money as `NUMERIC(19,4)` and handle it as exact decimals in code. Amounts are rounded to whole shillings once, at order creation, because M-Pesa charges whole shillings.
- The buyer pays the platform fee on top of the goods value, so the farmer receives the full goods value. The order stores `subtotal`, `platform_fee` and `total` with a check that `total = subtotal + platform_fee`.

## Consequences

Good:

- A bug can fail a transaction but cannot leave an unbalanced ledger.
- Admin, then Books, can prove debits equal credits at any time.
- History is complete. Disputes about what happened can be answered from the record.

Costs:

- Corrections need new entries and a little more care than editing a row.
- Triggers add a small cost to each insert. It is negligible at this scale.
- The ledger models only what exists today. New products (for example B2C payouts) need new account codes and entries.

## Alternatives considered

| Option | Why not |
|---|---|
| Balances as columns that code updates | Easy to drift, and no way to explain how a balance came about |
| Application-only balance checks | A single missed code path would break the books silently |
| Event sourcing | More than the problem needs |
