# Dependency license review

Cashflow Planner is released under the [MIT License](../LICENSE). Before choosing MIT, the licenses of all
dependencies that are bundled into the application were reviewed.

| License | Packages | Compatible with MIT distribution |
|---|---|---|
| MIT | 5 (react, react-dom, scheduler, and the type packages @types/react and csstype) | Yes |
| ISC | 1 (lucide-react, the icons) | Yes (permissive, MIT-equivalent) |

There are no copyleft (GPL, LGPL, AGPL, MPL) or unknown licenses among the distributed dependencies. The charts are
drawn by the application itself as SVG; no chart library is used.

**Development-only tools** are not distributed: TypeScript, Vite, Vitest, ESLint, Testing Library, fake-indexeddb
(Apache-2.0) and Playwright (Apache-2.0). The browser tests use **axe-core** (MPL-2.0) to check accessibility. MPL-2.0
is a file-level copyleft license; axe-core is only loaded into the test browser during `npm run test:e2e`, is never
bundled into the application or the release archives, and is not modified, so it places no obligations on the
distributed application.

The check is automated: `npm run licenses` (run in CI) lists every production package and fails if a license is not
on the allow list in [scripts/check-licenses.mjs](../scripts/check-licenses.mjs): MIT, MIT-0, ISC, BSD-2-Clause,
BSD-3-Clause, Zlib, Apache-2.0, 0BSD, BlueOak-1.0.0, CC0-1.0, Unlicense.

The Docker image is based on `nginxinc/nginx-unprivileged` (nginx: BSD-2-Clause; Alpine Linux packages under their
own licenses). The image only serves the static files.

The favicon and all example data were made for this project.

Last reviewed for v0.1.0.
