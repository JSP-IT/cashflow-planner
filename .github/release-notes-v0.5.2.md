Cashflow Planner 0.5.2 updates libraries; no visible changes. Updating is optional and can wait for the next release.

## Changed

- lucide-react 1.91.0 (the icons).
- Development and test tools: Playwright 1.66.0, ESLint 10.17.0, jsdom 31.3.0, Testing Library user-event 14.6.15 and the Node.js types. They are not part of the application.

## Update

Pull the new image and restart the container, or replace the static files. No new settings and no database changes. Local mode is unchanged.

See the [changelog](https://github.com/JSP-IT/cashflow-planner/blob/main/CHANGELOG.md) for details.

## Assets

- `cashflow-planner-v0.5.2.zip` and `cashflow-planner-v0.5.2.tar.gz`: the built static site (local mode) with the license, documentation and `nginx.conf`.
- `SHA256SUMS`: checksums of the archives; check them with `sha256sum -c SHA256SUMS --ignore-missing`.
- Container image `ghcr.io/jsp-it/cashflow-planner:0.5.2` (also `:0.5`) for `linux/amd64` and `linux/arm64`, with local and server mode.
