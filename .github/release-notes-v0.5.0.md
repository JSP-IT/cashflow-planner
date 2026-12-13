In server mode within JSP-IT Business Suite, the forecast can now show the money that other suite apps expect: sent and accepted quotations from Quotation Calculator and the recurring payments of contracts from Contract Reminder. They stay up to date by themselves, linked back to their records, and you decide what counts. Local mode is unchanged.

## Added

- **Expected payments from other apps:** list the apps in `SUITE_CASHFLOW_URLS` (for example `http://quotes:8080,http://contracts:8080`). The server asks each app's cashflow endpoint with your own access token, so you see only the records you may see in that app.
- **In the forecast,** every expected payment is a read-only line of its own, such as "From Contract Reminder: Office lease", linked to the record in its app. The scenarios change these lines like any other payment.
- **On the Plan page,** the section *From other apps* lists each app's quotations and contracts with their status, due dates and amounts. Untick *Include* to leave a record out. A sent quotation counts only after you set its *Win probability*; the forecast then counts that share of it. Accepted quotations count in full.
- **Your choices stay** when the apps answer again, and go with backups and the suite's export and import. A payment the app no longer gives disappears from the forecast.
- **When an app is down,** the other apps still show, and the payments it gave last time stay in the forecast, marked as last known, with their time. *Refresh* asks the apps at once.
- The section also tells you when you must sign in again, have no access to an app, the app's version cannot give payments yet, or its currency differs from the plan's.

## Update

Local mode: pull the new image and restart the container, or replace the static files. Your data stays as it is; the browser's database gets a new store for the choices when the new version first opens.

Server mode: pull the new image and restart. The database is migrated on start (a new record kind for the choices and a table for the apps' last answers). To use the new feature, set `SUITE_CASHFLOW_URLS`; without it nothing changes.

Quotations already imported from a Quotation Calculator file stay in the plan as they are. If you show the same quotations from Quotation Calculator directly, delete the imported ones or leave the records out, so that they are not counted twice. Likewise for an accepted quotation that has also become a contract in Contract Reminder.

See the [changelog](https://github.com/JSP-IT/cashflow-planner/blob/main/CHANGELOG.md) for details.

## Assets

- `cashflow-planner-v0.5.0.zip` and `cashflow-planner-v0.5.0.tar.gz`: the built static site (local mode) with the license, documentation and `nginx.conf`.
- `SHA256SUMS`: checksums of the archives; check them with `sha256sum -c SHA256SUMS --ignore-missing`.
- Container image `ghcr.io/jsp-it/cashflow-planner:0.5.0` (also `:0.5`) for `linux/amd64` and `linux/arm64`, with local and server mode.
