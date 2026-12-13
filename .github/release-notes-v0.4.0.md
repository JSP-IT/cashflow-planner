Expense Calculator's costs can now be imported again whenever they change: Cashflow Planner updates the planned payments it created earlier instead of adding them twice, and never touches the payments you entered yourself. Works the same in the browser and in server mode.

## Added

- **Importing from Expense Calculator again** updates the payments that earlier imports created, matched by the expense's name. The file decides the name, amount, schedule, category and notes; your plan keeps the day of the month, the weekend rule, the end, the scenario and the scenarios that leave the payment out. Everything is saved in one change. Payments imported by earlier versions are matched too.
- **Expenses no longer in the file** (deleted, renamed, now variable or excluded) are listed with the reason and stay in the plan, unless you tick *Remove these payments from the plan*.
- **A preview table** before anything is saved: for every expense the amount paid, how often it repeats, the first payment, the category, how its VAT was handled, and whether it becomes a new payment, updates one (and what changes, with the earlier amount or date) or is unchanged. Skipped expenses and rows with problems are listed with their line numbers.
- Expense Calculator's example categories (Premises, Personnel, Financing, Materials) go to the plan's matching default categories.
- A README section *Importing from Expense Calculator* and a sample of an updated file, `samples/expense-calculator-updated-en.csv`.

## Changed

- The option *Replace earlier imports from Expense Calculator* is gone: importing again updates them instead.
- *Day of the month* applies to new payments; payments imported earlier keep their own day.
- A file larger than 2 MB is refused before it is read, and control characters are removed from names, categories and notes.

## Update

Local mode: pull the new image and restart the container, or replace the static files. Your data stays as it is.

Server mode: pull the new image and restart. There is no database change.

See the [changelog](https://github.com/JSP-IT/cashflow-planner/blob/main/CHANGELOG.md) for details.

## Assets

- `cashflow-planner-v0.4.0.zip` and `cashflow-planner-v0.4.0.tar.gz`: the built static site (local mode) with the license, documentation and `nginx.conf`.
- `SHA256SUMS`: checksums of the archives; check them with `sha256sum -c SHA256SUMS --ignore-missing`.
- Container image `ghcr.io/jsp-it/cashflow-planner:0.4.0` (also `:0.4`) for `linux/amd64` and `linux/arm64`, with local and server mode.
