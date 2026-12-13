// Captures the README screenshots of server mode from a running copy of the application.
//   docker run -d -p 8080:8080 --read-only --tmpfs /tmp cashflow-planner   (or npx vite preview after npm run build)
//   node scripts/server-screenshots.mjs http://localhost:8080
// The page runs in local mode first to make the example company; then the browser answers the server's API itself
// (configuration, the signed-in person and the shared plan), so no single sign-on provider is needed. Uses
// playwright-core and the locally installed Microsoft Edge (set BROWSER_CHANNEL=chrome for Google Chrome, or
// BROWSER_CHANNEL=chromium for Playwright's own browser). A second argument takes only the screenshots whose names
// contain it, for example `linked`.
import { chromium } from 'playwright-core';
import { mkdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const base = process.argv[2] ?? 'http://localhost:4173/';
const only = process.argv[3] ?? '';
const wanted = (name) => name.includes(only);
const shots = fileURLToPath(new URL('../docs/screenshots/', import.meta.url));
await mkdir(shots, { recursive: true });

const problems = [];
const desktop = { viewport: { width: 1440, height: 1000 } };
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'msedge' });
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
async function serverPage(locale, colorScheme, user, { signedOut = false, linked = null } = {}) {
  const plan = plans[locale];
  const { ctx, page } = await context(locale, colorScheme);
  const json = (route, body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  await page.route('**/api/config', (route) => json(route, { mode: 'server', providerName: provider, suiteUrl }));
  await page.route('**/api/auth/status', (route) =>
    json(route, { user, sso: { providerName: provider }, suiteUrl, ssoAuto: !signedOut, signedOut, linkedPayments: Boolean(linked) }),
  );
  if (linked) await page.route('**/api/linked-payments*', (route) => json(route, linked(plan.settings)));
  await page.route('**/api/data', (route) => json(route, plan));
  await page.route('**/api/changes', (route) => json(route, { versions: {} }));
  await page.goto(base);
  return { ctx, page };
}

async function save(page, name, element = null) {
  await page.evaluate(() => document.querySelectorAll('.toasts').forEach((e) => (e.style.display = 'none')));
  await page.waitForTimeout(400);
  await (element ?? page).screenshot({ path: `${shots}${name}` });
  console.log('saved', name);
}

const admin = { name: 'Sanna Lehtonen', email: 'sanna@example.com', role: 'admin' };
const viewer = { name: 'Juha Nieminen', email: 'juha@example.com', role: 'viewer' };

/** A day `months` months and `day` days into the plan, as YYYY-MM-DD. */
function planDay(settings, months, day) {
  const [y, m] = settings.openingDate.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + months, day));
  return d.toISOString().slice(0, 10);
}

/** What Quotation Calculator and Contract Reminder could answer for the example company (invented records). */
function linkedAnswer(settings) {
  const fetchedAt = new Date().toISOString();
  const quote = (id, title, counterparty, status, probability, amount, date) => ({
    id: `quote:${id}`,
    source: `quote:${id}`,
    direction: 'in',
    date,
    amount,
    vat: Math.round((amount * 255) / 1255),
    title,
    counterparty,
    status,
    probability,
    url: `https://quotes.example.com/#/quotes/${id}`,
  });
  const lease = [1, 2, 3, 4, 5, 6].map((n) => ({
    id: `contract:12:${planDay(settings, n, 1)}`,
    source: 'contract:12',
    direction: 'out',
    date: planDay(settings, n, 1),
    amount: 89_000,
    vat: 18_088,
    title: 'Storage unit lease',
    counterparty: 'Example Storage Ltd',
    status: n < 6 ? 'active' : 'ending',
    probability: null,
    url: 'https://contracts.example.com/#/contracts/12',
  }));
  return {
    range: { from: settings.openingDate, to: planDay(settings, settings.horizonMonths, 0) },
    signIn: false,
    sources: [
      {
        app: 'quotation-calculator',
        name: 'Quotation Calculator',
        state: 'ok',
        currency: settings.currency,
        fetchedAt,
        stale: false,
        items: [
          quote(41, 'Office refurbishment', 'Example Offices Ltd', 'accepted', 100, 3_137_500, planDay(settings, 1, 18)),
          quote(44, 'Bathroom renovation', 'Example Homes Ltd', 'sent', null, 1_240_000, planDay(settings, 2, 9)),
          quote(46, 'Facade repair', 'Northbay Properties', 'sent', null, 2_480_000, planDay(settings, 3, 2)),
        ],
      },
      { app: 'contract-reminder', name: 'Contract Reminder', state: 'ok', currency: settings.currency, fetchedAt, stale: false, items: lease },
    ],
  };
}

for (const scheme of ['light', 'dark']) {
  const suffix = scheme === 'dark' ? '-dark' : '';

  if (wanted(`server-overview${suffix}.png`)) {
    const signedIn = await serverPage('en-GB', scheme, admin);
    await signedIn.page.waitForSelector('.stats');
    await save(signedIn.page, `server-overview${suffix}.png`);
    await signedIn.ctx.close();
  }

  if (wanted(`server-viewer-fi${suffix}.png`)) {
    const reader = await serverPage('fi-FI', scheme, viewer);
    await reader.page.waitForSelector('.stats');
    await reader.page.goto(`${base}#/plan`);
    await reader.page.waitForSelector('main h1');
    await save(reader.page, `server-viewer-fi${suffix}.png`);
    await reader.ctx.close();
  }

  if (wanted(`server-sign-in${suffix}.png`)) {
    const out = await serverPage('en-GB', scheme, null, { signedOut: true });
    await out.page.waitForSelector('.sign-in-card');
    await save(out.page, `server-sign-in${suffix}.png`);
    await out.ctx.close();
  }

  if (wanted(`server-linked${suffix}.png`)) {
    const linked = await serverPage('en-GB', scheme, admin, { linked: linkedAnswer });
    await linked.page.goto(`${base}#/plan`);
    const section = linked.page.locator('.linked-payments');
    await section.getByRole('row', { name: /Bathroom renovation/ }).waitFor();
    await section.getByRole('row', { name: /Bathroom renovation/ }).getByLabel('Win probability').fill('60');
    await section.getByRole('row', { name: /Bathroom renovation/ }).getByLabel('Win probability').press('Enter');
    await section.getByText(/counted$/).first().waitFor();
    await save(linked.page, `server-linked${suffix}.png`, section);
    await linked.ctx.close();
  }
}

await browser.close();
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
