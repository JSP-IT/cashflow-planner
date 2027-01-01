# How the forecast is calculated

Cashflow Planner turns a plan (an opening balance, planned income and payments, scenarios and, optionally, recorded
actual payments) into a day-by-day balance. This page documents every rule, so that a forecast can be checked by
hand. The rules live in `src/forecast` and `src/domain/money.ts`, as pure functions without user interface, storage
or clock: the same plan always gives the same forecast, to the cent.

## Money

- Every amount is stored as an **integer number of cents**. Floating-point numbers are never used for money.
- Amounts are what moves in or out of the bank account, **including VAT**. The planner does not calculate VAT,
  except when it imports net amounts from Expense Calculator (see [integrations.md](integrations.md)).
- A planned or actual amount is positive; its **direction** (income or payment) gives the sign.
- Limits: amounts up to 100,000,000.00; opening and minimum balances up to ±100,000,000.00.
- Amounts can be typed as `1250`, `1 250,50`, `1250.50` or `1,250.50`. At most two decimals are accepted, so an
  ambiguous value such as `1,234` is refused instead of guessed.

## Rounding

There is exactly one place where an amount is rounded: a scenario's percentage change.

- A change is stored in hundredths of a percent (basis points): −15 % is `-1500`.
- The changed amount is `amount × (10000 + change) / 10000`, calculated with integers (BigInt) and **rounded once to
  whole cents, half away from zero**. Example: €1,234.57 − 15 % = €1,049.3845 → **€1,049.38**; €0.10 + 5 % =
  €0.105 → **€0.11**.
- The change is applied **to each payment separately**, before the payments are added up. The total of a period is
  the sum of rounded payments, so it can differ by a few cents from "the period's total × 85 %". This is intentional:
  every payment in the list is an amount that can really be paid.
- Totals, balances and differences are exact integer sums. Nothing else is rounded.
- Quotation totals (decimal strings from Quotation Calculator) and VAT added to Expense Calculator amounts are also
  rounded half away from zero, once, when they are imported; after that they are ordinary planned amounts.
- The win probability of an expected payment from another app (server mode, see below) is applied once, rounded
  half up to whole cents, before the scenario's change.

## Dates

- Dates are calendar dates (`2026-12-31`) without time or time zone. "Today" is the device's local date; it only
  decides where the "Today" line is drawn and which balance the overview calls today's. The forecast itself does not
  depend on the clock.
- The forecast covers the **opening date to the end of the last month of the horizon**: with the opening date
  2026-10-15 and a 12-month horizon, 2026-10-15 to 2027-09-30. The horizon is 1–36 months.
- Weeks are ISO weeks (Monday to Sunday, week 1 contains the year's first Thursday). The first and last week of a
  forecast can be partial; they only contain the days inside the forecast.

## Recurring payments

A planned item has a first date and a repeat rule:

| Repeat | Dates |
|---|---|
| Once | The date. |
| Weekly, every *n* weeks | The first date plus 7 × *n* days, and so on: always the same weekday. |
| Monthly, every *n* months | The same day of the month every *n* months. In a month without that day the payment is on the month's **last day**, and the next month returns to the original day: 31 Jan → 28 Feb → 31 Mar → 30 Apr → 31 May. "Every 3 months" is quarterly. |
| Yearly, every *n* years | The same day and month. 29 February becomes 28 February in years without it. |

- **Ends:** never, on a date (`until`, inclusive), or after a number of payments (`count`). Both apply to the
  **scheduled** dates, before the weekend rule.
- **Weekend rule:** a scheduled Saturday or Sunday can be kept, moved to the **Friday before** or moved to the
  **Monday after**. The move happens after the schedule is worked out, so it never adds or removes a payment, and
  the next payment is still calculated from the original day. A moved payment may fall just outside the end date or
  the forecast. Public holidays are not taken into account.
- Payments scheduled before the opening date are **not** included: the opening balance already reflects them. A
  repeating item that started earlier simply continues within the forecast.

## Balances

- The **opening balance** is the money in the bank at the start of the opening date. It may be negative (an
  overdraft).
- The balance is calculated at the **end of each day**: the previous day's balance plus the day's income minus the
  day's payments. Payments within a day are not ordered; only the end-of-day balance counts.
- For each period (month or week): **opening** (balance at the end of the previous day), **income**, **payments**,
  **net** (income − payments), **closing** (balance at the end of the last day) and **lowest** (the lowest
  end-of-day balance in the period, including the opening balance, with the first day on which it occurred). Closing
  = opening + net, always.
- The lowest balance catches a shortage **inside** a period: a month can end positive and still go negative on the
  15th, before the customer payments arrive on the 31st.

## Warnings

- **Minimum balance** (optional): a buffer that you do not want to go below. 0 means "warn only when negative".
- A period's status is **Negative** when its lowest balance is below zero, **Below minimum** when it is at or above
  zero but below the minimum, and otherwise **OK**.
- The warning shows the **first day** on which the balance turns negative (or falls below the minimum), and the
  lowest balance of the whole forecast with its date. The balance is checked at the end of every day.
- Warnings are a planning aid. They do not take into account overdraft limits, credit lines, payment terms you might
  negotiate or anything not entered in the plan.

## Scenarios

A scenario is the base plan with changes. The **base plan** is the plan as entered and has no changes.

- **Items:** every item that belongs to all scenarios, except the items the scenario leaves out, plus the
  scenario's own items (items that belong to that scenario only).
- **Change of income / of payments:** a percentage from −100 % to +100 % applied to every income or every payment,
  rounded per payment as described above. −100 % removes them.
- **Delay of income / of payments:** 0–365 days added to every income or every payment date. A delayed payment that
  moves past the end of the forecast drops out of it. A payment scheduled before the opening date (or before the
  actuals cut-off date) stays out even if the delay would move it inside, because the opening balance or the recorded
  actual payments already show what happened to it. This keeps a delayed scenario from counting money twice.
- The changes apply to planned payments only, never to recorded actual payments.

## Expected payments from other apps (server mode)

With other Business Suite apps configured (`SUITE_CASHFLOW_URLS`), their expected payments join the planned
payments as **one-off items** on their dates, for every scenario. The rules of the integration are in
[integrations.md](integrations.md#expected-payments-from-other-suite-apps-server-mode).

- **Share counted:** a record left out counts nothing. Otherwise an item with a probability from its app counts that
  share; a sent quotation without one counts the win probability set for it in the plan, and nothing until one is
  set; anything else counts in full.
- **Rounding:** the share is `floor((amount × p + 5000) / 10000)` cents with `p` the probability in hundredths of a
  percent (40 % is `4000`): 40 % of €1,000.01 = €400.004 → **€400.00**; 50 % of €0.01 = €0.005 → **€0.01**. A share
  that rounds to zero is not a payment. The scenario's change is then applied to the counted amount as to any planned
  payment, and its delay to the date.
- What is left of a payment after invoices (below) is what the share is counted of.
- They are not stored in the plan: the forecast uses the apps' latest answer (or the last known one when an app cannot
  be reached), so the same plan can give a different forecast when the other apps change. The actual payments'
  comparison with the plan and the suite's summary, feed, agenda and notifications use the plan's own items only.

### One sale once

A sale can be a quotation, then a contract, then one or more invoices, and each of their apps gives the money it expects.
The order of precedence is **invoice, contract, quotation**. A payment gives way only when the later record tells, by app
and id, what it is about. Names, customers, dates and amounts are never compared.

1. **A contract made from a quotation** (its `origin`) takes the place of the whole quotation while both are given.
   Quotation Calculator leaves the quotation out itself as soon as it knows of the contract; this covers the time before
   that. It works between different apps only: a contract that Contract Reminder makes from another contract is new money.
2. **An invoice** takes its amount with VAT (its *cover*) from the payments of the quotation or contract it tells about:
   first from the payment it names, then from the earliest payment on, to zero but never under it. What remains is
   still expected. When the quotation is no longer in the forecast, or has given way to a contract, the amount is taken
   from the contract made from it.
3. **A payment of an invoice** makes the open amount of the invoice smaller, not its cover. A paid invoice is not in the
   forecast, and its cover stays, so the quotation does not come back. A **credit note** makes the cover smaller, and that
   part of the quotation or contract is expected again.

Example: a contract of €7,460.00 made from a quotation, and an invoice of €3,730.00 of which €1,000.00 has been paid. The
forecast has €3,730.00 of the contract and €2,730.00 of the invoice.

- A cover that names a payment outside the days of the forecast (its id ends with the date) is not taken from other payments.
- A cover that names no payment is not taken from **repeating** payments (their id is not the record's own) when its invoice
  was due before the first day of the forecast: last month's invoice was about last month, and next month is still
  expected. The same holds when the invoice is of the quotation that the contract was made from. A single payment is
  covered whenever the invoice was due. A cover without a date is taken from the earliest payments.
- An **open invoice** (issued, partly paid or overdue) from before the first day of the forecast is expected on that first
  day. An overdue invoice is dated today, so it would otherwise vanish when the actual payments are recorded through
  today. When its payment has been recorded here but not yet in Invoicing, it is counted twice until it is: mark it paid there, or
  leave the invoice out meanwhile. Other payments from before that day belong to the actual payments.
- Only income gives way. Costs, the plan's own payments and imported quotations are never changed or left out.
- **Count in full** on the Plan page turns this off for one quotation or contract.
- An app in another currency than the plan's is left out with its covers. Without a role in Invoicing neither its invoices nor its covers
  are known, and the quotation or contract is expected as its own app gives it.

### Payments recorded in Invoicing

With `SUITE_RECORDED_PAYMENTS_URL`, a person can take the payments recorded in Invoicing into the actual payments.

- A payment counts when it is in the plan: as a new entry, or as an entry that was already there and is the same money. The
  app, the payment's id, its invoice and its day are kept with the entry, and a payment can be in the plan once.
- An entry is suggested to be the same money when its amount (to the cent) and direction are the same and its day is at most seven
  days from the payment. The nearest pairs are suggested first, and each entry for one payment only.
- **After the cut-off date** (or without one) such an entry still counts on its own day. An invoice that has been paid
  is not expected any more, so its money would otherwise be missing until the cut-off date passes it. Up to the
  cut-off date it is an actual payment like the others, so it is never counted twice.
- When the invoice has been left out of the forecast, its payments after the cut-off date are left out too: the plan then
  has that money as an item of its own.
- The suite's summary, feed, agenda and notifications count them in the same way, since they are entries of the plan.

## Actual payments and the rolling forecast

You can record actual payments (by hand or from a bank statement saved as CSV) and set **Actuals recorded
through** a date.

- With a cut-off date, the forecast uses the **actual payments from the opening date up to and including the
  cut-off date**, and the **planned payments from the day after**. Planned payments up to the cut-off date are
  ignored: what really happened replaces what was planned.
- Without a cut-off date, the forecast is the plan alone and actual payments are only used for the comparison. The
  [payments recorded in Invoicing](#payments-recorded-in-invoicing) are the exception.
- The **comparison** (Actuals page) covers the opening date to the cut-off date (or to the last recorded actual
  payment when there is no cut-off). For each period it shows planned and actual income and payments; the
  **difference** is actual net − planned net, so a positive difference is better than planned. A period that is cut
  short by the comparison range is compared for the recorded days only, and marked "until …".
- The comparison uses the plan of the chosen scenario, with its changes.

## Reproducibility

- The forecast is a pure function of the stored plan (and, in server mode with other apps configured, of their
  answers). Opening the same backup on another device gives the same figures.
- The unit tests in `test/` cover month ends, leap years, weekend rules, end dates and counts, negative balances,
  minimum balances, scenario changes and delays, rounding, the rolling forecast with actuals, and backup
  restoration.
