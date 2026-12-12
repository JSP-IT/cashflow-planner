// Captures the README screenshots of server mode from a running copy of the application.
//   docker run -d -p 8080:8080 --read-only --tmpfs /tmp cashflow-planner   (or npx vite preview after npm run build)
//   node scripts/server-screenshots.mjs http://localhost:8080
// The page runs in local mode first to make the example company; then the browser answers the server's API itself
// (configuration, the signed-in person and the shared plan), so no single sign-on provider is needed. Uses
// playwright-core and the locally installed Microsoft Edge (set BROWSER_CHANNEL=chrome for Google Chrome).
import { chromium } from 'playwright-core';
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const base = process.argv[2] ?? 'http://localhost:4173/';
const shots = fileURLToPath(new URL('../docs/screenshots/', import.meta.url));
await mkdir(shots, { recursive: true });

const problems = [];
const desktop = { viewport: { width: 1440, height: 1000 } };
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge' });
const suiteUrl = 'https://suite.example.com';
const provider = 'JSP-IT Business Suite';

async function context(locale, colorScheme) {
  const ctx = await browser.newContext({ ...desktop, locale, colorScheme, acceptDownloads: true, serviceWorkers: 'block' });
  const page = await ctx.newPage();
  // The service worker is blocked so that the browser answers the API; the page says so in a warning.
  const expected = (text) => text.includes('Service Worker registration blocked');
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && !expected(m.text()) && problems.push(`[${locale}] console ${m.type()}: ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`[${locale}] page error: ${e.message}`));
  return { ctx, page };
}

/** The example company in a language, made by the web page in local mode and exported as a backup. */
async function examplePlan(locale, load, exportBackup) {
  const local = await context(locale, 'light');
  await local.page.goto(base);
  await local.page.getByRole('button', { name: load }).first().click();
  await local.page.waitForSelector('.stats');
  await local.page.goto(`${base}#/settings`);
  const [download] = await Promise.all([local.page.waitForEvent('download'), local.page.getByRole('button', { name: exportBackup }).click()]);
  const { settings, categories, scenarios, items, actuals } = JSON.parse(await readFile(await download.path(), 'utf8'));
  await local.ctx.close();
  return { settings, categories, scenarios, items, actuals };
}

const plans = {
  'en-GB': await examplePlan('en-GB', 'Load the example company', 'Export backup (JSON)'),
  'fi-FI': await examplePlan('fi-FI', 'Lataa esimerkkiyritys', 'Vie varmuuskopio (JSON)'),
};

/** A page whose server is played by the browser: `user` is the signed-in person, or null. */
async function serverPage(locale, colorScheme, user, { signedOut = false } = {}) {
  const plan = plans[locale];
  const { ctx, page } = await context(locale, colorScheme);
  const json = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/config', (route) => json(route, { mode: 'server', providerName: provider, suiteUrl }));
  await page.route('**/api/auth/status', (route) =>
    json(route, { user, sso: { providerName: provider }, suiteUrl, ssoAuto: !signedOut, signedOut }),
  );
  await page.route('**/api/data', (route) => json(route, plan));
  await page.route('**/api/changes', (route) => json(route, { versions: {} }));
  await page.goto(base);
  return { ctx, page };
}

async function save(page, name) {
  await page.evaluate(() => document.querySelectorAll('.toasts').forEach((e) => (e.style.display = 'none')));
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}${name}` });
  console.log('saved', name);
}

const admin = { name: 'Sanna Lehtonen', email: 'sanna@example.com', role: 'admin' };
const viewer = { name: 'Juha Nieminen', email: 'juha@example.com', role: 'viewer' };

for (const scheme of ['light', 'dark']) {
  const suffix = scheme === 'dark' ? '-dark' : '';

  const signedIn = await serverPage('en-GB', scheme, admin);
  await signedIn.page.waitForSelector('.stats');
  await save(signedIn.page, `server-overview${suffix}.png`);
  await signedIn.ctx.close();

  const reader = await serverPage('fi-FI', scheme, viewer);
  await reader.page.waitForSelector('.stats');
  await reader.page.goto(`${base}#/plan`);
  await reader.page.waitForSelector('main h1');
  await save(reader.page, `server-viewer-fi${suffix}.png`);
  await reader.ctx.close();

  const out = await serverPage('en-GB', scheme, null, { signedOut: true });
  await out.page.waitForSelector('.sign-in-card');
  await save(out.page, `server-sign-in${suffix}.png`);
  await out.ctx.close();
}

await browser.close();
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
