# Changelog

All notable changes to this project are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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

[Unreleased]: https://github.com/JSP-IT/cashflow-planner/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/JSP-IT/cashflow-planner/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/JSP-IT/cashflow-planner/releases/tag/v0.1.0
