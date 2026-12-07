# Changelog

Format follows [Keep a Changelog](https://keepachangelog.com). Versions follow [Semantic Versioning](https://semver.org).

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
