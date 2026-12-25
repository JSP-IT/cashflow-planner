Cashflow Planner 0.5.3 shows the new apps of JSP-IT Business Suite by their names. Updating is worth it if you use the suite with JSP-StaffManager or JSP-Timesheet; otherwise it can wait.

## Changed

- The new apps of JSP-IT Business Suite are shown by their names, JSP-StaffManager and JSP-Timesheet, and not by their ids.
- Libraries: fastify 5.12.10 (the server) and lucide-react 1.94.0 (the icons).
- Development and test tools: Vite 8.4.4, Playwright 1.66.1, typescript-eslint 8.76.0 and type packages. They are not part of the application.

## Upgrading

Pull the new image and restart the container, or replace the application. No new settings and no database changes. JSP-IT Business Suite uses the image tag `:0.5`, so `docker compose pull && docker compose up -d` there brings this version.

See the [changelog](https://github.com/JSP-IT/cashflow-planner/blob/main/CHANGELOG.md) for details.

## Assets

- `cashflow-planner-v0.5.3.zip` and `cashflow-planner-v0.5.3.tar.gz`: the built static site (local mode) with the license, documentation and `nginx.conf`.
- `SHA256SUMS`: checksums of the archives; check them with `sha256sum -c SHA256SUMS --ignore-missing`.
- Container image `ghcr.io/jsp-it/cashflow-planner:0.5.3` (also `:0.5`) for `linux/amd64` and `linux/arm64`, with local and server mode.
