# Integrations with Quotation Calculator and Expense Calculator

Cashflow Planner works on its own. It can also take data from two other JSP-IT applications, and give data back to
one of them, through **files that the user moves**: there is no network connection between the applications, no
shared database and no account. This page is the contract: what each file must contain, what Cashflow Planner does
with it, and what it leaves out.

| Application | What it does | Into Cashflow Planner | Out of Cashflow Planner |
|---|---|---|---|
| [Quotation Calculator](https://github.com/JSP-IT/quotation-calculator) (Tarjouslaskuri) | Prices quotations with margins and VAT | Accepted (and optionally sent) quotations as expected income | – |
| [Expense Calculator](https://github.com/JSP-IT/expense-calculator) (Kululaskuri) | Works out what a business costs to run and its break-even point | Fixed expenses as recurring payments | Recurring payments as fixed expenses |

Expense Calculator answers "how much does running the business cost, and how much must we sell?". Cashflow Planner
answers "**when** does the money come in and go out, and is there enough in the bank on every day?".

## Quotation Calculator → expected income

**Plan → From Quotation Calculator.**

### The file

Quotation Calculator's suite export document: the JSON that its `GET /api/suite/export` endpoint returns, saved as
a file by an administrator. Cashflow Planner reads it from the file; it never calls the endpoint.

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

An example file: [samples/quotation-calculator-export.json](../samples/quotation-calculator-export.json).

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
- Weekly, one-off and other intervals, income and scenario-only payments are left out; the application says how many.
- English or Finnish headers and number format follow the interface language.

## Other data

- **Planned and actual payments** as CSV: see [csv-format.md](csv-format.md).
- **Everything** as a JSON backup: see [backup-format.md](backup-format.md).

## JSP-IT Business Suite (server mode)

In server mode Cashflow Planner also answers the suite's
[integration contract](https://github.com/JSP-IT/jsp-business-suite/blob/main/docs/integration.md) version 1 over
HTTP, with the signed-in person's own access token: the dashboard's summary (cash today, the lowest balance ahead,
payments and income of the next 7 days), the "Today" feed and the agenda of the suite's calendars (payments due,
income expected, actual payments and balance warnings), the notifications of the suite's bell (the forecast cash
falling below the minimum balance or zero, for editors and administrators), example data, and the export and import
that move the plan to another installation. The endpoints and their answers are in the README under
[Server mode](../README.md#jsp-it-business-suite-dashboard).

Cashflow Planner calls no other application. With `SUITE_URL` its server asks only the suite's dashboard, with the
person's own access token, for the suite bar in the header (the number of unread notifications and the
administrators' messages; see [Notifications and messages in the suite](../README.md#notifications-and-messages-in-the-suite)).
The file contracts above work the same in both modes. In server mode an editor imports the files of Quotation Calculator and Expense Calculator into
the shared plan.

## Versioning

- The Quotation Calculator document is versioned by its `formatVersion`; Cashflow Planner reads version 1 and refuses
  newer versions instead of guessing.
- The Expense Calculator CSV is matched by its column names. If Expense Calculator renames a column, the import
  reports the missing column.
- A change to these contracts is listed in the changelog of each application.
