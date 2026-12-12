# Dependency license review

Cashflow Planner is released under the [MIT License](../LICENSE). Before choosing MIT, the licenses of all
dependencies that are bundled into the application were reviewed.

## Web application

| License | Packages | Compatible with MIT distribution |
|---|---|---|
| MIT | 5 (react, react-dom, scheduler, and the type packages @types/react and csstype) | Yes |
| ISC | 1 (lucide-react, the icons) | Yes (permissive, MIT-equivalent) |

The charts are drawn by the application itself as SVG; no chart library is used.

## Server (container image, version 0.2.0 and later)

The optional server is distributed in the container image together with its runtime dependencies. They were
reviewed for v0.2.0:

| License | Packages | Compatible with MIT distribution |
|---|---|---|
| MIT | Fastify 5 and its parts (fastify, @fastify/static, @fastify/rate-limit, toad-cache, @fastify/send, find-my-way, avvio, fast-json-stringify, ajv, pino and others), openid-client, oauth4webapi, jose, zod | Yes |
| BSD-3-Clause | fast-uri, light-my-request, secure-json-parse and others | Yes (permissive; keep the notices) |
| ISC | fastq, inherits, setprototypeof, split2, semver and others | Yes (permissive, MIT-equivalent) |
| BlueOak-1.0.0 | glob, minimatch, path-scurry, lru-cache, minipass and others (used by @fastify/static) | Yes (permissive) |

The database is SQLite through Node.js's built-in `node:sqlite` module (SQLite is in the public domain), so the
image contains no native add-ons. Together with the web application, `npm run licenses` counts 88 production
packages for v0.2.0: 70 MIT, 6 BSD-3-Clause, 6 ISC and 6 BlueOak-1.0.0.

There are no copyleft (GPL, LGPL, AGPL, MPL) or unknown licenses among the distributed dependencies.

**Development-only tools** are not distributed: TypeScript, Vite, Vitest, ESLint, Testing Library, fake-indexeddb
(Apache-2.0) and Playwright (Apache-2.0). The browser tests use **axe-core** (MPL-2.0) to check accessibility. MPL-2.0
is a file-level copyleft license; axe-core is only loaded into the test browser during `npm run test:e2e`, is never
bundled into the application or the release archives, and is not modified, so it places no obligations on the
distributed application.

The check is automated: `npm run licenses` (run in CI) lists every production package and fails if a license is not
on the allow list in [scripts/check-licenses.mjs](../scripts/check-licenses.mjs): MIT, MIT-0, ISC, BSD-2-Clause,
BSD-3-Clause, Zlib, Apache-2.0, 0BSD, BlueOak-1.0.0, CC0-1.0, Unlicense.

The Docker image is based on `node:24-alpine` (Node.js: MIT; Alpine Linux packages under their own licenses). Until
v0.1.1 it was based on `nginxinc/nginx-unprivileged` and only served the static files; the release archives are
still static files for any web server, with [nginx.conf](../nginx.conf) as an example.

The favicon and all example data were made for this project.

Last reviewed for v0.2.0.
