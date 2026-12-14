In JSP-IT Business Suite, the Finnish example data now shows the Cashflow Planner categories in Finnish.

## Fixed

- **The suite's example data in one language:** when the plan had been started in another language (for example by English example data or an English-speaking person), the Finnish example data kept the English default categories and base plan, so the suite dashboard showed Finnish payments as "5 200,00 € · Taxes and VAT". Adding the example data now gives the default categories and the base plan the names of the example's language ("Verot ja ALV", "Perussuunnitelma") while they still have the default names of another language. Categories the organisation has renamed are left as they are, and the renaming is not shown as anyone's change in the dashboard's feed.

## Update

Pull the new image and restart the container, or replace the static files. No new settings and no database changes. Local mode is unchanged.

See the [changelog](https://github.com/JSP-IT/cashflow-planner/blob/main/CHANGELOG.md) for details.

## Assets

- `cashflow-planner-v0.5.1.zip` and `cashflow-planner-v0.5.1.tar.gz`: the built static site (local mode) with the license, documentation and `nginx.conf`.
- `SHA256SUMS`: checksums of the archives; check them with `sha256sum -c SHA256SUMS --ignore-missing`.
- Container image `ghcr.io/jsp-it/cashflow-planner:0.5.1` (also `:0.5`) for `linux/amd64` and `linux/arm64`, with local and server mode.
