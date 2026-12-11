# Cashflow Planner

[![CI](https://github.com/JSP-IT/cashflow-planner/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/JSP-IT/cashflow-planner/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/JSP-IT/cashflow-planner)](https://github.com/JSP-IT/cashflow-planner/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178c6)
![React 19](https://img.shields.io/badge/React-19-149eca)
![Vite](https://img.shields.io/badge/Vite-8-646cff)

Plan the **cash flow of a small business** in the browser. Start from the money in the bank, add the **income you
expect** and the **payments you must make**, once or **repeating** weekly, monthly, quarterly or yearly, and see the
balance **day by day** in **monthly and weekly forecasts**. Cashflow Planner **warns you before the balance turns
negative** or falls below the buffer you want to keep. Try **scenarios** (customers paying late, lower sales, a new
investment) side by side, record **actual payments** or import a bank statement and compare them with the plan, and
print a **report** or save it as PDF. Plans move in and out as **CSV** and **JSON backups**, and accepted quotations
from **Quotation Calculator** and fixed expenses from **Expense Calculator** can be imported. The interface is in
**Finnish and English**, in light and dark.

There is **no server, no account and no external service**: the application is a static web page, your data is
stored only in your own browser (IndexedDB), and after the first visit it also works **offline**.

**Cashflow Planner or Expense Calculator?** [Expense Calculator](https://github.com/JSP-IT/expense-calculator)
works out what running the business costs, and how much you must sell to break even. Cashflow Planner plans **when**
the money comes in and goes out, and whether there is enough in the bank on every day in between. They work well
together: import the fixed expenses from Expense Calculator and add the timing of your sales.

![The overview of the example company: today's balance, the lowest balance, the balance chart and the next payments](docs/screenshots/overview.png)

## Contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Quick start](#quick-start)
- [Using the application](#using-the-application)
- [Calculations and rounding](#calculations-and-rounding)
- [CSV import and export](#csv-import-and-export)
- [Quotation Calculator and Expense Calculator](#quotation-calculator-and-expense-calculator)
- [Backups, storage and offline use](#backups-storage-and-offline-use)
- [Example company and sample files](#example-company-and-sample-files)
- [Deployment](#deployment)
- [Interoperability](#interoperability)
- [Development](#development)
- [What Cashflow Planner is not](#what-cashflow-planner-is-not)
- [Security](#security)
- [License](#license)

## Features

- **Opening balance and date**, a forecast of 1–36 months, the currency (EUR, SEK, NOK, DKK, USD, GBP) and an
  optional **minimum balance** to keep as a buffer.
- **Planned income and payments:** one-off or repeating every *n* weeks, months or years, with an end date or a
  number of payments, a **weekend rule** (keep the date, the Friday before or the Monday after), a category and notes.
  Payments on the 31st are paid on the last day of shorter months.
- **Monthly and weekly forecasts** with the opening, income, payments, net, closing and **lowest end-of-day
  balance** of every period, and the payments of each period one click away.
- **Negative cash warnings:** the first day the balance turns negative or falls below the minimum, and the lowest
  balance of the forecast, on every page that shows a forecast.
- **Scenarios:** income or payments up or down by a percentage, arriving later by a number of days, items left out,
  or items of the scenario's own. Compare up to eight in one chart and all of them in a table.
- **Actual vs forecast:** record actual payments by hand or import a bank statement saved as CSV, compare them with
  the plan by period and category, and let the forecast **continue from the actual figures** (a rolling forecast).
- **Interactive, accessible charts:** the balance as a step line with the minimum and today, income and payments as
  bars; hover or use the arrow keys for the figures of a period, and every chart has a table view.
- **Summary dashboard** with today's balance, the lowest balance, the balance at the end and the next 30 days.
- **Printable report** (or PDF through the browser's print dialog) with key figures, assumptions, the chart, the
  forecast by period, the planned payments and how the figures are calculated.
- **CSV import and export** of planned and actual payments and of the forecast, with a check of every row before
  anything is imported.
- **Quotation Calculator and Expense Calculator:** documented file contracts in both directions.
- **JSON backup and restore**, validated completely before anything is replaced.
- **Exact arithmetic** in whole cents with one documented rounding rule; the same plan always gives the same
  forecast.
- **Finnish and English**, **light and dark** following the device setting, desktop and mobile layouts, keyboard
  operable and labelled for screen readers; works **offline** after the first visit.

## Screenshots

| | |
|---|---|
| ![Forecast with a negative balance warning](docs/screenshots/forecast.png) | ![Scenarios side by side](docs/screenshots/scenarios.png) |
| The forecast of a scenario turns negative: the warning, the lowest balance and the figures of January | Four scenarios in one chart and side by side |
| ![Planned payments](docs/screenshots/plan.png) | ![A recurring payment](docs/screenshots/payment-dialog.png) |
| Planned payments with their schedule and next payment | A recurring payment with a weekend rule and a preview of its dates |
| ![Actual and planned](docs/screenshots/actuals.png) | ![Printable report](docs/screenshots/report.png) |
| Actual payments compared with the plan | The printable report |
| ![Import from Quotation Calculator](docs/screenshots/quotation-import.png) | ![Settings and backups](docs/screenshots/settings.png) |
| Accepted and sent quotations become expected income | Plan settings, categories and backups |
| ![Overview in the dark theme](docs/screenshots/overview-dark.png) | ![Scenarios in the dark theme](docs/screenshots/scenarios-dark.png) |
| The dark theme follows the device setting | Scenarios in the dark theme |
| ![Overview in Finnish](docs/screenshots/overview-fi.png) | ![Weekly forecast in Finnish, dark](docs/screenshots/forecast-fi-dark.png) |
| Kassavirtasuunnittelu: the interface in Finnish | The forecast in Finnish, dark |

On a phone:

<p>
  <img src="docs/screenshots/mobile-overview.png" alt="Overview on a phone" width="260">
  <img src="docs/screenshots/mobile-plan.png" alt="Planned payments on a phone" width="260">
</p>

## Quick start

**With Docker:**

```bash
docker compose up -d --build
```

Open http://localhost:8080 (set `PORT=9000` to use another port). A ready-made image is published for every release:

```bash
docker run -d -p 8080:8080 --read-only --tmpfs /tmp ghcr.io/jsp-it/cashflow-planner:0.1
```

**From a release:** download `cashflow-planner-v0.1.1.zip` from the
[releases](https://github.com/JSP-IT/cashflow-planner/releases), check it against `SHA256SUMS` and copy the
contents to any static web server (see [Deployment](#deployment)).

**From source** (Node.js 24 or later):

```bash
npm ci
npm run dev        # http://localhost:5173
```

The first time you open the application, choose **Load the example company** to see a finished plan.

## Using the application

1. **Settings → Plan:** enter the opening balance (the money in the bank at the start of the opening date), the
   opening date, the forecast length and, if you want a buffer, the minimum balance.
2. **Plan:** add the income you expect and the payments you must make. A payment can be one-off or repeat; the
   dialog shows its next dates in the forecast. Amounts are what moves in or out of the bank account, VAT included.
   You can also import payments from CSV, Quotation Calculator or Expense Calculator.
3. **Overview and Forecast:** see the balance day by day, month by month or week by week. A warning tells you the
   first day the balance turns negative or falls below the minimum. Select a period in the table for its payments.
4. **Scenarios:** create a scenario, change income or payments by a percentage, delay them, leave items out, or add
   items that belong to that scenario only (choose it under **Belongs to** when you add a payment). Compare the
   scenarios, and choose the one to use on the other pages.
5. **Actuals:** record what actually came in and went out, or import a bank statement saved as CSV, and set
   **Actuals recorded through**. The forecast then uses the actual payments up to that day and the plan after it, and
   the comparison shows where reality differed from the plan.
6. **Report:** print the plan or save it as PDF with the browser's print dialog.

**Keyboard:** every page works with the keyboard. In a chart, use the left and right arrow keys (Home and End for the
first and last period) to read the figures of each period; Escape hides them. **Show as table** gives the same
figures as a table.

## Calculations and rounding

The full rules, with examples, are in [docs/calculations.md](docs/calculations.md). In short:

- Amounts are **whole cents** (integers); floating-point numbers are never used for money.
- The only rounding is a scenario's percentage change: applied **to each payment**, rounded once to whole cents,
  **half away from zero** (€1,234.57 − 15 % = €1,049.38).
- The balance is calculated at the **end of every day**; the lowest balance catches a shortage in the middle of a
  month that ends positive.
- Monthly payments on the 29th–31st are paid on the **last day** of shorter months, and return to the original day
  the month after. The weekend rule moves a Saturday or Sunday payment without changing the schedule.
- Payments scheduled **before the opening date** are not included: the opening balance already reflects them.
  A scenario's delay never moves them in, and a delay past the end of the forecast moves a payment out of it.
- With **actuals recorded through** a date, actual payments replace planned ones up to that date.
- The forecast is a pure function of the plan: the same plan (or the same backup on another device) always gives
  the same figures.

## CSV import and export

The formats, with every column name in English and Finnish, are in [docs/csv-format.md](docs/csv-format.md).

- **Planned payments** (Plan): name, direction, amount, date, repeat, interval, end date, number of payments, weekend
  rule, category, scenario and notes. Without a direction column, negative amounts are payments.
- **Actual payments** (Actuals): your own exports, or most **bank statements** saved as CSV (a date, a description
  and a signed amount).
- **Forecast** (Forecast): one row per month or week, for spreadsheets.
- Comma, semicolon or tab delimited, detected automatically; UTF-8 or Windows-1252; `1 250,50` and `1,250.50`.
  Every row is checked, problems are listed with their line numbers, and nothing is imported until you confirm.
- Exports are UTF-8 with a byte order mark, with semicolons and decimal commas in Finnish and commas and decimal
  points in English. Cells that a spreadsheet would run as a formula are protected.

## Quotation Calculator and Expense Calculator

Cashflow Planner works on its own. It also reads and writes the files of two other JSP-IT applications; the contracts
are in [docs/integrations.md](docs/integrations.md).

- **From [Quotation Calculator](https://github.com/JSP-IT/quotation-calculator):** its export document (JSON). Accepted
  quotations become expected income on the day of acceptance plus the payment term; sent quotations can be included
  on the last day of validity plus the payment term, for example in a scenario of their own.
- **From [Expense Calculator](https://github.com/JSP-IT/expense-calculator):** its expense CSV. Fixed expenses become
  monthly, quarterly or yearly payments on the day you choose, with VAT added so that the plan shows what is paid.
- **To Expense Calculator:** the recurring payments as the same CSV, as fixed expenses.

There is no network connection between the applications: you move the files.

## Backups, storage and offline use

All data is stored in **IndexedDB in your browser, on this device only**. Nothing is sent anywhere. Clearing the
browser's site data for the page deletes it, and another browser or device does not see it.

- **Settings → Export backup (JSON)** saves the whole plan in one file. Export one regularly and keep it somewhere
  safe. The format is documented in [docs/backup-format.md](docs/backup-format.md).
- **Settings → Restore from backup** replaces all data in this browser with a backup. The file is validated
  completely first (types, ranges, dates, references); a damaged file is refused and nothing changes.
- A backup is also the way to move a plan to another browser or computer.
- **Offline:** after the first visit, a service worker keeps a copy of the application in the browser, so it opens
  and works without a network connection. A new version is loaded the next time the page is opened online.

## Example company and sample files

**Load the example company** (on the empty overview or in Settings) loads Harbour Lane Renovations Ltd (Rantakadun
Remontti Oy in Finnish), a small renovation business with weekly private customers, monthly maintenance contracts,
two larger projects, salaries, taxes, rent, leasing and a bank loan. The plan starts two months before today and has
two months of actual payments, and three scenarios: customers paying three weeks late, sales 15 % lower and a new van.

The [samples](samples) folder contains files made with the example company:

- [sample-backup.json](samples/sample-backup.json): a backup to restore.
- [planned-payments-en.csv](samples/planned-payments-en.csv), [planned-payments-fi.csv](samples/planned-payments-fi.csv)
  and [actual-payments-en.csv](samples/actual-payments-en.csv): CSV exports to import back or use as a template.
- [forecast-late-payments-en.csv](samples/forecast-late-payments-en.csv): the monthly forecast of a scenario.
- [cashflow-report-en.pdf](samples/cashflow-report-en.pdf) and [cashflow-report-fi.pdf](samples/cashflow-report-fi.pdf):
  the printed report.
- [quotation-calculator-export.json](samples/quotation-calculator-export.json),
  [expense-calculator-en.csv](samples/expense-calculator-en.csv), [expense-calculator-fi.csv](samples/expense-calculator-fi.csv)
  and [to-expense-calculator-en.csv](samples/to-expense-calculator-en.csv): files for and from the other applications.

The company, people, customers and figures are invented.

## Deployment

The application is a static site: `npm run build` (or a release archive) produces `index.html`, an `assets` folder,
`sw.js`, `manifest.webmanifest` and `favicon.svg`. It uses relative paths and hash-based addresses (`#/forecast`),
so it works from any folder or subpath and needs no rewrite rules. Serve it over **HTTPS**: browsers keep IndexedDB
data per origin (scheme, host and port), so keep the same address once people use it, and service workers (offline
use) need HTTPS except on `localhost`.

**Docker** (unprivileged nginx with security headers and a health check at `/healthz`, see [nginx.conf](nginx.conf)):

```bash
docker compose up -d --build            # http://localhost:8080
docker build -t cashflow-planner . && docker run -d -p 8080:8080 --read-only --tmpfs /tmp cashflow-planner
```

The image is published for `linux/amd64` and `linux/arm64` as `ghcr.io/jsp-it/cashflow-planner:<version>`.

**nginx:** copy the files to the web root and use the headers from [nginx.conf](nginx.conf), in particular the
Content-Security-Policy, and serve `index.html` and `sw.js` with `Cache-Control: no-cache` so that new versions
are picked up:

```nginx
add_header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'" always;
```

**Caddy:**

```caddyfile
cashflow.example.com {
    root * /srv/cashflow-planner
    file_server
    header Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
    header X-Content-Type-Options nosniff
    header Referrer-Policy no-referrer
    @fresh path / /index.html /sw.js /manifest.webmanifest
    header @fresh Cache-Control no-cache
}
```

**GitHub Pages or any static host:** publish the contents of `dist/`. Static hosts that cannot set headers still
work, without the extra protection of the Content-Security-Policy header.

**On one computer:** run `npx vite preview` after `npm run build`, or any local static file server. Opening
`index.html` directly from the file system does not work, because browsers do not load JavaScript modules from
`file://` addresses.

## Interoperability

Cashflow Planner adopts areas 1, 3, 7, 8, 9 and 10 of the
[JSP-IT application interoperability standard](https://github.com/JSP-IT-Solutions-Group/.github/blob/main/docs/interoperability/README.md),
version **1.0.0**. It is a browser app: there is no server, so it has **no API, no events or webhooks and no sign-in**
yet, and areas 2 (REST APIs), 4 (OpenID Connect), 5 (events and webhooks) and 6 (idempotency) do not apply. A server
mode that would add them is planned in
[JSP-IT/jsp-business-suite#35](https://github.com/JSP-IT/jsp-business-suite/issues/35).

| Area | In Cashflow Planner | Tests |
|---|---|---|
| 1. Independent deployment | A static site with its own data store (IndexedDB in each browser); no settings, no other app or service needed; reads and writes other apps' files only through the documented contracts in [docs/integrations.md](docs/integrations.md); a `linux/amd64` and `linux/arm64` image and a release archive for any static web server. | The Docker smoke test and the arm64 build in CI; `e2e`: *keeps working offline after the first visit* |
| 3. Identifiers | App id `cashflow-planner`; every record has a random UUID and a version; backups keep the ids. There is no installation id while the app has no server. | `test/storage.test.ts`: *round-trips all data exactly*, *stores changes and increases the version of changed records*, and the duplicate id case of *refuses %s* |
| 7. Data import and export | The whole plan as a JSON backup (`format` `cashflow-planner-backup`, `formatVersion` 1, also written as `version`; see [docs/backup-format.md](docs/backup-format.md)), checked completely before anything is replaced; a newer format version is refused. CSV in each language's convention, with a byte order mark; the printed report for reading only. | `test/storage.test.ts` (*backups*: the round trip, every refused case, *writes the format version as formatVersion and version, and reads either*, *leaves the stored data unchanged when a backup is refused*), `test/csv.test.ts`, `test/samples.test.ts`; `e2e`: *exports a backup and restores it after deleting everything* |
| 8. Finnish and English | Every page, message, CSV heading and the report in both languages; the page's `lang` follows the language. Money and percentages are formatted with the browser's locale data (`Intl.NumberFormat`): `1 234,50 €`, `€1,234.50`. Dates and month names are spelled out by the app, so every browser shows the same text. | `test/i18n.test.ts` (the same keys and placeholders in both languages), `test/money.test.ts` (*formatting*), `test/app.test.tsx`: *switches the language and keeps it*; `e2e`: the accessibility check in `en-GB` and `fi-FI` |
| 9. Accessibility and user interface | The standard's target is WCAG 2.2 AA, in light and dark; keyboard operation of every page and chart, with a table view of each chart. | `e2e`: *has no accessibility violations* (axe-core with the WCAG 2.0 and 2.1 A and AA rules and the WCAG 2.2 AA rules, on every page, in both themes and languages), *works with the keyboard*; `test/app.test.tsx`: *moves between the periods of a chart with the keyboard* |
| 10. Security, privacy and tenant isolation | One plan per browser, nothing sent anywhere, no third-party requests; a strict Content-Security-Policy and security headers; backups and CSV files are untrusted input: every field is checked, and CSV cells that a spreadsheet would run as a formula are protected. | `test/storage.test.ts`: *refuses %s*; `test/csv.test.ts`: *protects against spreadsheet formulas*; the CI checks that the build has no inline scripts or styles, and the security headers in the Docker smoke test |

The automated accessibility check is not an audit. Cashflow Planner has not been tested together with another
application; it exchanges files with Quotation Calculator and Expense Calculator by their documented formats.

## Development

Requirements: Node.js 24 or later.

```bash
npm ci
npm run dev          # development server with hot reload
npm run lint         # ESLint
npm run typecheck    # TypeScript
npm test             # Vitest: money, dates, recurrence, forecast, scenarios, actuals, CSV, integrations, storage, backups and UI
npm run build        # static site in dist/
npm run test:e2e     # Playwright: keyboard use, offline, backups, imports, printing and axe accessibility checks
npm run licenses     # licence check of production dependencies
```

The browser tests build the site and serve it with `vite preview` (port 4173, or `E2E_PORT`). They use Chromium from
`npx playwright install chromium`, or an installed browser with `E2E_CHANNEL=msedge` or `E2E_CHANNEL=chrome`;
`E2E_BASE_URL=http://localhost:8080/` tests a running copy such as the Docker image.

Project layout:

| Path | Contents |
|---|---|
| `src/domain` | Data model, money and date arithmetic, defaults and the example company |
| `src/forecast` | Recurrence, the forecast and the actual-vs-plan comparison: pure functions, no UI or storage |
| `src/io` | CSV, JSON backups and the Quotation Calculator and Expense Calculator contracts |
| `src/storage` | IndexedDB database and the application state |
| `src/components`, `src/pages` | React user interface and the SVG charts |
| `src/i18n` | Finnish and English texts |
| `test`, `e2e` | Unit and UI tests (Vitest), browser tests (Playwright) |
| `scripts/screenshots.mjs` | Recreates the README screenshots and the sample files |

The data layer is ready for a later server mode: the forecast does not know where the data comes from, every record
has an id and a version, and the application state talks to storage through one interface (`src/storage/db.ts`).

## What Cashflow Planner is not

Cashflow Planner is a planning aid for the figures you enter. It does not give **investment or financing advice**,
it is **not accounting** or certified financial reporting, it does **not connect to banks** and it **never makes
payments**. Check important decisions with your accountant.

## Security

See [SECURITY.md](SECURITY.md) for how to report vulnerabilities and how the application handles your data.

## License

[MIT](LICENSE). The licences of the dependencies were reviewed before release; see
[docs/dependency-licenses.md](docs/dependency-licenses.md).

Cashflow Planner is also offered as the JSP-Product™ solution JSP-CashflowPlanner™.
