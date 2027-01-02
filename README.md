# Cashflow Planner

[![CI](https://github.com/JSP-IT/cashflow-planner/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/JSP-IT/cashflow-planner/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/JSP-IT/cashflow-planner)](https://github.com/JSP-IT/cashflow-planner/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178c6)
![React 19](https://img.shields.io/badge/React-19-149eca)
![Vite](https://img.shields.io/badge/Vite-8-646cff)

> **Part of [Business Suite](https://github.com/JSP-IT/jsp-business-suite)**: JSP-IT business apps as one self-hosted suite, with single sign-on, a shared dashboard and one Docker Compose setup. Cashflow Planner also works on its own, as described below.

Plan the **cash flow of a small business** in the browser. Start from the money in the bank, add the **income you
expect** and the **payments you must make**, once or **repeating** weekly, monthly, quarterly or yearly, and see the
balance **day by day** in **monthly and weekly forecasts**. Cashflow Planner **warns you before the balance turns
negative** or falls below the buffer you want to keep. Try **scenarios** (customers paying late, lower sales, a new
investment) side by side, record **actual payments** or import a bank statement and compare them with the plan, and
print a **report** or save it as PDF. Plans move in and out as **CSV** and **JSON backups**, and accepted quotations
from **Quotation Calculator** and fixed expenses from **Expense Calculator** can be imported. The interface is in
**Finnish and English**, in light and dark. In Finnish the app is called *Kassavirtasuunnittelu*.

It works on its own, without a server, an account or any other application: the plan stays in your own browser, and
after the first visit the page works **offline** too. An organisation can also share one plan on its own server with
single sign-on. See [Operating Modes and Deployment Options](#operating-modes-and-deployment-options).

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
- [Operating Modes and Deployment Options](#operating-modes-and-deployment-options)
- [Integrations with other JSP-IT applications](#integrations-with-other-jsp-it-applications)
- [Calculations and rounding](#calculations-and-rounding)
- [CSV import and export](#csv-import-and-export)
- [Quotation Calculator and Expense Calculator](#quotation-calculator-and-expense-calculator)
  - [Importing from Expense Calculator](#importing-from-expense-calculator)
- [Backups, storage and offline use](#backups-storage-and-offline-use)
- [Example company and sample files](#example-company-and-sample-files)
- [Server mode](#server-mode)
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
- **Optional server mode:** single sign-on, one plan shared by the organisation, roles, conflict detection when two
  people change the plan at the same time, cash figures, payments due and balance warnings for the Business
  Suite dashboard, Today feed and calendars, a notification to editors and administrators when the forecast cash runs
  short, the suite's bell and administrators' messages in the header, removable example data for trying the suite, and
  the suite's export and import for moving the plan to another installation.
- **Expected payments from other suite apps (server mode, optional):** sent and accepted quotations of Quotation
  Calculator and the recurring payments of Contract Reminder's contracts appear in the forecast as read-only lines,
  linked back to their records; leave a record out, or give a sent quotation a win probability to count that share of
  it. A sale that goes from a quotation to a contract and to invoices is counted once. See [Expected payments from other apps](#expected-payments-from-other-apps).
- **Payments recorded in Invoicing (server mode, optional):** they are offered as actual payments, each once. A person
  chooses whether a payment is new or the same money as an entry from the bank statement. See
  [Payments recorded in Invoicing](#payments-recorded-in-invoicing).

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
| ![Server mode](docs/screenshots/server-overview.png) | ![Server mode in the dark theme](docs/screenshots/server-overview-dark.png) |
| Server mode: the shared plan, the link back to the suite and the signed-in person | Server mode in the dark theme |
| ![A viewer in server mode, in Finnish](docs/screenshots/server-viewer-fi.png) | ![A viewer in server mode, in Finnish, dark](docs/screenshots/server-viewer-fi-dark.png) |
| A viewer sees the plan read-only | The same in the dark theme |
| ![Signed out](docs/screenshots/server-sign-in.png) | ![Signed out, dark](docs/screenshots/server-sign-in-dark.png) |
| After signing out: single sign-on only, no password | The same in the dark theme |
| ![Expected payments from other apps](docs/screenshots/server-linked.png) | ![Expected payments from other apps, dark](docs/screenshots/server-linked-dark.png) |
| Server mode: quotations and contracts from other suite apps, with a win probability for a sent quotation | The same in the dark theme |
| ![Payments recorded in Invoicing, each with a choice of what it is in the plan](docs/screenshots/received-payments.png) | |
| Server mode: payments recorded in Invoicing become actual payments when a person has chosen what each of them is | |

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
docker run -d -p 8080:8080 --read-only --tmpfs /tmp ghcr.io/jsp-it/cashflow-planner:0.8
```

Without any settings the container runs in local mode; for a shared plan with single sign-on see
[Server mode](#server-mode).

**From a release:** download `cashflow-planner-v0.8.1.zip` from the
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

## Operating Modes and Deployment Options

Cashflow Planner works alone: it needs no other JSP-IT application and no settings. The default is **local mode**,
where the plan stays in your own browser; the server that serves the page only gives out files.

| Mode | Support | In this app |
|---|---|---|
| Standalone | Supported | The default. Forecasts, scenarios, actual payments and the report work without the suite or any other application. |
| Server | Supported | Optional. `OIDC_ISSUER` turns it on: one shared plan on your server, with single sign-on and roles. See [Server mode](#server-mode). |
| Local | Supported | The default. The plan is in the browser of one device, and the page connects only to the address it came from. |
| Offline | Supported | In local mode after the first visit: the browser keeps a copy of the app, so it also opens without a network. Needs HTTPS or `localhost`. Server mode does not work offline. |
| Isolated | Partially supported **from version 0.6.0** | Local mode makes no outbound connections, and `ISOLATED_MODE=true` makes sure that a container stays that way. The shared server mode needs single sign-on, so it cannot be isolated. |
| Headless | Not supported | The plan is made on the screen, and the results already come out as CSV, JSON and a printed report, so a command-line tool would save no step. |
| Suite-integrated | Supported | Optional, in server mode as a part of [Business Suite](https://github.com/JSP-IT/jsp-business-suite). See [Integrations with other JSP-IT applications](#integrations-with-other-jsp-it-applications). |
| Several organizations | Supported | One server for organizations that do not share anything, each with its own address, database and sign-in. Off by default. See [Several organizations on one server](#several-organizations-on-one-server). |

| | Local mode | Server mode |
|---|---|---|
| Needs a server | Any static web server, or the container | The container and an OpenID Connect provider |
| Internet | Not needed | Not needed when the provider is in your own network |
| Local network | For the first visit and new versions | Yes, all the time |
| Sign-in | None | Single sign-on only |
| Where the data is | The browser's IndexedDB on this device | SQLite in the `/data` volume of your server |
| Data this app owns | Planned and actual payments, scenarios, categories, balances and plan settings | The same as one shared plan, and the choices made about other apps' payments |
| Synchronization | None: every browser has its own plan | None between devices or apps; everyone works on the same plan, and a change based on an old version is refused |
| Backup and restore | [A JSON file](#backups-storage-and-offline-use) that you save yourself | [The same file, or the database](#backups-and-import-in-server-mode) |

### Several organizations on one server

An accounting office or a group of companies can serve several organizations from one server process. They share the
program and the port, and nothing else: each has its own address, database, sign-in, settings and background
work. Without the setting `ORGANIZATIONS_PATH` nothing of this is in use, and an installation is for one organization as
always.

`ORGANIZATIONS_PATH` is a folder with a file for each organization. The name of the file, without `.json`, is the name of
the organization: letters `a`–`z`, numbers and hyphens. The file has the same settings as an installation for one
organization, for example `/organizations/acme.json`:

```json
{
  "PUBLIC_URL": "https://cashflow.acme.example",
  "OIDC_ISSUER": "https://auth.acme.example/realms/acme",
  "OIDC_CLIENT_SECRET_FILE": "/run/secrets/acme-oidc"
}
```

```bash
docker build -t cashflow-planner:local .
docker run -d --name cashflow-planner -p 127.0.0.1:8080:8080 -v cashflow-planner-data:/data -v ./organizations:/organizations:ro \
  -e ORGANIZATIONS_PATH=/organizations cashflow-planner:local
```

| Setting | Where | Meaning |
| --- | --- | --- |
| `ORGANIZATIONS_PATH` | Environment | The folder with the files. |
| `ORGANIZATIONS_DATA_PATH` | Environment | Where the data is, by default `/data`. Each organization has a folder there with its name, and its database `cashflow-planner.db` in it. `DATABASE_PATH` is not in use. |
| `PUBLIC_URL` | File, required | The address of the organization. Its host chooses the organization, so every organization needs a host of its own. |
| `HOSTS` | File | More hosts that lead to the organization, separated by commas, such as a name that other apps use inside the network. |
| The settings of single sign-on, the suite and the other apps | File only | The server does not start when one of them is in its environment, because it would concern everybody. |
| `COOKIE_SECURE`, `SESSION_IDLE_MINUTES`, `SESSION_MAX_HOURS` | Either | In the environment they concern every organization that does not have its own. |
| `ISOLATED_MODE` | Either | In the environment it concerns every organization, and then no file can have it. |

- The folder is read every five seconds. A new file starts an organization, a changed one starts it again, and a removed
  one stops it. The others go on. The data of a removed organization stays until you delete its folder.
- **The reverse proxy must pass on the host** that the person's browser asked for, and let in only the hosts that are in
  use. `X-Forwarded-Host` does not choose the organization.
- A file with an unknown setting, or with an address or a database that another organization already has, is not used: the
  log tells why, and the address answers 404. If such a mistake is made in the file of an organization that runs, it stops
  until the file is corrected.
- An organization that cannot start, for example because its database is away, answers 503 and is tried again every 30
  seconds.
- An organization that is being stopped or started again answers 503 too. When its file has been taken away, 404 tells
  that it has stopped and nothing uses its database any more.
- `/healthz` at any other address tells about the process, and at the organization's address about that organization.
- An organization without `OIDC_ISSUER` in its file is in local mode: its address only gives out the page, and everything stays in each browser.
- The organizations share the memory and the processor, are updated together, and all stop if the process stops. The time zone (`TZ`) is the same for everybody. The
  files can have secrets: let only the server read them. When an organization must not depend on the others in this way,
  give it an installation of its own.

### When something is not available

| Not available | What happens |
|---|---|
| Internet | Nothing changes, as long as your own web server and, in server mode, the sign-in provider can be reached. |
| The network or the web server, local mode | After the first visit everything works, also after closing and reopening the page. New versions come when the server can be reached again. |
| The app's server, server mode | A change that could not be saved stays in the open page and is sent again every few seconds. A page opened then says that the server cannot be reached; it never shows an empty local plan instead. |
| The sign-in provider, server mode | Nobody new can sign in. Those who are signed in go on until their session ends, but the other apps' payments are not refreshed when the access token has expired. |
| Quotation Calculator, Contract Reminder or Invoicing | The payments that it gave last, and what it told of invoiced money, stay in the forecast, marked as last known with their time. |
| The suite's dashboard | The notification bell and the administrators' messages are missing. Everything else works. |

### Examples

**One person, also on the train.** Start the container and open http://localhost:8080, or open the page once from your
company's HTTPS address. After that it opens without a network. No settings, no account:

```bash
docker run -d -p 127.0.0.1:8080:8080 --read-only --tmpfs /tmp ghcr.io/jsp-it/cashflow-planner:0.8
```

**A company that wants to be sure that the app connects nowhere** (from version 0.6.0). Everyone has a plan of their own
in their own browser, and the server refuses to start if somebody later adds single sign-on to it:

```bash
docker run -d -p 8080:8080 --read-only --tmpfs /tmp -e ISOLATED_MODE=true ghcr.io/jsp-it/cashflow-planner:0.6
```

**The owner and the accountant with one common plan,** which also shows the money expected from quotations and contracts.
Use the suite, which sets everything, or run the app with your own sign-in provider: see [Running it](#running-it).

**Limitations:** local mode does not move the plan between browsers or devices by itself; use a backup file. Server mode
has one plan per server, or per [organization](#several-organizations-on-one-server), and no passwords of its own. `ISOLATED_MODE=true` together with `OIDC_ISSUER` stops the start
with an explanation, because sign-in needs a connection to the provider. It limits only the app's own server: use the
firewall or an internal container network to limit everything else on the machine. How the modes work in the whole suite:
[Operating modes](https://github.com/JSP-IT/jsp-business-suite/blob/main/docs/operating-modes.md).

## Integrations with other JSP-IT applications

Every integration is optional. Files work in both modes; the direct connections need server mode.

| Application | Integration | Data exchanged | Requirements |
|---|---|---|---|
| [Quotation Calculator](https://github.com/JSP-IT/quotation-calculator) | [Expected income in the forecast](#expected-payments-from-other-apps) | **In:** the expected payments of sent and accepted quotations: title, status, dates, amounts and a link | Server mode, `SUITE_CASHFLOW_URLS`, and a role in Quotation Calculator |
| Quotation Calculator | [Export file](#quotation-calculator-and-expense-calculator) (JSON) | **In:** accepted and, if you want, sent quotations as expected income | None; works also in local mode |
| [Contract Reminder](https://github.com/JSP-IT/contract-reminder) | [Recurring payments in the forecast](#expected-payments-from-other-apps) | **In:** the payments of contracts, as income or costs, with a link | Server mode, `SUITE_CASHFLOW_URLS`, and a role in Contract Reminder |
| [Invoicing](https://github.com/JSP-IT/invoicing) | [Open invoices in the forecast](#expected-payments-from-other-apps) | **In:** the open amounts of issued invoices with a link, and which quotation or contract each invoice is about | Server mode, `SUITE_CASHFLOW_URLS`, and a role in Invoicing |
| Invoicing | [Recorded payments as actual payments](#payments-recorded-in-invoicing) | **In:** the payments recorded on invoices: day, amount, invoice, customer and a link. Nothing is added before a person chooses | Server mode, `SUITE_RECORDED_PAYMENTS_URL`, the `editor` role here and a role in Invoicing |
| [Expense Calculator](https://github.com/JSP-IT/expense-calculator) | [CSV file](#importing-from-expense-calculator) | **In:** fixed expenses as recurring payments. **Out:** recurring payments as fixed expenses | None; works also in local mode |
| [Business Calendar](https://github.com/JSP-IT/business-calendar), [Meeting Minutes](https://github.com/JSP-IT/meeting-minutes) | Payments and balance warnings by day | **Out:** payments due, expected income and warnings | Server mode; `SUITE_AGENDA_URLS` in those apps, nothing here |
| [Business Suite](https://github.com/JSP-IT/jsp-business-suite) dashboard | [Figures, the day's payments and warnings](#business-suite-dashboard) | **Out:** cash today, the lowest balance, the payments of the coming days, and a notification when cash runs short | Single sign-on of the suite |
| Business Suite dashboard | [Notification bell and administrators' messages](#notifications-and-messages-in-the-suite) | **In:** the person's number of unread notifications, the messages and the person's language. **Out:** that a message was dismissed, and the language the person chose here | `SUITE_URL` |
| Business Suite dashboard | [Example data](#example-data), and [moving to another installation](#moving-to-another-suite-installation) | **Out:** the whole plan, when an administrator exports it. **In:** the same plan, or the example data | The `admin` role |

- **Quotation Calculator:** a renovation company has sent a quotation of €18,000. It appears in the forecast; when the
  owner gives it a win probability of 60 %, the forecast counts €10,800. When the customer accepts, the whole sum is
  counted without typing anything.
- **Contract Reminder:** the office lease and the monthly fee of a maintenance contract come to the forecast from the
  contracts, so they are not entered twice.
- **Invoicing:** a customer pays an invoice and the payment is recorded in Invoicing. The invoice is no longer expected,
  and the payment is offered on the Actuals page. When the bank statement already brought the same money, the two are
  joined, so it is counted once.
- **Expense Calculator:** work out the fixed costs there, export them as CSV, and import the file under **Plan → From
  Expense Calculator**. When the rent rises, a new file updates the same payment.
- **Business Calendar:** the tax payment of the 12th is on the same calendar as the other deadlines.

**Configuration.** The suite sets everything. Outside it, set `OIDC_ISSUER`, `PUBLIC_URL` and the client secret, and
then only the addresses you want to use: see [Settings](#settings).

**Sign-in and roles.** The planner's server asks the other apps with the signed-in person's own access token, so everyone
sees only what they may see there, and needs a role in both apps. There are no shared passwords or service accounts
between the apps. Editors and administrators choose which of the other apps' payments count; the roles are in
[Signing in and roles](#signing-in-and-roles). Files need no sign-in to the other app.

**Who owns the data.** Cashflow Planner owns the plan. Quotations belong to Quotation Calculator and contracts to Contract
Reminder: their payments are shown as read-only lines and changed in their own app. What you import from a file becomes a
payment of the plan, and nothing is sent back.

**When the other side is away.** The payments known last stay in the forecast; see
[When something is not available](#when-something-is-not-available). With `ISOLATED_MODE=true` the app runs in local mode,
so there are no direct connections, but the files work.

**Limitations:** the same money can be counted twice if you both import a quotation from a file and show it directly:
use one way, or leave one out. Between the other apps' payments this is avoided when the apps tell what a contract or an
invoice was made from. The other apps' payments are asked for at most 731 days. There is no connection to banks;
a bank statement is imported as a CSV file. The file formats are in [docs/integrations.md](docs/integrations.md), and how
the suite's apps are connected in
[App connections](https://github.com/JSP-IT/jsp-business-suite/blob/main/docs/app-connections.md).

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

Cashflow Planner reads and writes the files of two other JSP-IT applications; the contracts are in
[docs/integrations.md](docs/integrations.md).

- **From [Quotation Calculator](https://github.com/JSP-IT/quotation-calculator):** its export document (JSON). Accepted
  quotations become expected income on the day of acceptance plus the payment term; sent quotations can be included
  on the last day of validity plus the payment term, for example in a scenario of their own.
- **From [Expense Calculator](https://github.com/JSP-IT/expense-calculator):** its expense CSV. Fixed expenses become
  monthly, quarterly or yearly payments on the day you choose, with VAT added so that the plan shows what is paid.
  Importing a newer file updates them; see [Importing from Expense Calculator](#importing-from-expense-calculator).
- **To Expense Calculator:** the recurring payments as the same CSV, as fixed expenses.

There is no network connection between the applications: you move the files. In server mode within Business
Suite, the forecast can instead show the quotations of Quotation Calculator and the contracts of Contract Reminder
directly, kept up to date by the apps themselves; see
[Expected payments from other apps](#expected-payments-from-other-apps). Use one way or the other for the same
quotations, not both.

### Importing from Expense Calculator

Expense Calculator is where you work out your running costs (rent, leasing, salaries, subscriptions); Cashflow
Planner needs the same costs as planned payments. Instead of typing them again:

1. In Expense Calculator, export the expenses of a scenario as CSV (Finnish or English, as it writes them).
2. In Cashflow Planner, **Plan → From Expense Calculator**, choose the file, the day of the month for new payments
   and whether VAT is added to amounts entered without VAT (by default it is: the plan shows what leaves the bank).
3. The preview recognises the file by its columns and shows, for every expense, the amount paid, how often it repeats
   (monthly, quarterly or yearly), the first payment, the category and how its VAT was handled, and whether it
   becomes a **new** payment, **updates** one imported earlier (and what changes) or is **unchanged**. Variable and
   excluded expenses are listed with the reason, and rows with problems with their line numbers.
4. **Import and update** saves it all in one change.

**Importing again** after your costs change updates the payments that earlier imports created, matched by the
expense's name, instead of adding them twice. The file decides the name, amount, schedule, category and notes (an
empty category or notes keeps the payment's own); what you set in the plan stays: the day of the month, the weekend
rule, the end, the scenario and the scenarios that leave the payment out. **Payments you added yourself are never
changed**, even when they have the same name.

**Expenses no longer in the file** (deleted, renamed, now variable or excluded in Expense Calculator) are listed in
the preview. They stay in the plan unless you tick **Remove these payments from the plan**: an expense that is only
missing from one scenario's export should not silently disappear from your cash flow.

It works the same in the browser and in server mode (editors and administrators), without a network connection or
signing in to Expense Calculator, and both applications keep working on their own. The file may be at most 2 MB and
5,000 rows. The full rules are in [docs/integrations.md](docs/integrations.md#expense-calculator--recurring-payments);
[samples/expense-calculator-en.csv](samples/expense-calculator-en.csv) and
[samples/expense-calculator-updated-en.csv](samples/expense-calculator-updated-en.csv) show a first file and an
updated one.

## Backups, storage and offline use

**In local mode** all data is stored in **IndexedDB in your browser, on this device only**. Nothing is sent anywhere.
Clearing the browser's site data for the page deletes it, and another browser or device does not see it.

- **Settings → Export backup (JSON)** saves the whole plan in one file. Export one regularly and keep it somewhere
  safe. The format is documented in [docs/backup-format.md](docs/backup-format.md).
- **Settings → Restore from backup** replaces all data in this browser with a backup. The file is validated
  completely first (types, ranges, dates, references); a damaged file is refused and nothing changes.
- A backup is also the way to move a plan to another browser or computer, or into server mode.
- **Offline:** after the first visit, a service worker keeps a copy of the application in the browser, so it opens
  and works without a network connection. A new version is loaded the next time the page is opened online.

**In server mode** the plan is stored on the server and shared by the organisation (see [Server mode](#server-mode)).
Everyone who may sign in can export the same JSON backup of the shared plan; administrators can restore one, which
replaces the shared plan for everyone. Server mode needs the server, so it does not work offline.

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
  [quotation-calculator-export-fi.json](samples/quotation-calculator-export-fi.json) (the same quotations in Finnish),
  [expense-calculator-en.csv](samples/expense-calculator-en.csv), [expense-calculator-fi.csv](samples/expense-calculator-fi.csv),
  [expense-calculator-updated-en.csv](samples/expense-calculator-updated-en.csv) (the same costs a few months later)
  and [to-expense-calculator-en.csv](samples/to-expense-calculator-en.csv): files for and from the other applications.

The company, people, customers and figures are invented.

## Server mode

In server mode the application works like the other server apps of
[Business Suite](https://github.com/JSP-IT/jsp-business-suite): people sign in with the organisation's single
sign-on, and the plan (the plan settings, categories, scenarios, planned and actual payments) is stored on the server
in SQLite and shared by everyone who may use the app. There is one plan per installation; scenarios are the way to
keep alternatives side by side. The container image does both: without `OIDC_ISSUER` it runs in local mode,
with `OIDC_ISSUER` it runs in server mode.

The web page asks the server `GET /api/config` when it starts (relative to the page). A server in server mode answers
`{"mode":"server"}`; anything else means local mode. The build has a file `api/config` of its own that says
`{"mode":"local"}`, so a static web host answers it too, also from a sub-folder, and the release archives keep
working on any static host without a failed request in the browser's console. A 404, a network error or a page that
is not JSON also means local mode. Once a browser has used the app in server
mode, it shows "The server cannot be reached" with a **Try again** button when the server is down, instead of
falling back to an empty local plan.

### Running it

In Business Suite this is set up for you: the suite registers the app at its Keycloak and passes the settings.
To run it yourself, register the app at your OpenID Connect provider (Keycloak, Microsoft Entra ID or any standard
provider) as a confidential client with:

- redirect URI `PUBLIC_URL/auth/oidc/callback` and post-logout redirect URI `PUBLIC_URL/`;
- PKCE (`S256`) and the scopes `openid profile email`;
- the person's roles for the client in the claim `resource_access.<client id>.roles` (Keycloak's client roles):
  `viewer`, `editor` or `admin`;
- for signing out everywhere at once, the back-channel logout URL `<address>/auth/oidc/backchannel-logout` with the
  session id included (in Keycloak, **Backchannel logout session required**), where `<address>` is one at which the
  provider reaches this app: `PUBLIC_URL`, or an internal address such as `http://cashflow:8080`.

Then run the image with the settings and a volume for the database, behind a reverse proxy that serves HTTPS:

```yaml
services:
  cashflow-planner:
    image: ghcr.io/jsp-it/cashflow-planner:0.8
    restart: unless-stopped
    ports:
      - "127.0.0.1:8080:8080"
    read_only: true
    tmpfs:
      - /tmp
    security_opt:
      - no-new-privileges:true
    cap_drop:
      - ALL
    environment:
      PUBLIC_URL: https://cashflow.example.com
      OIDC_ISSUER: https://auth.example.com/realms/example
      OIDC_CLIENT_ID: cashflow-planner
      OIDC_CLIENT_SECRET_FILE: /run/secrets/oidc_client_secret
      OIDC_PROVIDER_NAME: Example SSO
      SUITE_URL: https://suite.example.com
      TZ: Europe/Helsinki
    secrets:
      - oidc_client_secret
    volumes:
      - cashflow-planner-data:/data

secrets:
  oidc_client_secret:
    file: ./oidc_client_secret.txt

volumes:
  cashflow-planner-data:
```

Without a container: build with `npm ci && npm run build`, then run `npm start` (Node.js 24 or later) with the same
environment variables; the server serves `dist/` and the API on one port.

The server refuses to start, with a message that names every problem, when server mode is switched on without a
working configuration (for example without `PUBLIC_URL` or the client secret).

### Settings

All settings are environment variables. None is needed in local mode.

| Variable | Default | Description |
|---|---|---|
| `OIDC_ISSUER` | – | The single sign-on provider, for example `https://auth.example.com/realms/example`. Switches server mode on. |
| `ISOLATED_MODE` | `false` | **From version 0.6.0.** `true` makes sure that the server makes no outbound connections: it serves local mode, and with `OIDC_ISSUER` it refuses to start and tells why. Any other value than `true` or `false` stops the start too. |
| `PUBLIC_URL` | – | The app's public address, for example `https://cashflow.example.com`. Required in server mode: the sign-in redirect addresses and the links of the suite summary, feed and agenda are built from it. |
| `OIDC_CLIENT_ID` | `cashflow-planner` | The app's client id at the provider. |
| `OIDC_CLIENT_SECRET` | – | The client secret. Required in server mode, or `OIDC_CLIENT_SECRET_FILE`, a file that holds it. |
| `OIDC_PROVIDER_NAME` | – | Name on the sign-in button, for example `Business Suite`. |
| `SUITE_URL` | – | Address of the Business Suite dashboard, linked from the app's header. In server mode it also turns on the suite's bell and messages in the header (see [Notifications and messages in the suite](#notifications-and-messages-in-the-suite)). |
| `SUITE_INTERNAL_URL` | `SUITE_URL` | Address at which the server itself reaches the dashboard, for example `http://portal:8080` inside the suite's network. `http` or `https`. Used only with `SUITE_URL` in server mode. |
| `SUITE_CASHFLOW_URLS` | – | Comma-separated base addresses of the other suite apps whose expected payments the forecast shows, as the server reaches them, for example `http://quotes:8080,http://contracts:8080`. `http` or `https`, at most 20. Used only in server mode. See [Expected payments from other apps](#expected-payments-from-other-apps). |
| `SUITE_RECORDED_PAYMENTS_URL` | – | Base address of Invoicing as the server reaches it, for example `http://invoices:8080`: the payments recorded there are offered as actual payments. `http` or `https`. Used only in server mode. See [Payments recorded in Invoicing](#payments-recorded-in-invoicing). |
| `DATABASE_PATH` | `/data/cashflow-planner.db` | The SQLite database, created on first start. Not used in local mode. |
| `COOKIE_SECURE` | `true` in the image | Mark the session cookie `Secure`. Set to `false` only when people use the app over plain HTTP on another address than `localhost`. |
| `SESSION_IDLE_MINUTES` | `480` | Sign out after this much inactivity. |
| `SESSION_MAX_HOURS` | `168` | Maximum session length. |
| `TZ` | `UTC` in the image | Time zone of the server; decides what "today" is for the suite summary, and for the feed, agenda and example data when the suite does not say. |
| `HOST` | `0.0.0.0` in the image | Address to listen on. |
| `PORT` | `8080` | Port. |
| `LOG_LEVEL` | `info` in the image | `fatal`, `error`, `warn`, `info`, `debug`. |

### Signing in and roles

There is no sign-in form and no password: in server mode people come only through single sign-on. The app goes
straight to the provider and back to the page the person wanted, so a person already signed in there gets in
without a click. After signing out (which also ends the session at the provider) the app shows "You have signed
out." with a sign-in button instead, and so it does for a minute after it last went to the provider, so that a
browser that does not keep the app's cookies cannot loop.

Signing out of the suite, or of another app of it, ends this app's session too, when the provider is set up to tell
the app (see the client settings above); an open page then asks to sign in again at its next request. Only the browser
that signed out is signed out, unless an administrator ends all of the person's sessions at the provider.

At each sign-in the app finds the person by the provider's subject, or links the person with the same email address
if the provider has verified it, or adds the person. The name, email address and role come from the provider at
every sign-in. With several roles the most privileged one counts.

| Role | May |
|---|---|
| `viewer` | See the whole plan, the forecasts, scenarios, actuals and the report, export CSV files and a backup, and choose their own language, scenario and periods. The app is read only, with the note "You can view the plan but not change it." |
| `editor` | Also add, change and delete planned and actual payments, scenarios and categories, import CSV files and the files of Quotation Calculator and Expense Calculator, and change the plan settings. |
| `admin` | Also restore a backup that replaces the shared plan, load the example company and delete all data. |

A person without any of the three roles gets a "no access" page. The server checks the role on every request; the
web page only hides or disables what the role may not do. **Personal settings stay in each browser:** the interface
language, the scenario in use on the pages and the weekly or monthly periods of the forecast. Everything else is
shared. With `SUITE_URL`, the language is the one the person has chosen in Business Suite, and choosing another
in the app changes it in the whole suite.

Every record has a version, and every change sends the versions it was based on. When someone else has changed the
plan in between (or deleted a category or scenario the change uses), the whole change is refused, and the page loads
the latest plan with the note "Someone else changed the plan; showing the latest version." The page also loads
other people's changes when it becomes visible again. When saving fails because the server cannot be reached, the
change stays visible and is sent again, in order, every few seconds; when the session has ended, the app offers to
sign in again.

### Backups and import in server mode

- **Settings → Export backup (JSON)**, for everyone, downloads the shared plan in the same format as a local-mode
  backup (`GET /api/backup`).
- **Settings → Restore from backup**, for administrators, validates the file completely and then replaces the
  shared plan in one transaction (`POST /api/backup`). **A backup exported in local mode moves your plan to the
  server this way:** export it in the browser you used, open the app in server mode as an administrator and restore
  it. The scenario in use and the periods in the file become that administrator's own; the language does not change.
- The whole state is the SQLite database in the `/data` volume. For a copy of the file while the app runs, use
  SQLite's online backup, for example
  `docker compose exec cashflow-planner node -e "new (require('node:sqlite').DatabaseSync)('/data/cashflow-planner.db').exec(\"VACUUM INTO '/data/backup.db'\")"`.
  To restore, stop the app and replace the database file (remove the `-wal` and `-shm` files next to it).

With [several organizations](#several-organizations-on-one-server), the folder `/data/<name>` has the database of one
organization. To restore only one, take its file out of the folder of the organizations, wait until its address answers 404,
copy its data back and return the file. The folder of the files needs a backup too.

### Business Suite dashboard

All of these use the **base plan** (the plan without a scenario), in the plan's currency, so they are the same for
everyone.

- `GET /api/suite/summary` gives the dashboard four numbers in whole currency units: the balance today (with the
  actual payments, as on the overview), the lowest balance ahead and its date (a warning below the minimum balance,
  danger below zero), and the payments and income due in the next 7 days. Each links to the page in the app.
- `GET /api/suite/feed?date=YYYY-MM-DD&tz=<IANA zone>` gives the dashboard's "Today" feed the payments due and income
  expected on the day, the actual payments recorded for the day, a warning when the forecast balance falls below the
  minimum or below zero that day, and the changes made to the plan during the day (up to now), grouped by kind and
  person ("Planned payments changed: Rent, Salaries and 3 more", "By Maija Virtanen"). Without `date` and `tz` the
  day is today in the server's time zone. `mine` is `true` for the changes the person made themselves, which the
  dashboard's **Only my tasks** shows; payments and balances belong to the shared plan and are nobody's own.
- `GET /api/suite/agenda?from=YYYY-MM-DD&to=YYYY-MM-DD&tz=<IANA zone>` gives the suite's calendars the planned
  payments and income of up to 92 days as all-day items ("Payment due: Rent", with the amount and category), the
  actual payments recorded, and the days the forecast balance falls below the minimum or below zero. `from` and `to`
  are required; a missing or invalid value, `to` before `from` or more than 92 days answers 400.
  - **Nothing is called late.** A planned payment whose day has passed counts as paid in the forecast until actual payments
    replace it, so the dashboard's Today does not list it as overdue.
  - **A shortage of cash** stays under "Overdue or waiting" in Today while it goes on, and leaves when the balance is back
    above the minimum. With `scope=all`, which Today uses, the agenda has the shortage that goes on or else the next one
    ahead, as in the bell; without it, the first one of the forecast.
- `GET /api/suite/notifications?since=<RFC 3339 time>` gives the dashboard's bell the person's notifications (see
  below). Without `since` it looks 30 days back; an invalid value answers 400.
- `GET`, `POST` and `DELETE /api/suite/demo` show, add and remove the suite's example data. `GET` needs a role in the
  app, `POST` and `DELETE` the `admin` role. All three answer
  `{"contract": 1, "app": "cashflow-planner", "demo": {"present": true, "items": 54}}` with the number of demo records
  stored.
- `GET /api/suite/export`, `GET /api/suite/import` and `POST /api/suite/import` move the plan to another suite
  installation; administrators only. See [Moving to another suite installation](#moving-to-another-suite-installation).

All of them accept only the provider's signed access tokens whose audience includes the app's client, and need a
role in the app; the person is linked like at sign-in. Cashflow Planner calls the dashboard for the suite bar, and
with `SUITE_CASHFLOW_URLS` the other apps' cashflow endpoints and with `SUITE_RECORDED_PAYMENTS_URL` the payments recorded
in Invoicing, all with the person's own token (see below). See the
suite's
[integration contract](https://github.com/JSP-IT/jsp-business-suite/blob/main/docs/integration.md).

#### Notifications and messages in the suite

**Notifications.** The dashboard's bell asks `GET /api/suite/notifications` with the person's token. The plan has no
assignees or due dates of its own, so the app sends one kind, `balance_below_minimum`, to editors and administrators
(viewers cannot change the plan and get no kinds): the base plan's forecast falls below the minimum balance, or below
zero without one, from today on. One notification per stretch of days below it, with the id
`balance_below_minimum:<first day>`; a warning, or danger when the balance turns negative in that stretch ("Cash runs
out: the balance is negative from 15 Jan 2027"), with the lowest balance as the detail and a link to the forecast. Its
time is the plan's last change that the forecast depends on (the plan settings, the base plan's planned payments and
the actual payments), so it stays the same while the plan does, and comes back as unread after someone changes the
plan and the cash is still short. The person who made that change is not told: they have just seen the forecast. A
deletion leaves no time behind in the database, so a shortage that only a deletion causes keeps the time of the
change before it.

**The suite bar.** With `SUITE_URL` in server mode, the header starts with a link back to the dashboard and shows
a bell with the person's number of unread notifications from the whole suite, and the suite administrators' messages appear
as notices under the header, with "Read more" when they have a link and "Dismiss". The page asks its own server
(`GET /api/suite-bar`, the session cookie), and the server asks the dashboard's `GET /api/suite-bar` with the person's
own access token, at `SUITE_INTERNAL_URL` (or `SUITE_URL`), waiting at most 3 seconds and keeping the answer for a
minute per person. "Dismiss" posts `POST /api/suite-bar/messages/<id>/dismiss` (with the `X-Requested-With` header),
which the server forwards to the dashboard, so the message is gone in every app. The page asks again every five
minutes while it is visible.

The suite has one **language** for a person. The dashboard's links to `/auth/oidc/login` have `lang=fi` or `lang=en` beside
`next`: the app sends it to the sign-in service as `ui_locales`, and the first page is already in it. The bar's answer
has the language too, and an open page changes to it in place. When the person changes the language in the app,
`PUT /api/suite-bar/language` tells it to the dashboard with the person's own token; if that fails, the app still
changes. The language is only ever saved in the person's own browser, never in the shared plan.

- For this the server keeps the person's access and refresh tokens from the sign-in with their session, encrypted
  with a key derived from the session cookie (which is not stored), never in the browser or the logs, refreshes the
  access token when it expires within 30 seconds (one refresh per session at a time) and deletes them at sign-out.
  Without `SUITE_URL` no tokens are kept.
- Without `SUITE_URL`, in local mode, for a session from before version 0.3.0, when the refresh fails or when the
  dashboard is down, slow or answers something unexpected, there is no bell and no message; only the link back to the
  dashboard is shown, and the app works as before. The dashboard's texts are shown as plain text, and the bell leads
  only to an address under `SUITE_URL`.

#### Expected payments from other apps

With `SUITE_CASHFLOW_URLS` in server mode, the forecast also shows the money that other suite apps expect: the sent
and accepted quotations of Quotation Calculator as income, and the recurring payments of Contract Reminder's
contracts as income or costs (suite issues #36 and #37). Any app that offers the suite's cashflow endpoint
(`GET /api/suite/cashflow?from=&to=`) can be listed; there is nothing specific to the two apps. Invoicing's open invoices
come the same way: add its address. In Business
Suite's compose file:

```yaml
  cashflow:
    environment:
      SUITE_CASHFLOW_URLS: http://quotes:8080,http://contracts:8080
```

- **On the Plan page,** the section *From other apps* lists each app's records (a quotation, a contract) with their
  status, due dates and amounts, linked to the record in its app, and *Refresh* asks the apps at once.
- **In the forecast,** every expected payment is a one-off line of its own, "From Contract Reminder: Office lease",
  linked back to the record, next to the plan's own items. The lines are read-only: change the record in its app. The
  scenarios change them like any other income or payment (a percentage, a delay). The overview's next 30 days, the
  forecast, the scenarios and the report include them; the actual payments and their comparison with the plan, the
  suite's summary, feed, agenda and notifications use the plan's own items only, so the dashboard does not show the
  other apps' payments twice.
- **Choices per record:** untick *Include* to leave a record out of the forecast. A sent quotation for which the app
  gives no probability is **not counted until someone sets its win probability** (a whole percentage, 0–100); the
  forecast then counts that share of each payment, rounded half up to whole cents. A probability given by the app (100
  for an accepted quotation) is used as it is. The choices belong to the shared plan (editors and administrators
  make them, viewers see them), are kept per app and record, so they stay when the apps answer again, and go with
  backups and the suite's export and import. The payments themselves are never stored in the plan: a payment the app
  no longer gives disappears from the forecast.
- **One sale is counted once.** An invoice comes before a contract, and a contract before a quotation, when the apps
  tell by id what was made from what. The invoiced part is taken off the quotation or contract, and the rest is still
  expected; part payments and credit notes are taken into account. The section tells what was left out and which invoice or
  contract has it, and **Count in full** brings it back. The rules, with an example, are in
  [docs/calculations.md](docs/calculations.md#one-sale-once).
- **What you still have to look at:** a quotation imported earlier from a Quotation Calculator file or a payment entered
  by hand is never matched with the other apps' payments. Leave out one of the two. The same holds for a contract that an
  older version of Contract Reminder gives without telling which quotation it was made from.
- **The days asked** are from the plan's opening date, or the day after the actual payments recorded, to the end of
  the forecast, at most 731 days (the contract's limit): with a forecast of 36 months the last months get no payments
  from the other apps. When actual payments cover the whole forecast, nothing is asked. An invoice that is still open
  does not vanish when the actual payments are recorded over its day: it is expected on the first day after them.
- **How it is asked:** the page asks its own server (`GET /api/linked-payments`), and the server asks every app in
  parallel with the signed-in person's own access token (the same tokens as the suite bar, kept only with
  `SUITE_URL`, `SUITE_CASHFLOW_URLS` or `SUITE_RECORDED_PAYMENTS_URL`), so each person sees only the records they may see in that app. It waits at
  most 5 seconds per app and asks an app again for a person after 5 minutes, or when the person refreshes (at most
  every 10 seconds). The page asks when the app is opened or shown again and when the plan's dates change.
- **When an app is down or slow,** the other apps' payments still show. The payments the app gave the person last
  time stay in the forecast, marked *last known*, with a note and their time. When the person must sign in again
  (401), has no role in the app (403) or the app's version has no cashflow endpoint (404, 405), the section says so;
  for 403, 404 and 405 nothing of that app is shown. An app whose currency is not the plan's is not counted. The
  server keeps the last answer of each app per person in its database, and deletes it when the app is taken out of
  `SUITE_CASHFLOW_URLS`, the person is removed or the database is reset.
- **Answers are untrusted:** the server checks every field (ids, dates in the range, amounts as decimal strings with
  two decimals, lengths), drops what does not fit and keeps a link only when it points to the app's own address (the
  internal one, or for a JSP-IT app its host name next to this app's public address: `contracts.example.com` next to
  `cashflow.example.com`, or `acme-contracts.example.com` next to `acme-cashflow.example.com`). Texts are shown as plain
  text.
- Without `SUITE_CASHFLOW_URLS`, in local mode or without single sign-on, there is no section and no line from other
  apps, and nothing is asked.

#### Payments recorded in Invoicing

With `SUITE_RECORDED_PAYMENTS_URL` in server mode, the Actuals page shows the payments that have been recorded on invoices
in Invoicing since the plan's opening date. A paid invoice is no longer expected money, so its payment is needed in the
plan: otherwise the forecast is too low by that amount. The overview and the forecast tell when payments wait.

- **A person chooses,** because the same money may already be there from a bank statement or entered by hand. For each
  payment: *Add as an actual payment*, *Same as* an entry of the plan, *Do not add* or *Decide later*. Nothing changes before
  *Save choices*, and a payment left for later keeps waiting.
- **The same money:** an entry with the same amount and direction at most seven days from the payment is offered, and the
  nearest one is chosen in advance. The entry stays as it is and remembers the payment. An entry can be joined to one
  payment only.
- **Each payment once.** When two people save the same payment at the same time, the later one is refused and sees
  the plan as it is now. A payment that was not added is under *Not added*, where it can be chosen again.
- **When a payment is removed in Invoicing,** the page tells which entry was of it: delete the entry, or keep it as your
  own. A corrected payment is a removed one and a new one.
- **In the forecast,** an entry that is a payment of an invoice counts on its day also when the actual payments have been recorded only
  through an earlier day. When the invoice has been left out of the forecast on the Plan page, its payments are left out too.
- **Who sees it:** editors and administrators, each with their own rights in Invoicing. Viewers see the entries in the plan.
- **When Invoicing does not answer,** the page says so, nothing is offered or told to be removed, and actual payments can
  be added as before. At most 2,000 payments of the last 731 days are asked; with more, removed ones cannot be told.

The server asks `GET /api/suite/recorded-payments?from=&to=` of Invoicing with the person's own token, waits at most 5
seconds, and keeps the answer in memory for 5 minutes (*Refresh* asks again, at most every 10 seconds).

#### Example data

`POST /api/suite/demo?tz=<IANA zone>` (the time zone is optional, the server's own by default) fills the app with the
plan of the suite's example company, Example Ltd (Esimerkki Oy), in the language of `Accept-Language` (Finnish or
English): the same plan as the web page's **Load the example company** under the company, people and customers that the
suite's other apps have, with its planned payments, three scenarios and two months of actual payments, made and changed
by three example people (Maija Virtanen, Juha Nieminen and Anna Mäkinen) and by the administrator who adds it, some of it earlier today so that the dashboard's
feed has something to show. The plan settings (company name, opening balance and date, minimum balance, actuals
recorded through) are filled in only while they are still those of a new plan. Adding it again replaces the earlier
example data.

- Every record the demo adds is **marked as demo data in the database** (a `demo` column); nothing is guessed from
  the content, and the organisation's own payments, scenarios, categories and settings are never changed by adding
  it. The default categories and the base plan are shared with the organisation's own plan and are not added twice.
- The example people have email addresses under the reserved `.invalid` domain, no single sign-on subject and are
  deactivated: nobody can sign in as them, and single sign-on never links a person to them.
- `DELETE /api/suite/demo` removes the demo payments, scenarios and people and nothing else. A demo category or
  scenario that the organisation's own payments use is kept as the organisation's own. Plan settings that the demo
  filled in get their earlier state back, unless someone has changed them since; then they are kept.
- A demo payment that someone has edited is still demo data and is removed with the rest.

#### Moving to another suite installation

Business Suite moves all its apps' data from one installation to another with one export and one import, which
the suite's dashboard runs for every app; see the [suite's README](https://github.com/JSP-IT/jsp-business-suite#readme).
In local mode there is nothing on the server to move: use a backup file instead.

- `GET /api/suite/export` (admin) gives the export document: the shared plan without demo data and without anything
  about sign-in (no subjects, roles or sessions). Plan settings that the demo filled in are exported as they were
  before it.
- `GET /api/suite/import` (admin) tells whether the app can take an import: `empty` is true when it has no planned or
  actual payments and no scenarios besides the base plan (the settings, categories, users and demo data do not
  count), `blocking` counts what it has, `demo` tells whether demo data is there and `importedFrom` is the id of the
  export imported last.
- `POST /api/suite/import` (admin) with `{"contract": 1, "exportId": "<uuid>", "document": {...}, "urlRewrites": [...]}`
  (up to 64 MB) imports a document into an empty app in one transaction: it refuses an app that is not empty (409
  `not_empty` with the counts), an unknown format or a newer version (400 `unsupported_format`) and any invalid
  value or broken reference (400 `invalid_document` with the place in `detail`) before anything is written. It
  removes the demo data as `DELETE /api/suite/demo` does, replaces the plan, and stores every record with its own id,
  version and times, so the links to it keep working. The app stores no addresses of other apps, so `urlRewrites`
  changes nothing here. It sends nothing to anyone.
- **People** are matched by email address, without regard to case: the administrator who runs the import, and
  anyone who has already signed in, keep their user. Everyone else gets a user with that email address and name,
  deactivated if they were, with the lowest role (viewer) and no sign-in: single sign-on links them at their first
  sign-in, by their verified email address, and gives them their role.

The export document's `data` is the [backup format](docs/backup-format.md) without the personal settings, and every
record also names the users who created and last changed it:

```json
{
  "contract": 1,
  "app": "cashflow-planner",
  "format": "cashflow-planner-suite-export",
  "formatVersion": 1,
  "appVersion": "0.2.0",
  "exportedAt": "2026-12-12T10:15:00.000Z",
  "users": [{ "ref": "u1", "email": "maija@example.com", "name": "Maija Virtanen", "active": true, "prefs": {} }],
  "data": {
    "format": "cashflow-planner-backup",
    "formatVersion": 1,
    "settings": { "version": 3, "currency": "EUR", "companyName": "Esimerkki Oy", "...": "...", "createdBy": null, "updatedBy": "u1" },
    "categories": [{ "id": "sales", "name": "Sales", "...": "...", "createdBy": null, "updatedBy": null }],
    "scenarios": [{ "id": "base", "name": "Base plan", "...": "...", "createdBy": null, "updatedBy": null }],
    "items": [{ "id": "3f0c2a9e-...", "name": "Rent", "...": "as in a backup", "createdBy": "u1", "updatedBy": "u1" }],
    "actuals": [],
    "links": [{ "id": "8d1e4b7a-...", "app": "quotation-calculator", "source": "quote:41", "excluded": false, "probability": 40, "...": "...", "createdBy": "u1", "updatedBy": "u1" }]
  },
  "counts": { "categories": 1, "scenarios": 1, "items": 1, "actuals": 0, "links": 1 }
}
```

- `users`: every user of the app except the demo's example people, with a `ref` (`u` and the local id) that
  `createdBy` and `updatedBy` use, the email address in lower case, the name and whether the user is active.
  `prefs` is always empty: the personal settings stay in each browser. `createdBy` and `updatedBy` are `null` when
  nobody is known (the defaults are created by the app itself).
- The records are in the order the app shows them in; the same plan always gives the same document apart from
  `exportedAt`. Imported records keep their versions and their own creation and change times, which the dashboard's
  feed uses.
- The import validates `data` with the same code as a backup restore, so anything a backup may not hold is refused.

### API

The web page uses a small JSON API; every request needs the session cookie, and every change also the header
`X-Requested-With: cashflow-planner`.

| Request | Role | Purpose |
|---|---|---|
| `GET /api/config` | – | `{"mode":"local"}` or `{"mode":"server", ...}` |
| `GET /api/auth/status` | – | The signed-in person and their role, or `null` |
| `POST /api/auth/logout` | – | Ends the session; answers the provider's sign-out address |
| `POST /auth/oidc/backchannel-logout` with `logout_token` | the provider's signed logout token | Ends the sessions of that sign-in (OpenID Connect Back-Channel Logout) |
| `GET /api/data` | viewer | The shared plan and the version of each record |
| `POST /api/changes` | editor | One change in one transaction: `{"put": {...}, "remove": {...}, "settings": {...}, "base": {"items:<id>": 3, "settings:default": 5}}` with the versions the change is based on. A stale version, or a change that would break the plan (a payment in a deleted category), answers 409 `conflict`; nothing is stored. Answers the new versions. |
| `GET /api/backup` | viewer | The shared plan as a backup file |
| `POST /api/backup` | admin | Replaces the shared plan with a backup |
| `GET /api/suite-bar` | viewer | The suite bar from the dashboard (`unread`, `unreadText`, `panelUrl`, `messages`), or 204 when there is none |
| `POST /api/suite-bar/messages/<id>/dismiss` | viewer | Dismisses a suite message at the dashboard; always 204 |
| `PUT /api/suite-bar/language` with `{language}` | viewer | Tells the suite the language (`fi` or `en`) the person chose in the app |
| `GET /api/linked-payments` | viewer | The other apps' expected payments for the plan's days (`range`, `signIn`, and per app `app`, `name`, `state`, `currency`, `fetchedAt`, `stale`, `items` in cents, and `covers` when the app gives them); `?refresh=1` asks the apps now. 404 without `SUITE_CASHFLOW_URLS`. |
| `GET /api/received-payments` | editor | The payments recorded in Invoicing from the plan's opening date to today (`state`, `app`, `name`, `currency`, `range`, `partial`, `payments` in cents); `?refresh=1` asks it now. 404 without `SUITE_RECORDED_PAYMENTS_URL`. |
| `GET /healthz` | – | Health check |

Every record is validated with the same code as backups and CSV imports in the web page. The suite endpoints
(`/api/suite/...`, see above) are separate: they take the provider's bearer access token instead of the session
cookie and need no `X-Requested-With` header. They allow 600 requests a minute per client address and endpoint, as
do the suite bar routes, `GET /api/linked-payments` 300, and starting single sign-on and its callback 120 each;
beyond that the server answers
429 with `Retry-After`. Behind a
reverse proxy everyone shares the proxy's address, so these limits are for the whole organisation.

## Deployment

In local mode the application is a static site: `npm run build` (or a release archive) produces `index.html`, an `assets` folder,
`sw.js`, `manifest.webmanifest`, `manifest.fi.webmanifest` and `favicon.svg`. It uses relative paths and hash-based addresses (`#/forecast`),
so it works from any folder or subpath and needs no rewrite rules. Serve it over **HTTPS**: browsers keep IndexedDB
data per origin (scheme, host and port), so keep the same address once people use it, and service workers (offline
use) need HTTPS except on `localhost`.

**Docker:** the image (`ghcr.io/jsp-it/cashflow-planner:<version>`, for `linux/amd64` and `linux/arm64`) runs a small
Node.js server as an unprivileged user that serves the site with the same security headers as
[nginx.conf](nginx.conf), works with a read-only root filesystem and has a health check (`/healthz`). Without
settings it runs in local mode and stores nothing; for server mode see [Server mode](#server-mode).

```bash
docker compose up -d --build            # http://localhost:8080
docker build -t cashflow-planner . && docker run -d -p 8080:8080 --read-only --tmpfs /tmp cashflow-planner
```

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
    @fresh path / /index.html /sw.js /manifest.webmanifest /manifest.fi.webmanifest
    header @fresh Cache-Control no-cache
}
```

**GitHub Pages or any static host:** publish the contents of `dist/`. Static hosts that cannot set headers work too:
from version 0.6.0 `index.html` carries the same Content-Security-Policy itself. Only `frame-ancestors`, which stops other
sites from showing the app in a frame, needs the header.

**On one computer:** run `npx vite preview` after `npm run build`, or any local static file server. Opening
`index.html` directly from the file system does not work, because browsers do not load JavaScript modules from
`file://` addresses.

## Interoperability

Cashflow Planner adopts areas 1, 3, 4, 7, 8, 9 and 10 of the
[JSP-IT application interoperability standard](https://github.com/JSP-IT-Solutions-Group/.github/blob/main/docs/interoperability/README.md),
version **1.0.0**, and in server mode the Business Suite
[integration contract](https://github.com/JSP-IT/jsp-business-suite/blob/main/docs/integration.md) version 1
(summary, feed, agenda, notifications, suite bar, example data, export and import, and as a caller the cashflow
endpoint). Its server API is for its own web page and the suite
endpoints; it offers **no public REST API under `/api/v1/`, no events or webhooks and no `Idempotency-Key`**, so
areas 2 (REST APIs), 5 (events and webhooks) and 6 (idempotency) are not adopted. Adding the example data again
replaces it, and the suite import is all or nothing, so both can be repeated safely.

| Area | In Cashflow Planner | Tests |
|---|---|---|
| 1. Independent deployment | Local mode: a static site with its own data store (IndexedDB in each browser), no settings, no other app or service needed. Server mode: its own SQLite database, its own host name and cookies (`cfp_`), secrets also from files (`OIDC_CLIENT_SECRET_FILE`); it calls other apps only through the suite's documented endpoints (the suite bar, the cashflow endpoints of `SUITE_CASHFLOW_URLS`, and the recorded payments of `SUITE_RECORDED_PAYMENTS_URL`), and works fully without `SUITE_URL` or `SUITE_CASHFLOW_URLS` and when those apps are down. Other apps' files only through the documented contracts in [docs/integrations.md](docs/integrations.md). A `linux/amd64` and `linux/arm64` image with OCI labels, a release archive for any static web server, and running without a container (`npm start`). | The Docker smoke tests of both modes and the arm64 build in CI; `server/test/sso.test.ts`: *configuration and modes*; `e2e`: *keeps working offline after the first visit* |
| 3. Identifiers | App id `cashflow-planner`; every record has a random UUID and a version; backups and the suite export keep the ids. There is no installation id yet. | `test/storage.test.ts`: *round-trips all data exactly*, *stores changes and increases the version of changed records*, and the duplicate id case of *refuses %s*; `server/test/data.test.ts`: *refuses a change based on an older version* |
| 4. OpenID Connect (server mode) | The Business Suite contract: sign-in with the code flow, PKCE, `state` and `nonce`; linking by subject or verified email; the client roles `viewer`, `editor` and `admin`; sign-out at the provider with a loop guard; the settings names `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET`, `PUBLIC_URL`, `SUITE_URL`. Any standard provider. Without `OIDC_ISSUER` the app is exactly the local-mode app. Tokens are never logged or sent to the browser. | `server/test/sso.test.ts` (with a stand-in provider: *runs the code flow with PKCE, state and nonce and starts a session*, *refuses a wrong, missing or reused state and invalid ID tokens*, *links by subject, by verified email or creates a user*, *goes straight to single sign-on, at most once a minute (loop guard)*, *is local mode without OIDC_ISSUER*); `test/server-mode.test.tsx`; `e2e/server.spec.ts` |
| 7. Data import and export | The whole plan as a JSON backup (`format` `cashflow-planner-backup`, `formatVersion` 1, also written as `version`; see [docs/backup-format.md](docs/backup-format.md)), checked completely before anything is replaced; a newer format version is refused. In server mode administrators export the organisation's plan as `cashflow-planner-suite-export` version 1 and import it into an empty installation, all or nothing; a round trip gives the same document apart from `exportedAt`. CSV in each language's convention, with a byte order mark; the printed report for reading only. | `test/storage.test.ts` (*backups*: the round trip, every refused case, *writes the format version as formatVersion and version, and reads either*, *leaves the stored data unchanged when a backup is refused*), `test/csv.test.ts`, `test/samples.test.ts`; `server/test/suite-export.test.ts` (*round-trips: an import into another installation exports the same document*, *refuses an app with its own plan, and invalid or unsupported documents, before writing anything*); `server/test/data.test.ts`: *lets administrators restore a backup (moving a plan from a browser), all or nothing*; `e2e`: *exports a backup and restores it after deleting everything* |
| 8. Finnish and English | Every page, message, CSV heading, the report and the suite's summary, feed and agenda texts in both languages; the page's `lang` follows the language. Money and percentages are formatted with the browser's locale data (`Intl.NumberFormat`): `1 234,50 €`, `€1,234.50`. Dates and month names are spelled out by the app, so every browser shows the same text. APIs use whole cents and `YYYY-MM-DD` dates. | `test/i18n.test.ts` (the same keys and placeholders in both languages), `test/money.test.ts` (*formatting*), `test/app.test.tsx`: *switches the language and keeps it*; `server/test/suite.test.ts`: *in both languages*; `e2e`: the accessibility checks in `en-GB` and `fi-FI` |
| 9. Accessibility and user interface | The standard's target is WCAG 2.2 AA, in light and dark, in both modes; keyboard operation of every page and chart, with a table view of each chart. | `e2e`: *has no accessibility violations* (axe-core with the WCAG 2.0 and 2.1 A and AA rules and the WCAG 2.2 AA rules, on every page, in both themes and languages) and *has no accessibility violations in server mode* (as an administrator, as a viewer and signed out), *works with the keyboard*; `test/app.test.tsx`: *moves between the periods of a chart with the keyboard* |
| 10. Security, privacy and tenant isolation | Local mode: one plan per browser, nothing sent anywhere. Server mode: one organisation per installation, roles checked on every request, `HttpOnly` `SameSite=Strict` session cookies, the `X-Requested-With` header against CSRF, `Cache-Control: no-store` on the API, only the name, email address and role of each person. Both: no third-party requests, a strict Content-Security-Policy and security headers; backups, changes and CSV files are untrusted input: every field is checked, and CSV cells that a spreadsheet would run as a formula are protected. | `test/storage.test.ts`: *refuses %s*; `test/csv.test.ts`: *protects against spreadsheet formulas*; `server/test/data.test.ts`: *lets editors and administrators change the plan, but not viewers or anyone without a session*, *checks every record as the backup restore does*; the CI checks that the build has no inline scripts or styles, and the security headers in the Docker smoke test |
| Business Suite contract (server mode) | `GET /api/suite/summary`, `/feed`, `/agenda`, `GET`/`POST`/`DELETE /api/suite/demo`, `GET /api/suite/export`, `GET`/`POST /api/suite/import`, with the person's own access token. As a caller: the cashflow endpoint of the apps in `SUITE_CASHFLOW_URLS` and the recorded payments of Invoicing (`SUITE_RECORDED_PAYMENTS_URL`), with the person's own token. | `server/test/suite.test.ts`, `server/test/demo.test.ts`, `server/test/suite-export.test.ts`, `server/test/suite-cashflow.test.ts` (stand-in apps: several apps, one down, 401, 403, 404, 405, untrusted answers); `test/linked.test.tsx`; `e2e/server.spec.ts`: *shows the expected payments of other apps*; the suite's end-to-end check |

The automated accessibility check is not an audit. In server mode Cashflow Planner is tested together with 
Business Suite by the suite's end-to-end check (sign-in through the suite's Keycloak, the dashboard's summary, example
data, export and import). What it exchanges with the other
applications is in [Integrations with other JSP-IT applications](#integrations-with-other-jsp-it-applications).

## Development

Requirements: Node.js 24 or later.

```bash
npm ci
npm run dev          # development server with hot reload
npm run lint         # ESLint
npm run typecheck    # TypeScript
npm test             # Vitest: money, dates, recurrence, forecast, scenarios, actuals, CSV, integrations, storage, backups, UI and server tests
npm run build        # static site in dist/ and the server in server/dist/
npm run test:e2e     # Playwright: keyboard use, offline, local mode without outside connections, backups, imports, printing, server mode and axe accessibility checks
npm run licenses     # licence check of production dependencies
```

To try server mode locally, build the site and start the server from source with your provider's settings; it
serves `dist/` and the API on one port:

```bash
npm run build
PUBLIC_URL=http://localhost:8080 OIDC_ISSUER=... OIDC_CLIENT_SECRET=... DATABASE_PATH=./data/cashflow-planner.db \
  npm run dev:server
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
| `src/storage` | IndexedDB database, the server-mode storage and the application state |
| `src/session.tsx`, `src/pages/SignInPage.tsx` | Mode detection, signed-in person and roles in the web page |
| `src/components`, `src/pages` | React user interface and the SVG charts |
| `src/i18n` | Finnish and English texts |
| `server/src` | The server: settings, single sign-on, sessions, SQLite database, API and suite endpoints. It checks every record with the web page's own backup validation and builds the suite's figures with the same forecast. |
| `test`, `e2e`, `server/test` | Unit and UI tests (Vitest), browser tests (Playwright), server tests with a stand-in OpenID Connect provider |
| `scripts/screenshots.mjs` | Recreates the README screenshots and the sample files |
| `scripts/server-screenshots.mjs` | Recreates the server-mode screenshots |

The forecast does not know where the data comes from, every record has an id and a version, and the application
state talks to storage through one interface (`src/storage/db.ts`): IndexedDB in local mode, the server in server
mode.

## What Cashflow Planner is not

Cashflow Planner is a planning aid for the figures you enter. It does not give **investment or financing advice**,
it is **not accounting** or certified financial reporting, it does **not connect to banks** and it **never makes
payments**. Check important decisions with your accountant.

## Security

- **Local mode:** nothing leaves the device; the page makes no network requests apart from loading its own files
  and asking `api/config` once at start. A browser test goes through the app and checks every request.
- **Server mode:** single sign-on uses the authorization code flow with PKCE, `state` and `nonce`, and ID tokens are
  checked for their signature, issuer, audience, expiry and nonce. Sessions use a random 256-bit token in an
  `HttpOnly`, `SameSite=Strict` cookie (`Secure` by default in the image); only its SHA-256 hash is stored, and
  sessions expire after inactivity and after a maximum age. Every change needs the `X-Requested-With` header on top
  of the cookie, every role is checked on the server, and every record is validated with the backup validation. The
  database file is created with `0600` permissions. API responses are `no-store`.
- Both modes have a strict Content-Security-Policy without inline scripts or styles, in the headers and in
  `index.html`, and the server sends `X-Frame-Options: DENY`, `nosniff` and `Referrer-Policy: no-referrer`.

See [SECURITY.md](SECURITY.md) for how to report vulnerabilities and how the application handles your data.

## License

[MIT](LICENSE). The licences of the dependencies were reviewed before release; see
[docs/dependency-licenses.md](docs/dependency-licenses.md).

Cashflow Planner is also offered as the JSP-Product™ solution JSP-CashflowPlanner™.
