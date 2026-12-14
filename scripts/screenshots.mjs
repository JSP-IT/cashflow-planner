// Captures the README screenshots and the sample files from a running copy of the application.
//   npm run build && npx vite preview --port 4173
//   node scripts/screenshots.mjs http://localhost:4173
// Uses playwright-core (installed with @playwright/test) and the locally installed Microsoft Edge (set
// BROWSER_CHANNEL=chrome for Google Chrome). Every run starts from an empty browser profile and loads the example
// company through the user interface, so the dates follow the day the script runs; set SCREENSHOT_DATE (for example
// 2026-12-09) to take them as on that day instead.
// One run takes both languages: every English image also gets a Finnish twin with the same file name in
// docs/screenshots/fi/, with the same example company, steps and views in Finnish. Images named -fi are Finnish only.
// Only the English run writes the English sample files.
import { chromium } from 'playwright-core';
import { copyFile, mkdir } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

const base = process.argv[2] ?? 'http://localhost:4173/';
const shots = fileURLToPath(new URL('../docs/screenshots/', import.meta.url));
const samples = fileURLToPath(new URL('../samples/', import.meta.url));
await mkdir(`${shots}fi`, { recursive: true });
await mkdir(samples, { recursive: true });

const problems = [];
const desktop = { viewport: { width: 1440, height: 1000 } };
const phone = { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true };
const fixedTime = process.env.SCREENSHOT_DATE ? new Date(`${process.env.SCREENSHOT_DATE}T10:00:00`) : null;
const browsers = {};
const browserFor = async (locale) => (browsers[locale] ??= await chromium.launch({ channel: process.env.BROWSER_CHANNEL ?? 'msedge', args: [`--lang=${locale}`] }));

async function session(locale, { device = desktop, colorScheme = 'light' } = {}) {
  const context = await (await browserFor(locale)).newContext({ ...device, locale, colorScheme, acceptDownloads: true });
  const page = await context.newPage();
  if (fixedTime) await page.clock.setFixedTime(fixedTime);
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

/** The user interface texts the script uses, and where each language's images go. */
const LANGUAGES = {
  en: {
    locale: 'en-GB',
    dir: '',
    load: 'Load the example company',
    addPayment: 'Add payment',
    name: 'Name',
    amount: 'Amount (EUR)',
    repeats: 'Repeats',
    weekend: 'On a Saturday or Sunday',
    cancel: 'Cancel',
    newPayment: 'Office cleaning',
    fromQuotation: 'From Quotation Calculator',
    quotationFile: 'Export document (JSON)',
    quotationSample: 'quotation-calculator-export.json',
    quotationSent: 'Sent quotations, from the last day of validity',
    scenario: 'Scenario',
    lateScenario: 'Customers pay three weeks late',
    basePlan: 'Base plan',
  },
  fi: {
    locale: 'fi-FI',
    dir: 'fi/',
    load: 'Lataa esimerkkiyritys',
    addPayment: 'Lisää meno',
    name: 'Nimi',
    amount: 'Summa (EUR)',
    repeats: 'Toistuu',
    weekend: 'Kun päivä on lauantai tai sunnuntai',
    cancel: 'Peruuta',
    newPayment: 'Toimiston siivous',
    fromQuotation: 'Tarjouslaskurista',
    quotationFile: 'Vientiasiakirja (JSON)',
    quotationSample: 'quotation-calculator-export-fi.json',
    quotationSent: 'Lähetetyt tarjoukset voimassaolon viimeisestä päivästä',
    scenario: 'Skenaario',
    lateScenario: 'Asiakkaat maksavat kolme viikkoa myöhässä',
    basePlan: 'Perussuunnitelma',
  },
};

/** The light desktop images of a language; the English run also writes the English sample files. */
async function lightSet(language) {
  const t = LANGUAGES[language];
  const writeSamples = language === 'en';
  const { context, page } = await session(t.locale);
  await page.waitForSelector('.empty-state');
  await loadSample(page, t.load);
  await save(page, `${t.dir}overview.png`);

  await go(page, 'plan');
  await save(page, `${t.dir}plan.png`);
  await page.getByRole('button', { name: t.addPayment }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel(t.name).fill(t.newPayment);
  await dialog.getByLabel(t.amount).fill('380');
  await dialog.getByLabel(t.repeats).selectOption('monthly');
  await dialog.getByLabel(t.weekend).selectOption('next');
  await save(page, `${t.dir}payment-dialog.png`);
  await dialog.getByRole('button', { name: t.cancel }).click();

  await page.getByRole('button', { name: t.fromQuotation }).click();
  await page.getByRole('dialog').getByLabel(t.quotationFile).setInputFiles(`${samples}${t.quotationSample}`);
  await page.getByRole('dialog').getByText(t.quotationSent).click();
  await save(page, `${t.dir}quotation-import.png`);
  await page.getByRole('dialog').getByRole('button', { name: t.cancel }).click();

  await go(page, 'scenarios');
  await save(page, `${t.dir}scenarios.png`);

  await go(page, 'forecast');
  await page.getByLabel(t.scenario).selectOption({ label: t.lateScenario });
  await page.waitForTimeout(300);
  await focusChart(page, 3);
  await save(page, `${t.dir}forecast.png`);
  if (writeSamples) await downloadFrom(page, () => page.getByRole('button', { name: 'Export CSV' }).click(), `${samples}forecast-late-payments-en.csv`);
  await page.getByLabel(t.scenario).selectOption({ label: t.basePlan });

  await go(page, 'actuals');
  await save(page, `${t.dir}actuals.png`);
  if (writeSamples) await downloadFrom(page, () => page.getByRole('button', { name: 'Export CSV' }).click(), `${samples}actual-payments-en.csv`);

  if (writeSamples) {
    await go(page, 'plan');
    await downloadFrom(page, () => page.getByRole('button', { name: 'Export CSV' }).click(), `${samples}planned-payments-en.csv`);
    await downloadFrom(page, () => page.getByRole('button', { name: 'To Expense Calculator' }).click(), `${samples}to-expense-calculator-en.csv`);
  }

  await go(page, 'report');
  await save(page, `${t.dir}report.png`);
  if (writeSamples) {
    await page.emulateMedia({ media: 'print' });
    await page.pdf({ path: `${samples}cashflow-report-en.pdf`, format: 'A4', printBackground: true });
    console.log('saved cashflow-report-en.pdf');
    await page.emulateMedia({ media: 'screen' });
  }

  await go(page, 'settings');
  await save(page, `${t.dir}settings.png`);
  if (writeSamples) await downloadFrom(page, () => page.getByRole('button', { name: 'Export backup (JSON)' }).click(), `${samples}sample-backup.json`);
  await context.close();
}

/** The dark desktop images of a language. */
async function darkSet(language) {
  const t = LANGUAGES[language];
  const dark = await session(t.locale, { colorScheme: 'dark' });
  await loadSample(dark.page, t.load);
  await save(dark.page, `${t.dir}overview-dark.png`);
  await go(dark.page, 'scenarios');
  await save(dark.page, `${t.dir}scenarios-dark.png`);
  await dark.context.close();
}

/** The phone images of a language. */
async function phoneSet(language) {
  const t = LANGUAGES[language];
  const mobile = await session(t.locale, { device: phone });
  await loadSample(mobile.page, t.load);
  await save(mobile.page, `${t.dir}mobile-overview.png`);
  await go(mobile.page, 'plan');
  await save(mobile.page, `${t.dir}mobile-plan.png`);
  await mobile.context.close();
}

// English and the Finnish twins

for (const language of ['en', 'fi']) {
  await lightSet(language);
  await darkSet(language);
}

// Finnish-only images and the Finnish sample files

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

for (const language of ['en', 'fi']) await phoneSet(language);

for (const b of Object.values(browsers)) await b.close();
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
