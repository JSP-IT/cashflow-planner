# Integrations with other JSP-IT applications

Cashflow Planner works on its own. It can also take data from two other JSP-IT applications, and give data back to
one of them, through **files that the user moves**: there is no network connection between the applications, no
shared database and no account. This page is the contract: what each file must contain, what Cashflow Planner does
with it, and what it leaves out. In server mode within Business Suite, the forecast can also show the expected
payments of other suite apps directly, over the suite's cashflow endpoint; see
[Expected payments from other suite apps](#expected-payments-from-other-suite-apps-server-mode).

| Application | What it does | Into Cashflow Planner | Out of Cashflow Planner |
|---|---|---|---|
| [Quotation Calculator](https://github.com/JSP-IT/quotation-calculator) (Tarjouslaskuri) | Prices quotations with margins and VAT | Accepted (and optionally sent) quotations as expected income, from its file; in server mode also directly, kept up to date | – |
| [Expense Calculator](https://github.com/JSP-IT/expense-calculator) (Kululaskuri) | Works out what a business costs to run and its break-even point | Fixed expenses as recurring payments | Recurring payments as fixed expenses |
| [Contract Reminder](https://github.com/JSP-IT/contract-reminder) (Sopimusmuistuttaja) | Keeps contracts and their deadlines | In server mode: the recurring payments of contracts, directly | – |

Expense Calculator answers "how much does running the business cost, and how much must we sell?". Cashflow Planner
answers "**when** does the money come in and go out, and is there enough in the bank on every day?".

## Quotation Calculator → expected income

**Plan → From Quotation Calculator.**

### The file

Quotation Calculator's suite export document. An administrator downloads it there on the page **Settings → Download the
data** (version 0.14.0 or newer; the endpoint `GET /api/suite/export` gives the same JSON). Cashflow Planner reads it from
the file; it never calls the endpoint.

```json
{
  "format": "quotation-calculator-suite-export",
  "formatVersion": 1,
  "data": {
    "customers": [{ "id": 1, "name": "Seaside Housing Company" }],
    "quotations": [
      {
        "id": 1,
        "number": "Q-2026-0041",
        "title": "Stairwell renovation",
        "customerId": 1,
        "status": "accepted",
        "issueDate": "2026-11-20",
        "validUntil": "2026-12-20",
        "currencyCode": "EUR",
        "totalIncludingVat": "31375.00",
        "statusChangedAt": "2026-12-02T13:15:00Z"
      }
    ]
  }
}
```

The document has many more fields (lines, users, settings…); Cashflow Planner ignores them. It requires:

| Field | Rule |
|---|---|
| `format` | Exactly `quotation-calculator-suite-export`; any other file is refused. |
| `formatVersion` | An integer, 1 or higher. A version newer than 1 is refused with a request to update Cashflow Planner. |
| `data.customers[]` | `id` (integer) and `name` (text, at most 200 characters). |
| `data.quotations[]` | `id` (integer), `number` (text, at most 50), `title` (text, at most 300), `customerId` (integer or null), `status` (`draft`, `sent`, `accepted` or `rejected`), `issueDate` and `validUntil` (ISO dates), `currencyCode` (three letters), `totalIncludingVat` (a decimal **string** such as `"1549.30"`, never a JSON number), `statusChangedAt` (ISO date-time, null or missing). |

A file larger than 64 MB, or any field that breaks these rules, is refused with the path of the field
(`data.quotations[3].totalIncludingVat`) and nothing is imported.

### What becomes income

You choose which quotations to include (accepted; optionally sent), the payment term in days (default 14), the
scenario they belong to (all scenarios, or one, for example "if the open quotations are accepted") and the category.

| Quotation | Expected payment date |
|---|---|
| Accepted | The day of acceptance (`statusChangedAt`, or `issueDate` when Quotation Calculator did not record it) **plus the payment term** |
| Sent (only when included) | The last day of validity (`validUntil`) **plus the payment term**: the latest the money could arrive if the customer accepts |

- The amount is `totalIncludingVat`, rounded **half away from zero** to whole cents (`"1549.305"` → €1,549.31).
- The name is "Quotation *number*: *title* (*customer*)" and the notes record the status, validity and payment term.
  Each income is a one-off payment.
- **Left out**, and listed before you import: drafts and rejected quotations; sent quotations unless included;
  quotations in another currency than the plan; quotations already imported (matched by quotation number);
  quotations without an amount; and payments that would fall before the plan's opening date.
- Importing the same file again later adds only the quotations that were not imported yet. A quotation whose
  amount or date changed must be edited (or deleted and imported again) by hand.

An example file: [samples/quotation-calculator-export.json](../samples/quotation-calculator-export.json), and the same
quotations in Finnish: [samples/quotation-calculator-export-fi.json](../samples/quotation-calculator-export-fi.json).

## Expense Calculator → recurring payments

**Plan → From Expense Calculator.**

### The file

Expense Calculator's expense CSV (the CSV export of a scenario's expenses), in English or Finnish, exactly as it
writes it:

| English | Finnish | Used for |
|---|---|---|
| Name | Nimi | The payment's name (required) |
| Category | Kategoria | The category; new names become new categories |
| Type | Tyyppi | `fixed` / `kiinteä` is imported; `variable` / `muuttuva` is skipped (required) |
| Amount | Summa | The amount per period (two decimals) |
| Period | Jakso | `monthly` / `kuukausittain`, `quarterly` / `neljännesvuosittain`, `annual` / `vuosittain` (default monthly) |
| Payment month | Maksukuukausi | For quarterly and annual expenses, the month (1–12) of a payment (default 1) |
| VAT % | Alv % | The VAT rate, up to four decimals (`25.5`) |
| Amount includes VAT | Summa sisältää alv:n | `yes` / `kyllä` or `no` / `ei` |
| Percent of revenue | Prosenttia myynnistä | Not used |
| Included | Mukana | `no` / `ei` skips the expense |
| Notes | Muistiinpanot | The payment's notes |

Comma or semicolon delimited, with or without a byte order mark; decimal points or commas. The file is recognised by
its column names: without *Name* and *Type* (in either language) it is refused as not being Expense Calculator's
expense CSV. A file larger than 2 MB or with more than 5,000 rows is refused before anything is read into the plan.
Values that Expense Calculator protected with a leading apostrophe (`'=…`) are read without it, are only ever shown as
text, and are protected again in every CSV that Cashflow Planner writes. Control characters are removed.

### What becomes a payment

- Each **fixed, included** expense becomes a recurring payment: monthly, every three months, or yearly, on the
  **day of the month you choose** for new payments (default the 1st; the last day in shorter months when you choose 29–31).
- The **first payment** is the first date on or after the plan's opening date that fits the period and payment
  month: a quarterly expense with payment month 2 is paid in February, May, August and November.
- **VAT:** the planner plans what leaves the bank account. By default, VAT is added to amounts entered without VAT:
  `amount × (1 + rate)`, rounded half away from zero to whole cents (€420.00 + 25.5 % = €527.10). Amounts that
  already include VAT are used as they are. You can also choose to use every amount as written.
- **Category:** a category of the plan with the same name (in any case); otherwise Expense Calculator's example
  categories go to the plan's default ones (*Premises* / *Toimitilat* to rent and premises, *Personnel* /
  *Henkilöstö* to salaries, *Financing* / *Rahoitus* to loans and financing, *Materials* / *Raaka-aineet* to
  purchases); any other name becomes a new payment category.
- **Skipped**, and listed before you import: variable expenses (a percentage of revenue: Cashflow Planner has no
  revenue model), expenses that are excluded in Expense Calculator, and a second expense with the same name as an
  earlier line (it could not be told apart when the file is imported again). Rows with problems are listed with their
  line number, column and value, and skipped; the other rows can still be imported.
- **Long notes:** a note of the plan has at most 1,000 characters and one of Expense Calculator 2,000. Only the beginning of
  a longer note is taken, and the preview tells which ones.
- Every payment remembers where it came from: source `expense-calculator` and the expense's name as the source
  reference, also in backups and in server mode's export.

### Importing again

The preview shows for every expense whether it becomes a **new** payment, **updates** a payment imported earlier
(with what changes: name, amount, schedule, category, notes, and the earlier amount or first date) or is
**unchanged**. Nothing is saved before you confirm, and then everything is saved in one change (in server mode, all of
it or none of it).

- A payment imported earlier is found by its source (`expense-calculator`) and the expense's name, in any case and
  without surrounding spaces. Payments with another source (entered by hand, from CSV, Quotation Calculator or the
  example company) are **never changed**, even with the same name.
- The file decides the **name, amount, schedule, category and notes**. An empty category or empty notes keep the
  payment's own.
- The plan keeps the **day of the month** (when the schedule changes, the new first payment is on the payment's own
  day), the **weekend rule**, the **end date or number of payments**, the **scenario** and the scenarios that leave
  the payment out. An end date before a new first payment is dropped, because the expense is still in the file.
- The schedule changes only when the period or the payment month does: a payment whose first date is in the past is
  not moved forward just because the plan's opening date has.
- If earlier versions imported the same expense twice, the older payment is updated and the other one is listed.

**Expenses no longer in the file.** Payments imported earlier that the file does not update are listed with the
reason: not in the file (deleted or renamed in Expense Calculator, or exported from another scenario), now a variable
cost, now excluded, or imported twice. They **stay in the plan** unless you tick *Remove these payments from the
plan*; a missing expense should not silently disappear from the cash flow. A payment whose row has a problem is not
listed, because the file does not say what should happen to it.

Example files: [samples/expense-calculator-en.csv](../samples/expense-calculator-en.csv),
[samples/expense-calculator-fi.csv](../samples/expense-calculator-fi.csv) and, to try importing again,
[samples/expense-calculator-updated-en.csv](../samples/expense-calculator-updated-en.csv) (a higher rent, the loan
paid in another month, marketing back on, a new cleaning contract, and accounting no longer in the file).

## Cashflow Planner → Expense Calculator

**Plan → To Expense Calculator** writes the same expense CSV, which Expense Calculator imports as fixed expenses:

- Payments that belong to all scenarios and repeat **monthly** (period `monthly`), **every three months**
  (`quarterly`, payment month 1–3 from the first payment) or **yearly / every twelve months** (`annual`, payment
  month of the first payment).
- Type `fixed`, VAT 0 % and "Amount includes VAT" `yes`: the amount is what is paid, so Expense Calculator counts it
  in full without adding VAT. Included `yes`. The category name and notes are copied.
- Weekly, one-off and other intervals, income and scenario-only payments are left out, and so are payments that have
  **ended**: the end date or the last of the number of payments has passed, so they are no longer a running cost. The
  application says how many payments were left out.
- English or Finnish headers and number format follow the interface language.

## Other data

- **Planned and actual payments** as CSV: see [csv-format.md](csv-format.md).
- **Everything** as a JSON backup: see [backup-format.md](backup-format.md).

## Business Suite (server mode)

In server mode Cashflow Planner also answers the suite's
[integration contract](https://github.com/JSP-IT/jsp-business-suite/blob/main/docs/integration.md) version 1 over
HTTP, with the signed-in person's own access token: the dashboard's summary (cash today, the lowest balance ahead,
payments and income of the next 7 days), the "Today" feed and the agenda of the suite's calendars (payments due,
income expected, actual payments and balance warnings), the notifications of the suite's bell (the forecast cash
falling below the minimum balance or zero, for editors and administrators), example data, and the export and import
that move the plan to another installation. The endpoints and their answers are in the README under
[Server mode](../README.md#business-suite-dashboard).

With `SUITE_URL` its server asks the suite's dashboard, with the person's own access token, for the suite bar in the
header (the number of unread notifications and the administrators' messages; see
[Notifications and messages in the suite](../README.md#notifications-and-messages-in-the-suite)), and with
`SUITE_CASHFLOW_URLS` the other apps' cashflow endpoints, and with `SUITE_RECORDED_PAYMENTS_URL` the payments recorded in
Invoicing (both below). The file contracts above work the same in both
modes. In server mode an editor imports the files of Quotation Calculator and Expense Calculator into the shared plan.

## Expected payments from other suite apps (server mode)

With `SUITE_CASHFLOW_URLS` (the internal base addresses of the apps, comma-separated, at most 20) Cashflow Planner's
server asks each app's cashflow endpoint of the suite's integration contract:

```
GET /api/suite/cashflow?from=2026-12-01&to=2027-11-30
Authorization: Bearer <the signed-in person's access token>
Accept-Language: fi
```

Any app that offers the endpoint can be listed; Quotation Calculator (sent and accepted quotations, suite issue #36)
and Contract Reminder (the recurring payments of contracts, #37) are the first, and Invoicing (issued invoices)
is the third. The README describes what people see:
[Expected payments from other apps](../README.md#expected-payments-from-other-apps).

### What Cashflow Planner asks

- `from` is the plan's opening date, or the day after the actual payments recorded when they reach into the
  forecast; `to` is the end of the forecast, but at most 731 days after `from` (the contract's limit,
  `to − from ≤ 731`). Nothing is asked when actual payments cover the whole forecast.
- When the actual payments are recorded through today or later, `from` is yesterday (or the opening date, when it is later).
  An open invoice from before the forecast (`direction` `in`, `status` `issued`, `partially_paid` or `overdue`) is then
  expected on the first day of the forecast; other items from before that day are left out.
- `Accept-Language` is the person's interface language.
- The apps are asked in parallel, at most 5 seconds each, again for a person after 5 minutes (or a change of the days
  or the language), and at once when the person refreshes (at most every 10 seconds).

### What Cashflow Planner accepts

The answer is untrusted. Cashflow Planner uses an answer only when it is `{"contract": 1, "app": "<app id>",
"currency": "<ISO 4217>", "items": [...]}`; then, item by item, it leaves out any item that breaks a rule and keeps the
others:

| Field | Rule |
|---|---|
| `id` | `^[A-Za-z0-9_.:-]{1,80}$`, unique in the answer (a repeated id is left out). |
| `source` | `^[A-Za-z0-9_.:-]{1,80}$`: the record. The person's choices are kept per app and `source`. |
| `direction` | `in` or `out`. |
| `date` | An ISO date from the asked `from` to `to`. |
| `amount` | A decimal string with exactly two decimals, more than zero, at most 100,000,000.00 as for the plan's own payments (`"1240.00"`). Read as whole cents, without floating point. |
| `vat` | The same format and at most `amount`, or `null` or missing. Shown nowhere yet; kept for the record. |
| `title` | Text, 1–160 characters after control characters are turned into spaces. |
| `counterparty` | Text, 0–160 characters, or `null` or missing. |
| `status` | Text, 1–40 characters. `draft`, `sent`, `accepted`, `active`, `ending`, `ended`, `issued`, `partially_paid` and `overdue` are shown in the interface language; other values as they are. |
| `probability` | A number from 0 to 100, or `null` or missing. |
| `url` | Kept only when it is `http` or `https`, without a user name, at the app's internal address or, for a JSP-IT app, at its host name next to Cashflow Planner's own public address (`contracts.example.com` next to `cashflow.example.com`, or `acme-contracts.example.com` next to `acme-cashflow.example.com`); otherwise the line has no link. |
| `origin` | Optional: `{"app": "<app id>", "source": "<record>"}`, the record this one was made from. One of another form is ignored, and the item is kept. |

The answer may also have **`covers`**, a list beside `items` (at most 2000): what the app's invoices have taken over from
the records of other apps, also when an invoice has been paid.

```json
{ "covers": [{ "by": "invoice:32", "app": "contract-reminder", "source": "contract:17", "item": "contract:17:2027-02-01", "amount": "1240.00",
  "date": "2027-02-15", "title": "2027-0032 Asunto Oy Koivurinne", "url": "https://invoices.example.com/invoices/32" }] }
```

`by` is the invoice, `app` and `source` the record, `item` (optional) the payment of the record, and `amount` a decimal
string with VAT as above. `date` (the due date of the invoice), `title` and `url` are optional and follow the rules of an
item's; one that breaks them is ignored, and the cover is kept. They tell which invoice it is also when it has been paid,
and whether it was about an earlier month. A cover that breaks another rule is left out, and so is a second one with the same `by`, `app`, `source`
and `item`. How they are used is in [One sale once](calculations.md#one-sale-once).

- At most 2000 items per app, by date. Unknown fields are ignored. An optional top-level `name` (at most 80
  characters) names an app that Cashflow Planner does not know; JSP-IT apps get their own names in Finnish and
  English.
- An answer from Cashflow Planner itself, a second address of an app already listed, or an app whose `currency` is not
  the plan's is not counted (the last one is named on the Plan page).
- 401: the person is asked to sign in again; the last known payments of the app stay, marked as such. 403: the person
  has no role in the app, and nothing of it is shown. 404 or 405: the app's version has no cashflow endpoint, and
  nothing of it is shown. Anything else, a time-out or an answer of the wrong shape: the app cannot be reached right
  now, and its last known payments and covers stay with their time.

### What goes into the forecast

- Every item is a one-off line, "From *app*: *title*", on its `date`, linked to `url`. The scenarios' changes and
  delays apply to it as to the plan's own payments.
- **Counted once:** what is on an invoice, and a quotation that has become a contract, is not counted a second time. The
  Plan page tells what was left out and where it is counted.
- **Left out records:** the person can leave any record (`app` + `source`) out of the forecast.
- **Probability:** an item with a `probability` counts that share of its amount. An item with status `sent` and no
  `probability` counts only after someone sets a win probability for its record (a whole number 0–100) and then that
  share. Any other item counts in full. The share is rounded half up to whole cents:
  `floor((amount × probability × 100 + 5000) / 10000)` in cents, the probability to two decimals.
- **Count in full:** the person can turn the covers and the origin off for a record.
- The choices are records of the plan (`links` in the [backup format](backup-format.md)): kept per app and source,
  they survive the apps' answers, backups, and the suite's export and import. The items themselves are never part of
  the plan; an item the app no longer gives is no longer in the forecast.
- The actual payments and their comparison with the plan, and the suite's summary, feed, agenda and notifications
  use only the plan's own payments.

## Payments recorded in Invoicing (server mode)

With `SUITE_RECORDED_PAYMENTS_URL` (Invoicing's internal base address) Cashflow Planner's server asks the recorded payments
of the suite's integration contract:

```
GET /api/suite/recorded-payments?from=2026-12-01&to=2026-12-07
Authorization: Bearer <the signed-in person's access token>
Accept-Language: fi
```

```json
{ "contract": 1, "app": "invoicing", "name": "Laskutus", "currency": "EUR", "more": false,
  "items": [{ "id": "payment:0b1e7c1a-5a3c-4f0e-9a53-2f6f1f0f7f10", "source": "invoice:31", "direction": "in",
    "date": "2026-12-04", "amount": "125.50", "title": "2026-0031 Website", "counterparty": "Example Oy",
    "url": "https://invoices.example.com/invoices/31" }] }
```

- `from` is the plan's opening date, but at most 731 days before today, and `to` is today. Nothing is asked before the plan
  opens, or for a viewer.
- `id` never changes and is never used again. A payment does not change: a corrected one is removed and recorded again with a new id.
- The fields follow the rules of the cashflow items above. A payment that breaks one is left out. Then, and with `more`
  `true`, a payment that is missing from the answer is not taken to have been removed.
- Another currency than the plan's, 401, 403, 404, 405, a time-out (5 seconds) and an answer of the wrong shape are told on the
  Actuals page. Nothing is offered then. The last answer is not kept in the database.
- A person decides what each payment is in the plan. The rules are in
  [Payments recorded in Invoicing](calculations.md#payments-recorded-in-invoicing).

## Versioning

- The Quotation Calculator document is versioned by its `formatVersion`; Cashflow Planner reads version 1 and refuses
  newer versions instead of guessing.
- The Expense Calculator CSV is matched by its column names. If Expense Calculator renames a column, the import
  reports the missing column.
- The cashflow endpoint is versioned by the suite's contract (`contract: 1`); an answer of another version is not
  used.
- A change to these contracts is listed in the changelog of each application.
