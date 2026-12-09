# Changelog

Format follows [Keep a Changelog](https://keepachangelog.com). Versions follow [Semantic Versioning](https://semver.org).

## [0.4.0] - 2026-12-08

### Added

- Unit tests next to the code they test (`api/src/**/*.spec.ts`, 118 tests) with mocked dependencies, and end-to-end tests renamed to `api/test/*.e2e-spec.ts`. 229 tests in total.
- `DEPLOYMENT.md`, `CONTRIBUTIONS.md` (a template), a demo script and a submission checklist.
- A README with screenshots, a features list, the advanced feature, the tech stack, setup and honest limitations.
- A Postman collection of all 54 requests.
- `npm run seed-demo` for labelled demo accounts and produce.
- Prettier formatting, a GitHub Actions workflow, a pull request template and a contributing guide.

### Changed

- The frontend folder is now `client/` (was `web/`), and its command is `npm run dev:client`.
- The Windows setup steps moved from the README into [docs/development.md](docs/development.md).

## [0.3.0] - 2026-12-07

### Added

- `staging` environment: the same strict rules as production, but it may use Safaricom's sandbox and is hidden from search engines (`robots.txt` disallows everything and every page carries `noindex`).
- `DATABASE_SSL` (`disable`, `require`, `verify`) for hosted databases.
- `MPESA_TRANSACTION_TYPE`, so Safaricom's Paybill sandbox shortcode can be used for staging tests. Production stays on Buy Goods.
- The deployment guide, [docs/deployment.md](docs/deployment.md).
- 12 more tests (121 in total).

### Changed

- `NODE_ENV` must now be `development`, `staging`, `production` (or `test` for the tests). Other values are refused.
- Test switches (disabled rate limiting, a replacement Safaricom address) are now honoured in development and tests only, not in staging.

## [0.2.0] - 2026-12-06

### Added

- Company landing page at `/`, built from the AgriLink portfolio site, with Sign in and Create account in its header and hero. The marketplace moved to `/market`.
- Search engine readiness: page titles and descriptions, canonical addresses, Open Graph and Twitter tags, structured data (`Organization`, `WebSite`, `WebApplication`), `robots.txt`, `sitemap.xml` and a sitemap of produce for sale.
- Titles and descriptions that follow the marketplace filters and the listing being viewed.
- Per-listing share previews and real 404 status for unknown addresses.
- `SITE_URL` setting, required in production.
- A shared brand mark in the app and favicon.
- 14 tests for the above (109 in total) and the document [Search visibility and launch](docs/seo-and-launch.md).

### Changed

- Signed-in buyers now go to `/market` after signing in.

## [0.1.0] - 2026-12-05

First release.

### Added

- Accounts for farmers, buyers and administrators, with sign-in by phone or email, account lockout and rotating refresh tokens.
- Produce listings, farms, search, filters, versioned edits and a lifecycle (pause, resume, withdraw).
- Offers with counteroffers and full negotiation history.
- Orders with separate order, payment and delivery stages, partial acceptance and automatic cancellation of unpaid orders.
- M-Pesa Buy Goods STK Push with idempotent start, protected callback, verification query and a reconciliation job.
- Double-entry ledger with database-enforced balance and immutability.
- Farmer settlement, buyer refunds and disputes, with admin approval and receipt recording.
- Admin area: overview, people, payments to review, payouts, refunds, disputes and a balance check.
- Sold and asking price board.
- USSD menus for farmers on basic phones.
- Responsive web app in English and Swahili.
- Documentation set, decision records and 95 automated tests.

### Known limitations

See [Known limitations](docs/architecture.md#11-known-limitations).
