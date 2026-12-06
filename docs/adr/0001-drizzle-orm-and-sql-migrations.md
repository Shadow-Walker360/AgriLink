# 0001. Drizzle ORM with SQL migrations

Status: Accepted. Supersedes the design documents' choice of Prisma.

## Context

The design documents specify NestJS, PostgreSQL and Prisma. While implementing, the data layer had these needs:

1. **Rules inside the database.** Several guarantees must hold even if application code is wrong: stock can never be oversold (`CHECK`), a buyer has at most one pending offer per listing and an order has at most one open dispute (partial unique indexes), every ledger entry balances (a constraint trigger checked at commit), and ledger, audit and history rows can never be changed (triggers). These belong in versioned migrations next to the generated table definitions.
2. **Explicit concurrency control.** Reserving stock and applying a payment need `SELECT ... FOR UPDATE`. Idempotent ledger posting and callback de-duplication need `INSERT ... ON CONFLICT DO NOTHING ... RETURNING`. These should be typed and visible in the code, not strings passed to a raw-query escape hatch.
3. **Exact money.** `NUMERIC(19,4)` must reach the application as an exact decimal string, never a floating-point number.
4. **A light install on modest hardware.** The target machines have 4 GB of RAM and run Windows 10. A toolchain that downloads and runs a separate native engine adds install steps, a background process and failure modes.
5. **Everything runnable in tests.** Every migration and every query must be executed against a real PostgreSQL in the test suite.

During implementation the Prisma toolchain could not be installed in the environment used to build and test this project: its engine download was blocked, so migrations could not be generated or run and the tests could not exercise it. That prompted a proper evaluation against the five needs above.

## Decision

Use Drizzle ORM with the `pg` driver. Generate table definitions with `drizzle-kit generate`. Add hand-written SQL migrations for the rules the generator cannot express (triggers, deferred constraints, sequences, self-references). Apply migrations with a small runner (`api/src/db/migrate.ts`) that works from the compiled build.

## Consequences

Good:

- The SQL a query produces is predictable, and locking and conflict handling are ordinary typed calls.
- Column types are inferred from `schema.ts`, so a schema change surfaces as a compile error at every affected query.
- No code-generation step and no native engine process. Installing is `npm ci`, and the server stays near 100 MB.
- Migrations are plain `.sql` files. They are reviewable in a pull request and can be applied by any tool.
- All 95 tests run against real migrations on a real database.

Costs:

- The ecosystem is smaller than Prisma's. Fewer tutorials, no Prisma Studio (use pgAdmin or `psql`).
- Triggers and deferred constraints are written by hand, not diffed automatically. They are covered by dedicated tests (`test/db-integrity.spec.ts`) so a regression fails loudly.
- Relations are joined explicitly, not loaded through nested includes. This is more typing and more visible cost.
- A contributor used to Prisma needs a short ramp-up.

## Alternatives considered

| Option | Why not |
|---|---|
| Prisma | The design documents' choice and a good tool. For this system it needed raw SQL for row locks, conflict handling and check constraints, and its install step could not be run in the build environment. Re-evaluate against the current release if the team prefers it |
| TypeORM | Decorator-based entities and migration generation have a history of drift. Heavier than needed |
| Kysely or plain `pg` | Fine technically, but more boilerplate for the same result, with weaker schema-to-type inference |

## Reversibility

Data access is confined to `schema.ts` and the services. The database is plain PostgreSQL with four SQL migrations. Moving to another tool means describing the existing schema to it (for Prisma, by introspecting the database) and rewriting service queries. The tables, rules and API do not change.
