// Captures the README screenshots and the sample files from a running copy of the application.
//   npm run build && npx vite preview --port 4173
//   node scripts/screenshots.mjs http://localhost:4173
// Uses playwright-core (installed with @playwright/test) and the locally installed Microsoft Edge (set
// BROWSER_CHANNEL=chrome for Google Chrome). Every run starts from an empty browser profile and loads the example
// company through the user interface, so the dates follow the day the script runs.
import { chromium } from 'playwright-core';
import { copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const base = process.argv[2] ?? 'http://localhost:4173/';
const shots = fileURLToPath(new URL('../docs/screenshots/', import.meta.url));
const samples = fileURLToPath(new URL('../samples/', import.meta.url));
await mkdir(shots, { recursive: true });
await mkdir(samples, { recursive: true });

const problems = [];
const desktop = { viewport: { width: 1440, height: 1000 } };
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const browsers = {};
const browserFor = async (locale) => (browsers[locale] ??= await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', args: [`--lang=${locale}`] }));

async function session(locale, { device = desktop, colorScheme = 'light' } = {}) {
  const context = await (await browserFor(locale)).newContext({ ...device, locale, colorScheme, acceptDownloads: true });
  const page = await context.newPage();
  page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && problems.push(`[${locale}] console ${m.type()}: ${m.text()}`));
  page.on('pageerror', (e) => problems.push(`[${locale}] page error: ${e.message}`));
  page.on('response', (r) => r.status() >= 400 && problems.push(`[${locale}] HTTP ${r.status()} ${r.url()}`));
  await page.goto(base);
  return { context, page };
}

// Notifications would cover the screenshots. Styles are set through the DOM, because the Content-Security-Policy
// refuses inline style sheets.
const hideToasts = (page) => page.evaluate(() => document.querySelectorAll('.toasts').forEach((e) => (e.style.display = 'none')));

async function save(page, name, options = {}) {
  await hideToasts(page);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${shots}${name}`, fullPage: options.fullPage ?? false });
  console.log('saved', name);
}

async function go(page, path) {
  await page.goto(`${base}#/${path}`);
  await page.waitForSelector('main h1');
  await page.waitForTimeout(300);
}

async function loadSample(page, label) {
  await page.getByRole('button', { name: label }).first().click();
  await page.waitForSelector('.stats');
  await page.waitForTimeout(500);
}

async function downloadFrom(page, click, target) {
  const [download] = await Promise.all([page.waitForEvent('download'), click()]);
  await copyFile(await download.path(), target);
  console.log('saved', target.replace(/^.*[\\/]/, ''));
}

/** Shows the tooltip of a chart, as when the pointer or the keyboard is on a period. */
async function focusChart(page, steps) {
  const chart = page.locator('.chart-plot').first();
  await chart.focus();
  for (let i = 0; i < steps; i++) await page.keyboard.press('ArrowRight');
}

// English, light

const en = await session('en-GB');
await en.page.waitForSelector('.empty-state');
await loadSample(en.page, 'Load the example company');
await save(en.page, 'overview.png');

await go(en.page, 'plan');
await save(en.page, 'plan.png');
await en.page.getByRole('button', { name: 'Add payment' }).click();
const dialog = en.page.getByRole('dialog');
await dialog.getByLabel('Name').fill('Office cleaning');
await dialog.getByLabel('Amount (EUR)').fill('380');
await dialog.getByLabel('Repeats').selectOption('monthly');
await dialog.getByLabel('On a Saturday or Sunday').selectOption('next');
await save(en.page, 'payment-dialog.png');
await dialog.getByRole('button', { name: 'Cancel' }).click();

await en.page.getByRole('button', { name: 'From Quotation Calculator' }).click();
await en.page.getByRole('dialog').getByLabel('Export document (JSON)').setInputFiles(`${samples}quotation-calculator-export.json`);
await en.page.getByRole('dialog').getByText('Sent quotations, from the last day of validity').click();
await save(en.page, 'quotation-import.png');
await en.page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

await go(en.page, 'scenarios');
await save(en.page, 'scenarios.png');

await go(en.page, 'forecast');
await en.page.getByLabel('Scenario').selectOption({ label: 'Customers pay three weeks late' });
await en.page.waitForTimeout(300);
await focusChart(en.page, 3);
await save(en.page, 'forecast.png');
await downloadFrom(en.page, () => en.page.getByRole('button', { name: 'Export CSV' }).click(), `${samples}forecast-late-payments-en.csv`);
await en.page.getByLabel('Scenario').selectOption({ label: 'Base plan' });

await go(en.page, 'actuals');
await save(en.page, 'actuals.png');
await downloadFrom(en.page, () => en.page.getByRole('button', { name: 'Export CSV' }).click(), `${samples}actual-payments-en.csv`);

await go(en.page, 'plan');
await downloadFrom(en.page, () => en.page.getByRole('button', { name: 'Export CSV' }).click(), `${samples}planned-payments-en.csv`);
await downloadFrom(en.page, () => en.page.getByRole('button', { name: 'To Expense Calculator' }).click(), `${samples}to-expense-calculator-en.csv`);

await go(en.page, 'report');
await save(en.page, 'report.png');
await en.page.emulateMedia({ media: 'print' });
await en.page.pdf({ path: `${samples}cashflow-report-en.pdf`, format: 'A4', printBackground: true });
console.log('saved cashflow-report-en.pdf');
await en.page.emulateMedia({ media: 'screen' });

await go(en.page, 'settings');
await save(en.page, 'settings.png');
await downloadFrom(en.page, () => en.page.getByRole('button', { name: 'Export backup (JSON)' }).click(), `${samples}sample-backup.json`);
await en.context.close();

// English, dark

const dark = await session('en-GB', { colorScheme: 'dark' });
await loadSample(dark.page, 'Load the example company');
await save(dark.page, 'overview-dark.png');
await go(dark.page, 'scenarios');
await save(dark.page, 'scenarios-dark.png');
await dark.context.close();

// Finnish

const fi = await session('fi-FI');
await loadSample(fi.page, 'Lataa esimerkkiyritys');
await save(fi.page, 'overview-fi.png');
await go(fi.page, 'plan');
await downloadFrom(fi.page, () => fi.page.getByRole('button', { name: 'Vie CSV' }).click(), `${samples}planned-payments-fi.csv`);
await go(fi.page, 'report');
await fi.page.emulateMedia({ media: 'print' });
await fi.page.pdf({ path: `${samples}cashflow-report-fi.pdf`, format: 'A4', printBackground: true });
console.log('saved cashflow-report-fi.pdf');
await fi.context.close();

const fiDark = await session('fi-FI', { colorScheme: 'dark' });
await loadSample(fiDark.page, 'Lataa esimerkkiyritys');
await go(fiDark.page, 'forecast');
await save(fiDark.page, 'forecast-fi-dark.png');
await fiDark.context.close();

// Phone

const mobile = await session('en-GB', { device: phone });
await loadSample(mobile.page, 'Load the example company');
await save(mobile.page, 'mobile-overview.png');
await go(mobile.page, 'plan');
await save(mobile.page, 'mobile-plan.png');
await mobile.context.close();

for (const b of Object.values(browsers)) await b.close();
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
