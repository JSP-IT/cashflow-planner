# Changelog

All notable changes to this project are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.0] - 2026-12-12

An optional server mode for JSP-IT Business Suite. Without any settings the application is the same browser-only app
as before.

### Added

- **Server mode**, switched on with `OIDC_ISSUER`: sign-in through OpenID Connect (for example the Keycloak of
  JSP-IT Business Suite), and one plan stored on the server in SQLite and shared by the organisation. There is no
  password sign-in.
- **Roles** from the provider: `viewer` (read only, may export), `editor` (payments, scenarios, categories, imports
  and plan settings) and `admin` (also restoring a backup that replaces the plan, the example company and deleting
  all data). People without a role get no access.
- **Personal settings** in server mode: the language, the scenario in use and the periods of the forecast stay in
  each browser; everything else is shared.
- **Working together:** every change is sent with the versions it is based on and stored in one transaction. When
  someone else changed the plan in between, the change is refused and the latest plan is shown with a note. The plan
  reloads when you come back to the tab; a change that cannot reach the server is sent again in order, and an ended
  session offers to sign in again.
- **JSP-IT Business Suite endpoints** (integration contract 1): `GET /api/suite/summary` (cash today, the lowest
  balance ahead, payments and income of the next 7 days), `GET /api/suite/feed` (the day's payments, income, actual
  payments, balance warnings and changes to the plan by person), `GET /api/suite/agenda` (payments, income, actual
  payments and balance warnings for the suite's calendars), `GET`/`POST`/`DELETE /api/suite/demo` (the example
  company as removable example data) and `GET /api/suite/export`, `GET`/`POST /api/suite/import` (the
  `cashflow-planner-suite-export` format, version 1) for moving the plan to another installation.
- **Rate limits** on single sign-on (120 requests a minute per client address for starting it and for the callback)
  and on the JSP-IT Business Suite endpoints (600 a minute per client address and endpoint), answered with 429 and
  `Retry-After`. Behind the suite's reverse proxy everyone shares one address, so the limits are sized for a whole
  organisation.
- Moving a plan from a browser to the server: export a backup in local mode and restore it in server mode as an
  administrator.
- Browser tests of server mode, with axe accessibility checks as an administrator, as a viewer and signed out, in
  both themes and languages; server tests with a stand-in OpenID Connect provider.
- Server-mode screenshots in the README, in light and dark.

### Changed

- The container image runs a small Node.js 24 server instead of nginx: unprivileged, works with a read-only root
  filesystem, with a health check at `/healthz` and the same security headers. Without settings it runs in local
  mode and stores nothing, so existing deployments keep working unchanged.
- The web page asks `api/config`, relative to the page, once at start to learn the mode. The build has a file there
  that says local mode, so the static site archives still work on any static host, also in a sub-folder, in local
  mode and without a failed request in the browser's console.
- The service worker never handles the API or sign-in requests.

## [0.1.1] - 2026-12-11

Conformance with version 1.0.0 of the JSP-IT application interoperability standard.

### Added

- Backups carry the format version also as `formatVersion`, the name the standard uses, next to `version`. Restoring
  reads `formatVersion` and falls back to `version`, so backups of 0.1.0 are restored as before, and 0.1.0 can
  restore the new backups.
- An *Interoperability* section in the README: the areas of the standard the application adopts and the tests of
  each.
- A test that the Finnish and English texts have the same keys and placeholders.

### Changed

- Amounts and percentages are formatted with the browser's locale data (`Intl.NumberFormat`) instead of by hand.
  Finnish looks the same (`1 234,50 €`). In English, negative amounts and percentages have a hyphen-minus (`-€200.00`), and Swedish,
  Norwegian and Danish crowns are shown as `kr 1,234.50`; in Finnish as `1 234,50 SEK`, `NOK` and `DKK`, which
  tells them apart. Values in input fields and CSV files are unchanged.

## [0.1.0] - 2026-12-09

### Added

- Opening balance and date, forecast length of 1–36 months, currency and an optional minimum balance.
- Planned income and payments, one-off or repeating every n weeks, months or years, with an end date or a number of
  payments, a weekend rule, a category and notes.
- Monthly and weekly forecasts with the opening, income, payments, net, closing and lowest end-of-day balance of
  every period, and the payments of each period.
- Warnings for the first day the balance turns negative or falls below the minimum.
- Scenarios: percentage changes and delays of income and payments, items left out and items of a scenario's own,
  compared in one chart and a table.
- Actual payments, entered by hand or imported from a bank statement saved as CSV, compared with the plan by period
  and category, and a rolling forecast that continues from the actual figures.
- Accessible SVG charts with keyboard navigation, tooltips and table views; a summary dashboard.
- Printable report, also saved as PDF through the browser.
- CSV import and export of planned and actual payments, and CSV export of the forecast.
- Import of accepted and sent quotations from Quotation Calculator; import and export of fixed expenses for Expense
  Calculator; documented file contracts.
- JSON backup and restore, validated completely before anything is replaced.
- Exact arithmetic in whole cents with one documented rounding rule.
- Example company with three scenarios and two months of actual payments.
- Finnish and English interface, light and dark theme following the device setting, desktop and mobile layouts.
- Offline use after the first visit (service worker).
- Docker image (unprivileged nginx with a strict Content-Security-Policy), CI with browser and accessibility tests,
  and a release workflow with archives, checksums and a multi-arch container image.

[Unreleased]: https://github.com/JSP-IT/cashflow-planner/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/JSP-IT/cashflow-planner/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/JSP-IT/cashflow-planner/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/JSP-IT/cashflow-planner/releases/tag/v0.1.0
