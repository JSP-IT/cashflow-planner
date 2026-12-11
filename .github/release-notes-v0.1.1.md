Cashflow Planner 0.1.1 follows version 1.0.0 of the [JSP-IT application interoperability standard](https://github.com/JSP-IT-Solutions-Group/.github/blob/main/docs/interoperability/README.md). The README's new *Interoperability* section lists the areas the application adopts and the tests of each. Your plans and backups need nothing.

## Changes

- **Backups** carry the format version also as `formatVersion`, the name the standard uses, next to `version`. Restoring reads either, so backups of 0.1.0 restore as before, and 0.1.0 can restore the new ones.
- **Amounts and percentages** are formatted with the browser's locale data (`Intl.NumberFormat`) instead of by hand. Finnish looks the same (`1 234,50 €`). In English, negative amounts and percentages have a hyphen-minus (`-€200.00`), and crowns are shown as `kr 1,234.50`; in Finnish as `1 234,50 SEK`, `NOK` or `DKK`, which tells them apart. Input fields and CSV files are unchanged.
- **Translations**: a test checks that the Finnish and English texts have the same keys and placeholders.

## Getting started

- Docker: `docker compose up -d --build`, then open http://localhost:8080, or run `ghcr.io/jsp-it/cashflow-planner:0.1.1`.
- Static hosting: download `cashflow-planner-v0.1.1.zip`, verify it with `SHA256SUMS` and copy its contents to any web server. The included `nginx.conf` shows the recommended security headers.
- Data stays in the browser: replacing the files keeps every plan. The service worker loads the new version the next time the page is opened online.

See the [changelog](https://github.com/JSP-IT/cashflow-planner/blob/main/CHANGELOG.md) for details.

## Assets

- `cashflow-planner-v0.1.1.zip` and `cashflow-planner-v0.1.1.tar.gz`: the built static site with the license, documentation and `nginx.conf`.
- `SHA256SUMS`: checksums of the archives.
- Container image `ghcr.io/jsp-it/cashflow-planner:0.1.1` (also `:0.1`) for `linux/amd64` and `linux/arm64`.
