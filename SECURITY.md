# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Report them privately through GitHub's
[private vulnerability reporting](https://github.com/JSP-IT/cashflow-planner/security/advisories/new) for this
repository. Include the affected version, a description and, if possible, steps to reproduce.

We aim to acknowledge reports within 5 business days and will agree on a fix and disclosure timeline with you.

## Supported versions

| Version | Supported |
| --- | --- |
| 0.5.x | Yes |
| 0.4.x | No |
| 0.3.x | No |
| 0.2.x | No |
| 0.1.x | No |

## Scope

Of particular interest: cross-site scripting through payment names, notes, CSV files, backups or imported
Quotation Calculator and Expense Calculator files; formula injection through CSV exports; files that make the
application hang or crash the browser tab; anything that sends data off the device in local mode; and in server mode,
ways around sign-in, sessions or roles, cross-site request forgery, and data that the server stores without
validating it.

## How the application handles your data

- **Local mode (the default): no server, no accounts, no external services.** The application is a static web page.
  The plan, payments, scenarios and settings are stored only in the browser's IndexedDB on the user's device. The
  application makes no network requests apart from loading its own files and asking the site's `api/config` once at
  start whether it runs in server mode (on a static host that is a file of the build, which says local mode); there is no telemetry and no analytics.
- **Server mode (optional):** the plan is stored on the organisation's own server in SQLite and shared by everyone
  who may sign in. It is sent only between the browser and that server; the server talks only to the configured
  single sign-on provider and, with `SUITE_URL`, to the Business Suite dashboard for the suite bar (the
  person's number of unread notifications and the administrators' messages), and with `SUITE_CASHFLOW_URLS` to the
  cashflow endpoints of the listed suite apps (their expected payments, for the forecast). Nothing of the plan is sent
  there apart from the range of days asked.
  - Sign-in only through OpenID Connect (authorization code flow with PKCE, `state` and `nonce`); ID tokens are
    checked for their signature, issuer, audience, expiry and nonce. There are no passwords in the app.
  - Sessions use a random 256-bit token in an `HttpOnly`, `SameSite=Strict` cookie (`Secure` by default in the
    image). Only the token's SHA-256 hash is stored. Sessions expire after inactivity and after a maximum age, and
    signing out also ends the session at the provider.
  - Every change needs the `X-Requested-With: cashflow-planner` header, which browsers cannot send cross-site
    without CORS (not enabled), on top of the `SameSite=Strict` cookie.
  - Roles (`viewer`, `editor`, `admin`) come from the provider and are checked by the server on every request; a
    person without a role gets no access. The suite endpoints (summary, feed, agenda, notifications, demo data, export and import)
    accept only signed access tokens whose audience includes the app's client, as a bearer token in the
    `Authorization` header, which browsers never add by themselves; demo data, export and import need the `admin`
    role. Demo users have `.invalid` email addresses, no single sign-on subject and are deactivated, so nobody can
    sign in as them or be linked to them.
  - With `SUITE_URL`, `SUITE_CASHFLOW_URLS` or `SUITE_RECORDED_PAYMENTS_URL`, the person's access and refresh tokens from the provider are kept with
    their session for the calls to the dashboard and the other apps, encrypted (AES-256-GCM) with a key derived from
    the session token, which is not stored; they never reach the browser or the logs, are refreshed on the server and
    are deleted at sign-out. The
    dashboard's answer is checked and its texts are shown as plain text; the bell links only under `SUITE_URL`, and
    a message's link only to `http` or `https` addresses.
  - The other apps' cashflow answers are untrusted: every field is checked and anything that does not fit is dropped,
    answers are read up to 4 MB and 5 seconds, texts are shown as plain text, and a record's link is kept only when it
    points to that app's own address. Each person's calls use their own token, so they get only what they may see in
    the app; the last answer is kept per person (not shared with the other people of the plan) and deleted with the
    person or when the app is no longer configured. The payments recorded in Invoicing are checked in the same way and kept
    only in memory, for 5 minutes; only editors and administrators can ask for them, and nothing of them goes into the shared
    plan before one of them chooses so.
  - Starting single sign-on and its callback (120 requests a minute), each suite endpoint and the two suite bar
    routes (600 a minute) and the other apps' payments (300 a minute) are
    rate-limited per client address and answer 429 with `Retry-After` beyond that, so a flood cannot tie up the
    server or the provider. Behind a reverse proxy everyone shares the proxy's address, so the limits are sized for a
    whole organisation.
  - The suite export holds the shared plan and each user's email address, name and whether they are active, never
    their provider subject, role, sessions or tokens. An import is validated completely with the backup restore's
    code before anything is written, and runs in one transaction; it is refused when the app already has its own
    payments or scenarios. Users it creates have no sign-in and the lowest role until single sign-on links them by
    their verified email address.
  - Every change is validated with the same code as backup restores (types, lengths, identifiers, dates, ranges,
    enumerations) and checked against the stored versions and references in one transaction before it is stored;
    request bodies are size-limited. SQL uses bound parameters only. The database file is created with `0600`
    permissions.
  - The personal settings (language, scenario in use, periods) stay in the browser's `localStorage`.
- **Isolated mode (from version 0.6.0):** with `ISOLATED_MODE=true` the server makes no outbound connections. It serves
  local mode only; together with `OIDC_ISSUER`, or with any other value than `true` or `false`, it refuses to start.
- **Offline copy:** a service worker stores the application's own files (not your data) in the browser's cache, so
  that the application opens without a network connection. It only handles requests to the site itself, and never
  the API or sign-in requests of server mode.
- **Output:** all text is rendered through React, which escapes it, and the charts are SVG drawn by the application.
  ESLint refuses raw HTML in the source. A strict Content-Security-Policy (in [nginx.conf](nginx.conf), sent by the
  server of the Docker image and by the preview server, and written in `index.html`) allows scripts, styles, fonts, workers and the manifest only from the site itself,
  images only from the site and `data:` or `blob:` URLs, no plugins, no framing and no form submissions.
- **CSV import:** files are limited to 2 MB and 5,000 rows; every field is checked for length, amounts, dates and
  enumerations, and control characters are removed. Nothing is imported before the user confirms. **CSV export**
  prefixes cells that start with `=`, `+`, `-`, `@`, tab or carriage return with an apostrophe so that spreadsheet
  programs do not run them as formulas (plain negative numbers are left as they are).
- **Quotation Calculator files:** the export document is read as data only, limited to 64 MB, and every field that is
  used is validated; amounts must be decimal strings. **Expense Calculator files** go through the same checks as
  other CSV files.
- **Backups:** a backup is validated completely before it replaces anything: types, lengths, ranges, identifiers,
  dates, enumerations and references. Unknown fields are dropped. The data is then written in one transaction
  (IndexedDB in local mode, SQLite in server mode, where only administrators may restore).

## Deployment recommendations

- Serve the application over HTTPS with the headers from [nginx.conf](nginx.conf), in particular the
  Content-Security-Policy. From version 0.6.0 `index.html` carries the same policy for hosts that send no headers, except
  `frame-ancestors`, which works only as a header.
- Do not add analytics or other third-party scripts: they would be able to read the plan in the browser.
- In server mode, serve the app over HTTPS through a reverse proxy, keep `COOKIE_SECURE` on, keep the client secret
  in a file (`OIDC_CLIENT_SECRET_FILE`) rather than in the environment where possible, keep the `/data` volume on an
  encrypted disk and back it up, and give people the least privileged role they need.
- Browser data is not encrypted by the application. On shared computers, use a separate browser profile, and
  remember that anyone who can use the browser profile can read the plan.

## Known limitations

- In local mode data lives in one browser on one device. Clearing site data deletes it; users should export backups
  regularly.
- In server mode a change is stored only when it is based on the latest version of what it changes: otherwise it is
  refused and the person sees the latest plan, so that change is lost and must be made again.
- Backups and CSV files are plain files and are not encrypted.
- The printed report and PDF come from the browser's print function; PDFs are as accessible as the browser makes
  them.
