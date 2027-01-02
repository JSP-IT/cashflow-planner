# Changelog

All notable changes to this project are documented in this file. The format is based on
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Added

- **Several organizations on one server.** With the new setting `ORGANIZATIONS_PATH`, a folder with a settings file for each
  organization, one server process serves many of them. Each has its own address, database, sign-in and settings.
  Organizations are added, changed and removed while the others go on. The address of one that is stopping answers 503, and
  404 only when nothing uses its data any more: then it can be backed up, restored or deleted. Without the setting nothing
  changes.

## [0.8.1] - 2027-01-02

### Fixed

- The links to quotations, contracts and invoices also work when the addresses of the apps have a common beginning, such as
  `acme-cashflow.example.com` and `acme-contracts.example.com`. They were left out before.

## [0.8.0] - 2027-01-01

### Added

- In server mode, the payments recorded in **Invoicing** can be taken into the actual payments (`SUITE_RECORDED_PAYMENTS_URL`).
  The Actuals page lists the new ones, and a person chooses what each of them is: a new actual payment, the same money as an
  entry that is already there, nothing, or to be decided later. An entry of the same amount within a week is suggested. Each payment can be in the
  plan once, also when two people save at the same time.
- The Actuals page tells when a payment of the plan has been removed in Invoicing. The entry can then be deleted or kept.
- The overview and the forecast tell when recorded payments wait for a choice.

### Changed

- The forecast counts a payment taken from Invoicing on its day also when the actual payments have been recorded only through
  an earlier day, because its invoice is no longer expected.

### Fixed

- The comparison tables of the Actuals page can be scrolled with the keyboard on a narrow screen.

## [0.7.1] - 2027-01-01

### Changed

- The import of quotations tells where the file comes from: Quotation Calculator 0.14.0 has a button for it on its settings page.

## [0.7.0] - 2027-01-01

### Added

- In server mode, the expected payments of **Invoicing** can be in the forecast. A sale is then counted
  once while it goes from a quotation to a contract, to invoices and to their payment: what is on an invoice is no longer
  expected of the quotation or the contract, and a contract takes the place of the quotation it was made from. This
  happens only when the apps tell by id what a record was made from; nothing is guessed from names or amounts. The
  plan's own payments are never changed or left out. An open invoice stays in the forecast also when the actual payments
  are recorded through today.
- *From other apps* on the Plan page tells what was left out, and which invoice or contract has it. **Count in full**
  brings it back for that quotation or contract. The choice goes with backups and the suite's export and import.

### Fixed

- The import from Expense Calculator tells when a note is longer than the plan's 1,000 characters and only its beginning
  is taken. Earlier the end was left out without telling.
- *To Expense Calculator* no longer writes payments that have ended, such as a loan that has been paid back. Expense
  Calculator counted them as costs that go on. The message after the export tells how many payments were left out.

## [0.6.0] - 2026-12-26

### Added

- Signing out of Business Suite, or of any app of it, now ends the session in this app too, so that nobody stays
  signed in on a shared computer. The single sign-on provider has to be set up to tell the app; see the README.
- `ISOLATED_MODE=true` for the container and the Node.js server: they make no connections to other servers. The app works
  in local mode as before, and if single sign-on (`OIDC_ISSUER`) is set as well, the server does not start and tells
  why, so that nobody opens connections by mistake.

### Fixed

- The app follows the language chosen in Business Suite: it opens in that language and stays in it. Changing the
  language in the app changes it in the whole suite, and restoring a backup in server mode no longer changes it.
- Changing the language no longer clears what you have typed in the plan's settings but not saved.
- The header fits at every width. In server mode the menu went under the link to the suite and the sign-out button on
  laptops, and scrolled sideways on phones. The menu is now on a row of its own when there is no room beside it, and
  behind a menu button on small screens.
- The report page no longer scrolls sideways as a whole on phones: its tables scroll on their own. The printed report is as
  before.
- A shortage of cash that is already over is no longer listed as waiting in the dashboard's Today in Business Suite,
  and it no longer hides the next shortage ahead. Today now tells of the same shortage as the bell.
- A grey smudge in the top left corner is gone: it was the shadow of the hidden link that skips to the content.

### Changed

- The link back to Business Suite is now always the first item of the header, as in the suite's other apps, and
  always says **Business Suite**. On narrow screens it is on a thin row of its own above the app's name. The app's
  other texts call the suite Business Suite too, in both languages.
- In Finnish, the app and the other apps of Business Suite are called by their Finnish names everywhere, as here
  *Kassavirtasuunnittelu*, also in the forecast's lines from other apps and when the app is installed. Earlier the
  names were partly in English.
- The names of Staff Manager and Timesheet no longer have *JSP-* in front of them.
- The dashboard's Today can show only your own changes of the plan (**Only my tasks**). Payments and balances belong to the
  shared plan, so they are not in that choice.
- The page itself now carries the Content-Security-Policy, which lets it connect only to the address it came from. The
  protection holds also on web hosts that cannot send headers. A new test in a real browser goes through local mode
  and checks that nothing is sent anywhere.
- The README tells which operating modes there are, what works when a connection is missing, and what is exchanged with
  the other JSP-IT applications.

## [0.5.4] - 2026-12-26

### Changed

- The example data that JSP-IT Business Suite adds is now that of the example company the suite's apps share:
  Example Ltd (Esimerkki Oy) with its people and customers. The page's own **Load the example company** is as
  before.

## [0.5.3] - 2026-12-25

### Changed

- The new apps of JSP-IT Business Suite are shown by their names, JSP-StaffManager and JSP-Timesheet, and not by their
  ids.
- Updated fastify to 5.12.10 (the server) and lucide-react to 1.94.0 (the icons), and the development and test tools (Vite,
  Playwright, typescript-eslint, type packages).

## [0.5.2] - 2026-12-18

### Changed

- Updated lucide-react (the icons) to 1.91.0, and the development and test tools (Playwright, ESLint, jsdom, Testing
  Library, Node.js types). No visible changes.

## [0.5.1] - 2026-12-14

### Fixed

- **The suite's example data in one language:** when the plan was started in another language (for example by
  English example data or an English-speaking person), the Finnish example data kept the English default categories
  and base plan, so the suite dashboard showed Finnish payments as "5 200,00 € · Taxes and VAT". Adding the example
  data now gives the default categories and the base plan the names of the example's language while they still have
  the default names of another language. Categories the organisation has renamed are left as they are, and the
  renaming is not shown as anyone's change in the dashboard's feed.

## [0.5.0] - 2026-12-13

In server mode the forecast can show the expected payments of other JSP-IT Business Suite apps: quotations from
Quotation Calculator (suite issue #36) and the recurring payments of contracts from Contract Reminder (#37). Local
mode is unchanged.

### Added

- **Expected payments from other apps** (`SUITE_CASHFLOW_URLS`, the internal base addresses of the apps): the server
  asks each app's cashflow endpoint of the suite's integration contract (`GET /api/suite/cashflow?from=&to=`) with the
  signed-in person's own access token, for the forecast's days (at most 731), in parallel, at most 5 seconds each,
  and keeps the answer for 5 minutes per person. Any app that offers the endpoint can be listed.
- **In the forecast,** every expected payment is a read-only one-off line, "From Contract Reminder: Office lease",
  linked back to its record, in the overview, forecast, scenarios and report; the scenarios change it like any
  planned payment. Tags show the share counted and payments that are only last known.
- **On the Plan page,** the section *From other apps* lists the records of each app with their status, due dates and
  amounts, with *Include* to leave a record out and, for a sent quotation without a probability from its app, a *Win
  probability* (0–100 %) that weights it; such a quotation is not counted until one is set. A probability from the app
  (100 for an accepted quotation) is used as it is. *Refresh* asks the apps at once.
- **The choices are part of the plan:** a new record kind `links` (per app and record) in the browser's database, the
  server's database, backups (`links`, optional when reading) and the suite's export and import. They survive new
  answers of the apps; payments an app no longer gives disappear from the forecast.
- **When an app is down or slow,** its last known payments stay with a note and their time; one app failing never
  hides the others. The section also says when the person must sign in again (401), has no role in an app (403), the
  app's version has no cashflow endpoint (404, 405) or the app's currency is not the plan's.
- `GET /api/linked-payments` (viewer; 300 requests a minute) for the web page; `linkedPayments` in
  `GET /api/auth/status`.
- A README section *Expected payments from other apps*, the rules in `docs/integrations.md`, `docs/calculations.md`
  and `docs/backup-format.md`.
- Tests with stand-in apps (several apps, one down or slow, 401, 403, 404, 405, untrusted and oversized answers,
  caching and refresh, currencies), of the weighting and rounding, of choices surviving new answers, of backups and
  the suite export with choices, of the database migrations, and browser tests with axe checks in both themes.

### Changed

- The person's access and refresh tokens are kept with the session also when only `SUITE_CASHFLOW_URLS` is set.
- The browser's database is upgraded to version 2 (a store for the choices) when the new version is first opened.

## [0.4.0] - 2026-12-13

Importing Expense Calculator's costs again updates them instead of adding them twice.

### Added

- **Importing from Expense Calculator again** updates the payments that earlier imports created, matched by their
  source and the expense's name in any case, in one change (in server mode, all of it or none of it). The file decides
  the name, amount, schedule, category and notes; the plan keeps the day of the month, the weekend rule, the end, the
  scenario and the scenarios that leave the payment out. Payments entered by hand are never changed, even with the
  same name. Payments imported by earlier versions are matched too.
- **Expenses no longer in the file** (deleted, renamed, now variable or excluded) are listed with the reason and kept,
  unless the person ticks *Remove these payments from the plan*.
- **A preview table** of the import: for every expense the amount paid (and the earlier amount), how often it repeats,
  the first payment (and the earlier one), the category (new categories marked), how its VAT was handled (added, included,
  as written or none) and whether it becomes a new payment, updates one (and what changes) or is unchanged, with
  its line number. The file is recognised by its columns, and its language is shown.
- Expense Calculator's example categories (Premises, Personnel, Financing, Materials, in English and Finnish) go to
  the plan's matching default categories instead of new ones.
- A second expense with the same name as an earlier line is skipped and listed, so that importing again stays
  unambiguous.
- `samples/expense-calculator-updated-en.csv`: the example costs a few months later, to try importing again.
- A README section *Importing from Expense Calculator*; the rules in `docs/integrations.md`.
- Tests of both file formats, importing again, removing, invalid rows with line numbers, VAT variants, formula-like
  values, the size and row limits, the one-change save in the browser and in server mode, and browser tests with axe
  checks of the preview in both themes and languages.

### Changed

- The option *Replace earlier imports from Expense Calculator* is gone: importing again updates them instead.
- *Day of the month* applies to new payments; payments imported earlier keep their own day.
- A file larger than 2 MB is refused before it is read.
- Control characters are removed from the names, categories and notes of the file.

## [0.3.0] - 2026-12-13

The JSP-IT Business Suite's notifications and suite bar in server mode. Local mode is unchanged.

### Added

- **Notifications for the suite's bell** (`GET /api/suite/notifications?since=`, integration contract 1): editors and
  administrators are told when the base plan's forecast falls below the minimum balance, or below zero, from today on
  (kind `balance_below_minimum`; a warning, danger when the balance turns negative), with the lowest balance and a
  link to the forecast. One notification per stretch of days below the minimum, dated by the plan's last change, so it
  comes back as unread after someone changes the plan and the cash is still short, but not for the person who made
  that change. Viewers get none.
- **The suite bar** with `SUITE_URL` in server mode: a bell next to the link back to the dashboard with the person's
  number of unread notifications from the whole suite, linking to the dashboard's notification panel, and the suite
  administrators' messages as notices under the header with "Read more" and "Dismiss". The page asks its own server
  (`GET /api/suite-bar`, `POST /api/suite-bar/messages/<id>/dismiss`), which asks the dashboard with the person's own
  access token, waits at most 3 seconds and keeps the answer for a minute. Without an answer there is no bell and no
  message, and the app works as before. Finnish and English, light and dark, read out to screen readers.
- **`SUITE_INTERNAL_URL`**: the address at which the server reaches the dashboard (for example `http://portal:8080`
  in the suite's network); `SUITE_URL` by default.
- With `SUITE_URL` the server keeps the person's access and refresh tokens with their session, encrypted with a key
  derived from the session cookie, refreshes them when needed (one refresh per session at a time) and deletes them at
  sign-out. A database migration adds the column; sessions from before it simply have no bell until the next sign-in.
- The two suite bar routes are rate-limited like the suite endpoints (600 requests a minute per client address).
- Tests of the notifications, the suite bar with a stand-in dashboard and provider (timeouts, invalid answers,
  token refresh, dismissals with the CSRF header), the bell and banners in the page, and browser tests with axe
  checks in both themes.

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

[Unreleased]: https://github.com/JSP-IT/cashflow-planner/compare/v0.8.1...HEAD
[0.8.1]: https://github.com/JSP-IT/cashflow-planner/compare/v0.8.0...v0.8.1
[0.8.0]: https://github.com/JSP-IT/cashflow-planner/compare/v0.7.1...v0.8.0
[0.7.1]: https://github.com/JSP-IT/cashflow-planner/compare/v0.7.0...v0.7.1
[0.7.0]: https://github.com/JSP-IT/cashflow-planner/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/JSP-IT/cashflow-planner/compare/v0.5.4...v0.6.0
[0.5.4]: https://github.com/JSP-IT/cashflow-planner/compare/v0.5.3...v0.5.4
[0.5.3]: https://github.com/JSP-IT/cashflow-planner/compare/v0.5.2...v0.5.3
[0.5.2]: https://github.com/JSP-IT/cashflow-planner/compare/v0.5.1...v0.5.2
[0.5.1]: https://github.com/JSP-IT/cashflow-planner/compare/v0.5.0...v0.5.1
[0.5.0]: https://github.com/JSP-IT/cashflow-planner/compare/v0.4.0...v0.5.0
[0.4.0]: https://github.com/JSP-IT/cashflow-planner/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/JSP-IT/cashflow-planner/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/JSP-IT/cashflow-planner/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/JSP-IT/cashflow-planner/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/JSP-IT/cashflow-planner/releases/tag/v0.1.0
