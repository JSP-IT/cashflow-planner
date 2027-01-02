Cashflow Planner 0.8.1 fixes the links to the other apps of Business Suite for installations whose addresses have a common beginning.

## Fixed

- The links to quotations, contracts and invoices also work when the addresses of the apps have a common beginning, such as `acme-cashflow.example.com` and `acme-contracts.example.com`. They were left out before. With other addresses, such as `cashflow.example.com`, nothing changes.

## Upgrading

Take a backup first, as before every update. Then pull the new image and restart the container, or replace the application. There are no new settings, and the data does not change.

Business Suite 0.23 gets this version with `docker compose pull && docker compose up -d`.

## Downloads

`cashflow-planner-v0.8.1.zip` is the local mode as static files for your own web server. Check it against `SHA256SUMS`. The container image is `ghcr.io/jsp-it/cashflow-planner:0.8.1` (or `:0.8`), for `linux/amd64` and `linux/arm64`.

See the [changelog](https://github.com/JSP-IT/cashflow-planner/blob/main/CHANGELOG.md) for details.
