// Local mode is a guarantee: nothing leaves the browser. This goes through the main work on the production build, served
// by a plain static web server, and records every request (integration contract of JSP-IT Business Suite, "Local mode").
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { serveStatic, watchRequests } from './static-site';

let site: Awaited<ReturnType<typeof serveStatic>>;

test.beforeAll(async () => {
  site = await serveStatic(resolve('dist'));
});
test.afterAll(() => site.close());

/** What a file that the person saves from the page contains. */
async function saved(page: Page, save: () => Promise<void>) {
  const downloading = page.waitForEvent('download');
  await save();
  const download = await downloading;
  return { name: download.suggestedFilename(), content: readFileSync(await download.path()) };
}

/** Fails when the page can connect to another origin: its own policy (the meta element) must refuse it. */
async function expectPolicy(page: Page) {
  const violated = await page.evaluate(
    () =>
      new Promise<string>((done) => {
        document.addEventListener('securitypolicyviolation', (e) => done(e.effectiveDirective), { once: true });
        fetch('https://other.example.test/').catch(() => undefined);
      }),
  );
  expect(violated).toBe('connect-src');
}

/** What the page's server saw in the whole test: only files, and the mode check. */
function expectOnlyFiles(requests: string[]) {
  expect(requests).toContain('GET /');
  expect(requests).toContain('GET /api/config');
  expect(requests.filter((r) => !r.startsWith('GET ') || (r.includes('/api/') && r !== 'GET /api/config'))).toEqual([]);
}

test('local mode sends nothing anywhere: the example, payments, CSV, backups, settings and both languages', async ({ context }) => {
  // E2E_BASE_URL tests a running site instead, without a build here.
  test.skip(!!process.env.E2E_BASE_URL, 'needs the build in dist/');
  const forbidden = await watchRequests(context, site.origin);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  const nav = page.getByRole('navigation', { name: 'Main' });

  await page.goto(`${site.origin}/`);
  await page.getByRole('button', { name: 'Load the example company' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Harbour Lane Renovations Ltd' })).toBeVisible();

  // Add a payment, and import payments from a file.
  await nav.getByRole('link', { name: 'Plan' }).click();
  await page.getByRole('button', { name: 'Add payment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New payment' });
  await dialog.getByLabel('Name').fill('Office rent');
  await page.keyboard.press('Tab');
  await page.keyboard.type('1200');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('rowheader', { name: 'Office rent' })).toBeVisible();
  await page.getByRole('button', { name: 'From Expense Calculator' }).click();
  const expense = page.getByRole('dialog', { name: 'Import from Expense Calculator' });
  await expense.getByLabel('CSV file').setInputFiles(resolve('samples', 'expense-calculator-en.csv'));
  await expense.getByRole('button', { name: 'Import and update (5)' }).click();
  await expect(page.getByText('Imported from Expense Calculator: 5 new, 0 updated, 0 removed.')).toBeVisible();

  // Every page, and files out: CSV and a backup. The report is printed with the browser's own dialog.
  for (const name of ['Scenarios', 'Actuals', 'Report', 'Forecast']) await page.getByRole('link', { name, exact: true }).first().click();
  const csv = await saved(page, () => page.getByRole('button', { name: /CSV/ }).first().click());
  expect(csv.name).toMatch(/\.csv$/);
  await nav.getByRole('link', { name: 'Settings' }).click();
  const backup = await saved(page, () => page.getByRole('button', { name: 'Export backup (JSON)' }).click());
  expect(backup.content.toString()).toContain('Office rent');

  // A file in, and Finnish.
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Restore from backup' }).click();
  await (await choosing).setFiles(resolve('samples', 'sample-backup.json'));
  await page.getByRole('dialog').getByRole('button', { name: 'Restore from backup' }).click();
  await expect(page.getByText('Backup restored.')).toBeVisible();
  await page.getByLabel('Language').first().selectOption('fi');
  await expect(page.getByRole('heading', { level: 1, name: 'Asetukset' })).toBeVisible();

  // The service worker takes over at the next load; it must not ask for anything else either.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Asetukset' })).toBeVisible();

  expect(errors).toEqual([]);
  expect(forbidden).toEqual([]);
  expectOnlyFiles(site.requests);
  await expectPolicy(page);
});
