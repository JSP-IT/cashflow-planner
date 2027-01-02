# Instructions for Copilot and other AI agents

Cashflow Planner is a browser application that forecasts the cash balance of a small business day by day. React with Vite in
`src/`, and an optional server in `server/` (Fastify, `node:sqlite`) that shares `src/domain`, `src/io` and `src/forecast`. All of it
is TypeScript.

## Build and test

```bash
npm ci
npm run lint
npm run typecheck
npm test               # client and server; one file: npx vitest run test/forecast.test.ts
npm run build
npm run test:e2e       # Chromium (once: npx playwright install chromium)
npm run licenses       # licences of the production dependencies
```

[CONTRIBUTING.md](../CONTRIBUTING.md) has the rest. CI runs the same steps, `npm audit` and Docker smoke tests of both modes.

## Rules that stay

- **Works alone.** Cashflow Planner must work fully without a server, Business Suite or any other application.
  Every integration is optional, off until it is set, and hidden when it is off.
- **Operating modes.** Local (the default), Offline (local mode after the first visit), Server and Suite-integrated are
  supported; Isolated only as local mode. Do not add a sync engine, offline use of server mode, password sign-in, bank
  connections or a command-line tool without a decision of the maintainers in an issue. Local mode must keep working unchanged.
- **Local mode is a guarantee.** The page loads its own files, asks `api/config` for its mode and connects to nothing else.
  `e2e/local-mode.spec.ts` records every request. In the browser only `src/session.tsx`, `src/linked.tsx`,
  `src/storage/remote.ts` and `src/components/SuiteBar.tsx` call the server, and only the app's own.
- **Several organizations.** With `ORGANIZATIONS_PATH` one process has an application of its own for every organization
  (`server/src/organizations.ts`). So nothing of an organization may be kept in a variable of a module or read from
  `process.env` outside `index.ts`: it goes through `Config`, and `startApp` in `server/src/start.ts` closes everything it
  opens. A new setting goes into `hosting` in `start.ts`.
- **Outbound connections: one gate.** `isolation()` in `server/src/config.ts` refuses `ISOLATED_MODE=true` together with
  `OIDC_ISSUER`, and `server/src/app.ts` creates the sign-in client and
  `services/suite-calls.ts` (every call to another app goes through it) only in server mode. A new
  client is created in the same place, its setting goes into `OUTBOUND` in `config.ts`, and
  `server/test/isolated.test.ts` covers it. Nothing connects out in local mode.
- **Content-Security-Policy.** `connect-src 'self'`, no inline scripts or styles. The policy is written in `nginx.conf`,
  `server/src/app.ts`, `index.html` and the README and `vite.config.ts`; `server/test/policy.test.ts` refuses a difference.
- **Data.** The app owns planned and actual payments, scenarios, categories, balances and plan settings. No shared database
  and no two-way synchronization: quotations belong to Quotation Calculator and contracts to Contract Reminder. Their payments
  are read-only lines, kept apart from the plan; only the choices about them belong to it.
- **Between applications.** The planner only reads from other apps, with the signed-in person's own token. If it ever sends
  something, that goes one way, by a person's action, with a stable id and an `Idempotency-Key`.
- **Nothing else goes out.** No telemetry, analytics, update checks, CDNs or web fonts. No secrets, tokens or personal
  data in the log.
- **Sign-in and input.** Never weaken single sign-on. The server checks the role on every request and validates every change
  with the same code as a backup import (`src/io/backup.ts`).
- **Money and forecast.** Amounts are whole cents (`src/domain/money.ts`), never floating-point numbers. `src/forecast` holds
  pure functions: no React, storage or clock. File formats follow `docs/csv-format.md` and `docs/integrations.md`.
- **Do not promise.** The README and the texts tell only what the code does; no integration is mentioned before it exists.
- **Dependencies and stored data.** No new dependency when plain code does it. Never edit a released migration.
- **User interface.** Every text is in both `src/i18n/en.ts` and `fi.ts`. Keep it usable with a keyboard and a screen
  reader, and check the light and the dark theme.

## In the same change

- Tests, and a line under *Unreleased* in `CHANGELOG.md` for the people who use the app.
- The README's *Operating Modes and Deployment Options* and *Integrations with other JSP-IT applications* when a mode, a
  setting or an integration changes.
- The suite's compatibility table and registry (`internal/modules` in
  [jsp-business-suite](https://github.com/JSP-IT/jsp-business-suite)), in a pull request there.

Commit messages are plain English sentences in the imperative, **without** `Co-authored-by` or AI attribution lines.

Common rules of the suite's applications: [new app checklist](https://github.com/JSP-IT/jsp-business-suite/blob/main/docs/new-app-checklist.md), [operating modes](https://github.com/JSP-IT/jsp-business-suite/blob/main/docs/operating-modes.md),
[data ownership](https://github.com/JSP-IT/jsp-business-suite/blob/main/docs/data-ownership.md), [integration contract](https://github.com/JSP-IT/jsp-business-suite/blob/main/docs/integration.md).
