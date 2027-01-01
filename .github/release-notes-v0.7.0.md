Cashflow Planner 0.7.0 fits Business Suite 0.20.0: the open invoices of Invoicing come to the forecast, and the same sale is counted once from the quotation to the payment.

## Added

- In server mode, the expected payments of **Invoicing** can be in the forecast. A sale is then counted once while it goes from a quotation to a contract, to invoices and to their payment: what is on an invoice is no longer expected of the quotation or the contract, and a contract takes the place of the quotation it was made from. This happens only when the apps tell by id what a record was made from; nothing is guessed from names or amounts. The plan's own payments are never changed or left out. An open invoice stays in the forecast also when the actual payments are recorded through today.
- *From other apps* on the Plan page tells what was left out, and which invoice or contract has it. **Count in full** brings it back for that quotation or contract. The choice goes with backups and the suite's export and import.

## Fixed

- The import from Expense Calculator tells when a note is longer than the plan's 1,000 characters and only its beginning is taken. Earlier the end was left out without telling.
- *To Expense Calculator* no longer writes payments that have ended, such as a loan that has been paid back. Expense Calculator counted them as costs that go on. The message after the export tells how many payments were left out.

## Upgrading

Take a backup first, as before every update. Then pull the new image and restart the container, or replace the application. The database is updated by itself at the start. The new settings are optional; without them nothing changes.

Business Suite 0.20.0 uses this version. Update there the whole suite as its README tells; an older suite stays with version 0.6.

See the [changelog](https://github.com/JSP-IT/cashflow-planner/blob/main/CHANGELOG.md) for details.

## Assets

- `cashflow-planner-v0.7.0.zip` and `cashflow-planner-v0.7.0.tar.gz`: the built static site (local mode) with the license, documentation and `nginx.conf`.
- `SHA256SUMS`: checksums of the archives; check them with `sha256sum -c SHA256SUMS --ignore-missing`.
- Container image `ghcr.io/jsp-it/cashflow-planner:0.7.0` (also `:0.7`) for `linux/amd64` and `linux/arm64`, with local and server mode.
