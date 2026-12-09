First release of Cashflow Planner: plan the cash flow of a small business in the browser, see the balance day by day and get a warning before it runs out. There is no server, account or external service; your data stays in your own browser, and the application also works offline.

## Highlights

- **Plan income and payments:** one-off or repeating every n weeks, months or years, with end dates, a number of payments and a weekend rule. Payments on the 31st fall on the last day of shorter months.
- **Monthly and weekly forecasts** from your opening balance, with the lowest end-of-day balance of every period, so a shortage in the middle of a month is not hidden.
- **Negative cash warnings:** the first day the balance turns negative or falls below the minimum you want to keep.
- **Scenarios:** customers paying late, lower sales or a new investment, compared side by side in one chart and a table.
- **Actual vs forecast:** record actual payments or import a bank statement saved as CSV, compare them with the plan and let the forecast continue from the actual figures.
- **Interactive, accessible charts** with keyboard navigation and a table view, and a summary dashboard.
- **Printable report**, also saved as PDF through the browser's print dialog.
- **CSV import and export** of planned and actual payments and the forecast, with every row checked before anything is imported.
- **Quotation Calculator and Expense Calculator:** accepted quotations become expected income, fixed expenses become recurring payments, and recurring payments go back to Expense Calculator, through documented file formats.
- **JSON backups**, validated completely before restoring.
- **Exact arithmetic** in whole cents with one documented rounding rule: the same plan always gives the same forecast.
- **Finnish and English**, light and dark, desktop and mobile, with an example company to get started.

## Security

- No server, accounts, telemetry or external services; data is stored only in the browser's IndexedDB.
- Strict Content-Security-Policy in the Docker image and the example web server configurations; no raw HTML anywhere.
- CSV and backup files are validated field by field, and CSV exports are protected against formula injection.

## Getting started

- Docker: `docker compose up -d --build`, then open http://localhost:8080, or run `ghcr.io/jsp-it/cashflow-planner:0.1.0`.
- Static hosting: download `cashflow-planner-v0.1.0.zip`, verify it with `SHA256SUMS` and copy its contents to any web server. The included `nginx.conf` shows the recommended security headers.
- Choose **Load the example company** on the first start to see a finished plan.

## Assets

- `cashflow-planner-v0.1.0.zip` and `cashflow-planner-v0.1.0.tar.gz`: the built static site with the license, documentation and `nginx.conf`.
- `SHA256SUMS`: checksums of the archives.
- Container image `ghcr.io/jsp-it/cashflow-planner:0.1.0` (also `:0.1`) for `linux/amd64` and `linux/arm64`.
