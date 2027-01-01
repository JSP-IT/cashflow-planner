Cashflow Planner 0.8.0 takes the payments recorded in Invoicing into the actual payments, each of them once. Invoicing 0.3.0 or later is needed for it.

## Added

- In server mode, the payments recorded in **Invoicing** can be taken into the actual payments (`SUITE_RECORDED_PAYMENTS_URL`). The Actuals page lists the new ones, and a person chooses what each of them is: a new actual payment, the same money as an entry that is already there, nothing, or to be decided later. An entry of the same amount within a week is suggested. Each payment can be in the plan once, also when two people save at the same time.
- The Actuals page tells when a payment of the plan has been removed in Invoicing. The entry can then be deleted or kept.
- The overview and the forecast tell when recorded payments wait for a choice.

## Changed

- The forecast counts a payment taken from Invoicing on its day also when the actual payments have been recorded only through an earlier day, because its invoice is no longer expected.

## Fixed

- The comparison tables of the Actuals page can be scrolled with the keyboard on a narrow screen.

## Upgrading

Take a backup first, as before every update. Then pull the new image and restart the container, or replace the application. The new setting `SUITE_RECORDED_PAYMENTS_URL` is optional; without it nothing changes. A backup that has payments taken from Invoicing cannot be restored in version 0.7.1 or older.

Business Suite 0.22.0 uses this version. Update there the whole suite as its README tells; an older suite stays with version 0.7.

## Downloads

`cashflow-planner-v0.8.0.zip` is the local mode as static files for your own web server. Check it against `SHA256SUMS`. The container image is `ghcr.io/jsp-it/cashflow-planner:0.8.0` (or `:0.8`), for `linux/amd64` and `linux/arm64`.

See the [changelog](https://github.com/JSP-IT/cashflow-planner/blob/main/CHANGELOG.md) for details.
