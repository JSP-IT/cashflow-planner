Cashflow Planner now takes part in the notifications of JSP-IT Business Suite. In server mode, editors and administrators hear on the suite's bell when the forecast cash runs short, and the app's header shows the suite's bell and the administrators' messages. Local mode is unchanged.

## Added

- **Notifications for the suite's bell** (`GET /api/suite/notifications`): editors and administrators are told when the base plan's forecast falls below the minimum balance, or below zero, from today on: a warning, or danger when the balance turns negative, with the lowest balance and a link to the forecast. It comes back as unread after someone changes the plan and the cash is still short, but not for the person who made that change. Viewers get none.
- **The suite bar** with `SUITE_URL` in server mode: a bell next to the link back to the dashboard with your number of unread notifications from the whole suite, and the suite administrators' messages under the header with "Read more" and "Dismiss". When the dashboard does not answer within 3 seconds, there is simply no bell and no message, and the app works as before. Finnish and English, light and dark, read out to screen readers.
- **`SUITE_INTERNAL_URL`**: the address at which the server reaches the dashboard, for example `http://portal:8080` inside the suite's network; `SUITE_URL` by default.
- With `SUITE_URL` the server keeps each person's access and refresh tokens with their session, encrypted, never in the browser or the logs, and deletes them at sign-out. They are used only to ask the dashboard for the bar.

## Update

Local mode: pull the new image and restart the container, or replace the static files; nothing changes.

Server mode: pull the new image and restart. The database gets one new column on start. The bell appears after each person's next sign-in. Inside JSP-IT Business Suite, set `SUITE_INTERNAL_URL` to the dashboard's internal address (the suite's compose file does this).

See the [changelog](https://github.com/JSP-IT/cashflow-planner/blob/main/CHANGELOG.md) for details.

## Assets

- `cashflow-planner-v0.3.0.zip` and `cashflow-planner-v0.3.0.tar.gz`: the built static site (local mode) with the license, documentation and `nginx.conf`.
- `SHA256SUMS`: checksums of the archives; check them with `sha256sum -c SHA256SUMS --ignore-missing`.
- Container image `ghcr.io/jsp-it/cashflow-planner:0.3.0` (also `:0.3`) for `linux/amd64` and `linux/arm64`, with local and server mode.
