# Architecture decision records

Each record states the situation, the decision, what it costs and what else was considered. A record is never edited to hide a change of mind: a later record supersedes it.

| Record | Decision | Status |
|---|---|---|
| [0001](0001-drizzle-orm-and-sql-migrations.md) | Drizzle ORM with SQL migrations | Accepted |
| [0002](0002-single-deployable-modular-monolith.md) | One deployable modular monolith that also serves the web app | Accepted |
| [0003](0003-double-entry-ledger-with-database-invariants.md) | Double-entry ledger with rules enforced by the database | Accepted |
| [0004](0004-payment-confirmation-strategy.md) | Confirm payments by callback, verification query and reconciliation | Accepted |
| [0005](0005-manual-payout-recording.md) | Record payouts instead of sending them | Accepted |
