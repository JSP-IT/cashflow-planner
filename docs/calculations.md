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

With other JSP-IT Business Suite apps configured (`SUITE_CASHFLOW_URLS`), their expected payments join the planned
payments as **one-off items** on their dates, for every scenario. The rules of the integration are in
[integrations.md](integrations.md#expected-payments-from-other-suite-apps-server-mode).

- **Share counted:** a record left out counts nothing. Otherwise an item with a probability from its app counts that
  share; a sent quotation without one counts the win probability set for it in the plan, and nothing until one is
  set; anything else counts in full.
- **Rounding:** the share is `floor((amount × p + 5000) / 10000)` cents with `p` the probability in hundredths of a
  percent (40 % is `4000`): 40 % of €1,000.01 = €400.004 → **€400.00**; 50 % of €0.01 = €0.005 → **€0.01**. A share
  that rounds to zero is not a payment. The scenario's change is then applied to the counted amount as to any planned
  payment, and its delay to the date.
- They are not stored in the plan: the forecast uses the apps' latest answer (or the last known one when an app cannot
  be reached), so the same plan can give a different forecast when the other apps change. The actual payments'
  comparison with the plan and the suite's summary, feed, agenda and notifications use the plan's own items only.

## Actual payments and the rolling forecast

You can record actual payments (by hand or from a bank statement saved as CSV) and set **Actuals recorded
through** a date.

- With a cut-off date, the forecast uses the **actual payments from the opening date up to and including the
  cut-off date**, and the **planned payments from the day after**. Planned payments up to the cut-off date are
  ignored: what really happened replaces what was planned.
- Without a cut-off date, the forecast is the plan alone and actual payments are only used for the comparison.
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
