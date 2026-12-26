# Contributing

Thank you for helping to improve Cashflow Planner. Bug reports, translations, documentation and code are all
welcome.

## Reporting issues

- Search the existing issues first.
- For bugs, describe what you did, what you expected and what happened, and include the version, browser and
  operating system. If a forecast looks wrong, a backup that shows it helps most; remove real names and figures
  first. If a CSV file or backup does not import, attach a small file that shows the problem, with any real customer
  or bank data removed.
- Report security problems privately as described in [SECURITY.md](SECURITY.md), not in public issues.

## Development setup

Requirements: Node.js 24 or later and npm.

```bash
npm ci
npm run dev    # http://localhost:5173
```

## Before you open a pull request

```bash
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium   # once
npm run test:e2e
```

`npm run typecheck` and `npm test` also check the server workspace (`server/`), whose tests use a stand-in OpenID
Connect provider and need no network. CI runs the same steps, plus a dependency licence check, `npm audit`, a check
that the build has no inline scripts or styles and that the offline copy lists every file, and Docker smoke tests of
local and server mode.

The lasting rules of the application, for people and AI agents alike, are in
[.github/copilot-instructions.md](.github/copilot-instructions.md); [AGENTS.md](AGENTS.md) points there.

## Guidelines

- **Small, focused pull requests** with a clear description of the change and why it is needed.
- **Tests:** add or update tests with every behaviour change. Forecast, recurrence, rounding, CSV, integration and
  backup changes need unit tests in `test/`; user interface changes need a test in `test/app.test.tsx` when they
  change a workflow, and `e2e/` covers what only a real browser can show (offline use, printing, accessibility, and
  that local mode connects nowhere).
- **Money:** amounts are integers in cents. Never use floating-point arithmetic for money; use the functions in
  `src/domain/money.ts`. Any new rounding must be documented in [docs/calculations.md](docs/calculations.md).
- **Forecast logic** stays in `src/forecast` as pure functions: no React, no storage, no clock. ESLint keeps React and the storage out of it.
- **Data model:** a change to stored data needs a backup format version, a migration in `src/storage/db.ts`,
  validation in `src/io/backup.ts` and an update of [docs/backup-format.md](docs/backup-format.md).
- **File contracts:** a change to the CSV formats or the Quotation Calculator and Expense Calculator contracts must
  be reflected in [docs/csv-format.md](docs/csv-format.md) or [docs/integrations.md](docs/integrations.md) and noted
  in the changelog.
- **Security:** never insert raw HTML (ESLint refuses `dangerouslySetInnerHTML` and `innerHTML`), never add inline
  scripts or styles (the Content-Security-Policy refuses them), change the policy in every place where it is written (a
  test compares them), and do not add network requests: the application
  must work without any server or external service.
- **Translations:** every text is in `src/i18n/en.ts` and `src/i18n/fi.ts`; TypeScript checks that both have the
  same keys.
- **Accessibility:** controls need visible labels or `aria-label`s, keyboard access and visible focus; charts need a
  text alternative and a table view. Colours come from the CSS variables in `src/styles.css` and must pass WCAG AA in
  light and dark (the browser tests check this with axe-core).
- **Dependencies:** only add a dependency when it is clearly needed. Its licence must be on the allow list in
  `scripts/check-licenses.mjs`.
- **Screenshots:** when the user interface changes visibly, update them with `scripts/screenshots.mjs` (and
  `scripts/server-screenshots.mjs` for server mode). One run takes the English images and their Finnish twins in
  `docs/screenshots/fi/` (same file names, same example company). `SCREENSHOT_DATE` takes them as on a given day.

## Commit messages

Use the imperative mood and explain why, for example "Keep payments on the 31st in shorter months".

## License

By contributing you agree that your contributions are licensed under the [MIT License](LICENSE).
