# Development guide

## Prerequisites

Node.js 20 or newer and PostgreSQL. It was developed and tested on PostgreSQL 16.2; earlier versions are untested. Setup steps for Windows are in the [README](../README.md).

## Layout

```
api/
  src/
    config/       environment loading and validation
    db/           schema, migration runner, admin creation script
    common/       phone, money and error helpers, catalogue, shared controllers
    auth, listings, farms, offers, orders, payments, mpesa,
    ledger, settlements, refunds, disputes, admin, market, ussd, audit
  migrations/     versioned SQL
  test/           database and end-to-end tests, the Daraja stand-in
web/
  src/
    lib/          API client, auth, translations, hooks, formatters
    components/   layout and shared pieces
    pages/        one file per screen, admin screens under pages/admin
docs/             this documentation
```

## Commands

| Command | Does |
|---|---|
| `npm run setup` | Install both projects from the lock files |
| `npm run build` | Build the web app, then the server |
| `npm run migrate` | Apply database migrations |
| `npm run create-admin -- "Name" 07XXXXXXXX "password"` | Create an administrator |
| `npm start` | Run the built server, which also serves the web app |
| `npm run dev:api`, `npm run dev:web` | Development servers with reload |
| `npm test` | API tests (needs a database with "test" in its name) |
| `npm run typecheck` | Type-check both projects |

## Rules of the codebase

1. **Money is never a float.** Use `dec()` and `toMoney()` from `common/money.ts`. Amounts are strings at every boundary.
2. **Status changes go through the move methods** (`moveOrder`, `moveDelivery`, `setStatus`). They check the transition table, use optimistic versions and write history. Do not update a status column directly.
3. **One transaction per use case.** Write the audit and history rows inside it.
4. **Lock before you change shared state.** Stock and payments use `SELECT ... FOR UPDATE`.
5. **Controllers stay thin.** Validate, call one service method, return.
6. **Services depend downward only** (see [architecture.md](architecture.md)).
7. **Messages are for people.** Error text is plain language that a farmer can act on.
8. **Never edit an applied migration.** Add a new one.
9. **No secrets in code or logs.**
10. **Strict TypeScript.** No `any` without a comment explaining why.

## Changing the database

1. Edit `api/src/db/schema.ts`.
2. Run `npx drizzle-kit generate --name short_description` in `api/` (with `DATABASE_URL` set).
3. Read the generated SQL. If you need a trigger, deferred constraint or other rule, add it with `npx drizzle-kit generate --custom --name rule_name` and write the SQL by hand.
4. Add a test that proves the rule, preferably in `db-integrity.spec.ts`.
5. Update [data-model.md](data-model.md).

## Adding an endpoint

1. Add the service method and its tests (happy path, each refusal, and the concurrent case if stock or money is involved).
2. Add a thin controller route with the correct `@Roles` or `@Public`.
3. Add the route to [api.md](api.md).
4. If it changes a status, update [state-machines.md](state-machines.md).

## Style

TypeScript strict mode is on for both projects. No formatter or linter is configured yet. Adding Prettier and ESLint is a sensible next step, and until then match the surrounding code.

## Branches and reviews

Keep changes small and focused. Anything touching payments, the ledger, authentication or migrations needs a second reviewer and a test that fails without the change.
