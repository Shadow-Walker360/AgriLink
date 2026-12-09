# Development guide

## Prerequisites

Node.js 20 or newer and PostgreSQL. It was developed and tested on PostgreSQL 16.2; earlier versions are untested.

## Setting up on Windows 10

This works on a machine with 4 GB of RAM: the running app uses about 100 MB. Run these in PowerShell, from the project folder (the one that contains `api`, `client` and `docs`).

1. **Install** [Node.js LTS](https://nodejs.org) and [PostgreSQL for Windows](https://www.postgresql.org/download/windows/). Remember the password you give the `postgres` user.
2. **Create two databases.** Open "SQL Shell (psql)" from the Start menu and run:
   ```sql
   CREATE DATABASE agrilink;
   CREATE DATABASE agrilink_test;
   ```
   The second is for the tests. They erase everything in the database they use, so they refuse to run unless its name contains "test".
3. **Create your settings file:**
   ```powershell
   copy api\.env.example api\.env
   notepad api\.env
   ```
   Set `DATABASE_URL` (with your password; write special characters as codes, for example `@` as `%40`) and `JWT_SECRET`. Generate a secret with:
   ```powershell
   node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"
   ```
4. **Install, build, create the tables, create the first administrator:**
   ```powershell
   npm run setup
   npm run build
   npm run migrate
   npm run create-admin -- "Your Name" 0712345678 "a password of at least 12 characters"
   ```
5. **Start it** and open http://localhost:3000:
   ```powershell
   npm start
   ```

M-Pesa is optional while you look around. Until it is configured the app refuses to take payments.

### Working on the code

Run these in two PowerShell windows. The client reloads as you edit and forwards `/api` requests to the API.

```powershell
npm run dev:api
npm run dev:client      # opens on http://localhost:5173
```

Start the API first. If the client window prints `ECONNREFUSED` for every request, the API is not running on port 3000. If you changed `PORT`, tell the client: `$env:API_URL = "http://localhost:3001"` before `npm run dev:client`.

### Running the tests

```powershell
$env:DATABASE_URL = "postgresql://postgres:YOUR_PASSWORD@localhost:5432/agrilink_test"
npm test
```

`npm run test:unit` needs no database. Close other heavy programs while the end-to-end tests run on a 4 GB machine.

### Demo data

```powershell
npm run seed-demo -- --password "a long password of your choice"
npm run seed-demo -- --remove
```

### Common problems

| Message or symptom | Fix |
|---|---|
| `Invalid environment: ...` when the API starts | The message names the missing or invalid setting in `api\.env` |
| Cannot connect to the database | PostgreSQL is not running, or the password in `DATABASE_URL` is wrong |
| Port already in use | Add `PORT=3001` to `api\.env` |
| You changed code but `localhost:3000` looks the same | Run `npm run build` again, then `npm start` |
| `npm run create-admin` cannot find a file | Run `npm run build` once first. The script runs the built version |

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
client/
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
| `npm run dev:api`, `npm run dev:client` | Development servers with reload |
| `npm test` | All tests. The end-to-end tests need a database with "test" in its name |
| `npm run test:unit`, `npm run test:e2e` | Only the unit tests (no database) or only the end-to-end tests |
| `npm run seed-demo -- --password "..."` | Add labelled demo accounts and produce (`--remove` takes them out) |
| `npm run format`, `npm run format:check` | Format the code with Prettier, or check that it is formatted |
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
