Cashflow Planner can now run as a shared app for a whole organisation and as part of JSP-IT Business Suite. The new, optional server mode signs people in with single sign-on and keeps one plan on your server; without any settings the app is the same browser-only app as before.

## Added

- **Server mode**, switched on with `OIDC_ISSUER`: sign-in through OpenID Connect (for example the Keycloak of JSP-IT Business Suite), and the plan (settings, categories, scenarios, planned and actual payments) stored on the server in SQLite and shared by everyone who may use the app. There is no password sign-in.
- **Roles** from the provider: `viewer` (read only, may export), `editor` (payments, scenarios, categories, imports and plan settings) and `admin` (also restoring a backup that replaces the plan, the example company and deleting all data). People without a role get no access.
- **Personal settings stay in your browser:** the language, the scenario in use and the weekly or monthly periods. Everything else is shared.
- **Working together:** every change is sent with the versions it is based on. When someone else changed the plan in between, the change is refused and the latest plan is shown with a note. The plan reloads when you come back to the tab, a change that cannot reach the server is sent again in order, and an ended session offers to sign in again.
- **JSP-IT Business Suite:** cash today, the lowest balance ahead and the payments and income of the next 7 days on the dashboard; the day's payments, balance warnings and changes to the plan in the "Today" feed; payments, income and balance warnings in the suite's calendars; the example company as removable example data; and export and import (`cashflow-planner-suite-export`, version 1) for moving the plan to another installation.
- **Rate limits** on single sign-on and on the JSP-IT Business Suite endpoints, sized for a whole organisation behind one reverse proxy; too many requests get 429 with `Retry-After`.
- **From a browser to the server:** export a backup in local mode and restore it in server mode as an administrator.

## Changed

- The container image runs a small Node.js 24 server instead of nginx: unprivileged, works with a read-only root filesystem, with a health check at `/healthz` and the same security headers. Without settings it runs in local mode and stores nothing, so existing deployments keep working unchanged.
- The web page asks `api/config`, relative to the page, once at start to learn the mode. The build has a file there that says local mode, so the static site archives below still work on any static host, also in a sub-folder, in local mode and without a failed request in the browser's console.

## Update

Local mode: pull the new image and restart the container, or replace the static files; plans in the browser are kept. JSP-IT Business Suite 0.8.0 moves to this version with server mode and single sign-on set up.

Server mode: see "Server mode" in the README for the settings, the provider registration and a compose example. Give the container a volume at `/data` for the database.

See the [changelog](https://github.com/JSP-IT/cashflow-planner/blob/main/CHANGELOG.md) for details.

## Assets

- `cashflow-planner-v0.2.0.zip` and `cashflow-planner-v0.2.0.tar.gz`: the built static site (local mode) with the license, documentation and `nginx.conf`.
- `SHA256SUMS`: checksums of the archives; check them with `sha256sum -c SHA256SUMS --ignore-missing`.
- Container image `ghcr.io/jsp-it/cashflow-planner:0.2.0` (also `:0.2`) for `linux/amd64` and `linux/arm64`, with local and server mode.
