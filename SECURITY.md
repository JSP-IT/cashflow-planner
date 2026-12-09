# Security policy

## Reporting a vulnerability

Please **do not open a public issue** for security problems. Report them privately through GitHub's
[private vulnerability reporting](https://github.com/JSP-IT/cashflow-planner/security/advisories/new) for this
repository. Include the affected version, a description and, if possible, steps to reproduce.

We aim to acknowledge reports within 5 business days and will agree on a fix and disclosure timeline with you.

## Supported versions

| Version | Supported |
| --- | --- |
| 0.1.x | Yes |

## Scope

Of particular interest: cross-site scripting through payment names, notes, CSV files, backups or imported
Quotation Calculator and Expense Calculator files; formula injection through CSV exports; files that make the
application hang or crash the browser tab; and anything that sends data off the device.

## How the application handles your data

- **No server, no accounts, no external services.** The application is a static web page. The plan, payments,
  scenarios and settings are stored only in the browser's IndexedDB on the user's device. The application makes no
  network requests apart from loading its own files; there is no telemetry and no analytics.
- **Offline copy:** a service worker stores the application's own files (not your data) in the browser's cache, so
  that the application opens without a network connection. It only handles requests to the site itself.
- **Output:** all text is rendered through React, which escapes it, and the charts are SVG drawn by the application.
  ESLint refuses raw HTML in the source. A strict Content-Security-Policy (in [nginx.conf](nginx.conf), the Docker
  image and the preview server) allows scripts, styles, fonts, workers and the manifest only from the site itself,
  images only from the site and `data:` or `blob:` URLs, no plugins, no framing and no form submissions.
- **CSV import:** files are limited to 2 MB and 5,000 rows; every field is checked for length, amounts, dates and
  enumerations, and control characters are removed. Nothing is imported before the user confirms. **CSV export**
  prefixes cells that start with `=`, `+`, `-`, `@`, tab or carriage return with an apostrophe so that spreadsheet
  programs do not run them as formulas (plain negative numbers are left as they are).
- **Quotation Calculator files:** the export document is read as data only, limited to 64 MB, and every field that is
  used is validated; amounts must be decimal strings. **Expense Calculator files** go through the same checks as
  other CSV files.
- **Backups:** a backup is validated completely before it replaces anything: types, lengths, ranges, identifiers,
  dates, enumerations and references. Unknown fields are dropped. The data is then written in one IndexedDB
  transaction.

## Deployment recommendations

- Serve the application over HTTPS with the headers from [nginx.conf](nginx.conf), in particular the
  Content-Security-Policy.
- Do not add analytics or other third-party scripts: they would be able to read the plan in the browser.
- Browser data is not encrypted by the application. On shared computers, use a separate browser profile, and
  remember that anyone who can use the browser profile can read the plan.

## Known limitations

- Data lives in one browser on one device. Clearing site data deletes it; users should export backups regularly.
- Backups and CSV files are plain files and are not encrypted.
- The printed report and PDF come from the browser's print function; PDFs are as accessible as the browser makes
  them.
