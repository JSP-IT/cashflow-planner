import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { expect, test, type Page } from '@playwright/test';

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const PAGES = ['', 'plan', 'forecast', 'scenarios', 'actuals', 'report', 'settings'];

/** Console errors and Content-Security-Policy violations fail the test. */
function watchErrors(page: Page): string[] {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}

async function loadSample(page: Page) {
  await page.goto('./');
  await page.getByRole('button', { name: 'Load the example company' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Harbour Lane Renovations Ltd' })).toBeVisible();
}

test('loads the example company and shows every page without errors', async ({ page }) => {
  const errors = watchErrors(page);
  await loadSample(page);
  await expect(page.getByText('Balance today')).toBeVisible();
  for (const [name, heading] of [
    ['Plan', 'Planned payments'],
    ['Forecast', 'Forecast'],
    ['Scenarios', 'Scenarios'],
    ['Actuals', 'Actuals'],
    ['Settings', 'Settings'],
  ]) {
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name }).click();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
  }
  await page.getByRole('link', { name: 'Report' }).click();
  await expect(page.getByRole('heading', { level: 2, name: /Cash flow plan/ })).toBeVisible();
  expect(errors).toEqual([]);
});

test('works with the keyboard: navigation, the payment dialog and the chart', async ({ page }) => {
  const errors = watchErrors(page);
  await page.goto('./');
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  // The skip link is the first stop and moves to the content.
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();

  await page.goto('./#/plan');
  await page.getByRole('button', { name: 'Add payment' }).focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New payment' });
  await expect(dialog.getByLabel('Name')).toBeFocused();
  await page.keyboard.type('Office rent');
  await page.keyboard.press('Tab');
  await page.keyboard.type('1200');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('rowheader', { name: 'Office rent' })).toBeVisible();
  // Escape closes a dialog and gives the focus back.
  const add = page.getByRole('button', { name: 'Add income' });
  await add.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog', { name: 'New income' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(add).toBeFocused();

  await page.goto('./#/forecast');
  const chart = page.getByRole('group', { name: 'Cash balance' });
  await chart.focus();
  await page.keyboard.press('ArrowRight');
  await expect(chart.locator('.chart-tip')).toBeVisible();
  await page.keyboard.press('End');
  await page.keyboard.press('Escape');
  await expect(chart.locator('.chart-tip')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('warns about a negative balance in a scenario', async ({ page }) => {
  await loadSample(page);
  await page.getByLabel('Scenario').selectOption({ label: 'Customers pay three weeks late' });
  await expect(page.getByText(/The balance turns negative on/)).toBeVisible();
  await expect(page.locator('.alert-negative')).toBeVisible();
});

test('exports a backup and restores it after deleting everything', async ({ page }, info) => {
  await loadSample(page);
  await page.goto('./#/settings');
  const downloading = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Export backup (JSON)' }).click();
  const download = await downloading;
  expect(download.suggestedFilename()).toMatch(/^cashflow-backup-\d{4}-\d{2}-\d{2}\.json$/);
  const file = info.outputPath('backup.json');
  await download.saveAs(file);

  await page.getByRole('button', { name: 'Delete all data' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete all data' }).click();
  await expect(page.getByText('All data deleted.')).toBeVisible();
  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Plan your cash flow' })).toBeVisible();

  await page.goto('./#/settings');
  const choosing = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: 'Restore from backup' }).click();
  await (await choosing).setFiles(file);
  const dialog = page.getByRole('dialog', { name: 'Restore from backup' });
  await expect(dialog).toContainText('18 planned payments');
  await dialog.getByRole('button', { name: 'Restore from backup' }).click();
  await expect(page.getByText('Backup restored.')).toBeVisible();
  await page.reload();
  await page.goto('./#/plan');
  await expect(page.getByText('18 planned payments')).toBeVisible();
});

test('imports from Expense Calculator and Quotation Calculator', async ({ page }) => {
  // The quotations of the sample are from December 2026, and payments expected before the plan
  // starts are left out, so the day is fixed.
  await page.clock.setFixedTime(new Date('2026-12-10T12:00:00'));
  await page.goto('./#/plan');
  await page.getByRole('button', { name: 'From Expense Calculator' }).click();
  const expense = page.getByRole('dialog', { name: 'Import from Expense Calculator' });
  await expense.getByLabel('CSV file').setInputFiles(resolve('samples', 'expense-calculator-en.csv'));
  await expect(expense.getByRole('table', { name: 'Payments from the file' }).getByRole('row')).toHaveCount(6);
  await expense.getByRole('button', { name: 'Import and update (5)' }).click();
  await expect(page.getByText('Imported from Expense Calculator: 5 new, 0 updated, 0 removed.')).toBeVisible();

  // The updated file updates the earlier import instead of adding the payments again.
  await page.getByRole('button', { name: 'From Expense Calculator' }).click();
  await expense.getByLabel('CSV file').setInputFiles(resolve('samples', 'expense-calculator-updated-en.csv'));
  await expect(expense.getByRole('row', { name: /Workshop rent/ })).toContainText('Updated: amount, notes');
  await expense.getByRole('button', { name: 'Import and update (4)' }).click();
  await expect(page.getByText('Imported from Expense Calculator: 2 new, 2 updated, 0 removed.')).toBeVisible();
  await expect(page.getByText('7 planned payments')).toBeVisible();

  await page.getByRole('button', { name: 'From Quotation Calculator' }).click();
  const quotation = page.getByRole('dialog', { name: 'Import from Quotation Calculator' });
  await quotation.getByLabel('Export document (JSON)').setInputFiles(resolve('samples', 'quotation-calculator-export.json'));
  await quotation.getByRole('button', { name: /^Import \d+ quotations$/ }).click();
  await expect(page.getByText(/quotations imported from Quotation Calculator/)).toBeVisible();
  await expect(page.getByText(/\d+ planned payments/)).toBeVisible();
});

test('keeps working offline after the first visit', async ({ page, context }) => {
  await loadSample(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  // The service worker controls the page from the next load on.
  await page.reload();
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1, name: 'Harbour Lane Renovations Ltd' })).toBeVisible();
  await page.getByRole('link', { name: 'Forecast' }).click();
  await expect(page.getByRole('group', { name: 'Cash balance' })).toBeVisible();
  await context.setOffline(false);
});

test('the report prints without the navigation and in light colours', async ({ browser }) => {
  const context = await browser.newContext({ colorScheme: 'dark' });
  const page = await context.newPage();
  await loadSample(page);
  await page.goto('./#/report');
  await page.emulateMedia({ media: 'print' });
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeHidden();
  await expect(page.getByRole('button', { name: 'Print or save as PDF' })).toBeHidden();
  const background = await page.evaluate(() => getComputedStyle(document.querySelector('.report-sheet')!).backgroundColor);
  expect(background).toBe('rgb(255, 255, 255)');
  // The tables scroll on their own only on the screen: on paper nothing of them is cut.
  for (const table of await page.locator('.report-table').all()) await expect(table).toHaveCSS('overflow-x', 'visible');
  await context.close();
});

async function axeViolations(page: Page, where: string): Promise<string[]> {
  await page.addScriptTag({ content: AXE });
  const result = await page.evaluate(async () => {
    const axe = (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: { id: string; nodes: { target: string[]; failureSummary: string }[] }[] }> } }).axe;
    return axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
  });
  return result.violations.map((v) => `${where}: ${v.id} ${v.nodes.map((n) => `${n.target.join(' ')} (${n.failureSummary})`).join('; ')}`);
}

for (const scheme of ['light', 'dark'] as const) {
  for (const language of ['en-GB', 'fi-FI']) {
    test(`the Expense Calculator import has no accessibility violations (${scheme}, ${language})`, async ({ browser }) => {
      const context = await browser.newContext({ colorScheme: scheme, locale: language, bypassCSP: true });
      const page = await context.newPage();
      const fi = language === 'fi-FI';
      await page.goto('./#/plan');
      const open = page.getByRole('button', { name: fi ? 'Kululaskurista' : 'From Expense Calculator' });
      const dialog = page.getByRole('dialog', { name: fi ? 'Tuo Kululaskurista' : 'Import from Expense Calculator' });
      const file = dialog.getByLabel(fi ? 'CSV-tiedosto' : 'CSV file');
      await open.click();
      await file.setInputFiles(resolve('samples', fi ? 'expense-calculator-fi.csv' : 'expense-calculator-en.csv'));
      await dialog.getByRole('button', { name: fi ? 'Tuo ja päivitä (5)' : 'Import and update (5)' }).click();
      await expect(dialog).toBeHidden();
      // The preview of a second file: new, updated and unchanged payments, skipped expenses and earlier imports.
      await open.click();
      await file.setInputFiles({
        name: 'expenses.csv',
        mimeType: 'text/csv',
        buffer: Buffer.from(
          fi
            ? 'Nimi;Kategoria;Tyyppi;Summa;Jakso;Maksukuukausi;Alv %;Summa sisältää alv:n;Prosenttia myynnistä;Mukana;Muistiinpanot\r\nVerstaan vuokra;Toimitilat;kiinteä;2250;kuukausittain;1;25,5;kyllä;;kyllä;\r\nYritysvakuutus;Vakuutukset ja maksut;kiinteä;1450;vuosittain;3;0;ei;;kyllä;\r\nSiivous;Palvelut;kiinteä;180;kuukausittain;1;25,5;ei;;kyllä;\r\nMateriaalit;Materiaalit;muuttuva;;;;0;ei;31;kyllä;\r\nVirhe;;kiinteä;abc;;;;;;;\r\n'
            : readFileSync(resolve('samples', 'expense-calculator-updated-en.csv'), 'utf8') + 'Broken,,fixed,abc,,,,,,,\n',
        ),
      });
      await expect(dialog.getByRole('table')).toBeVisible();
      await expect(dialog.locator('.import-stale')).toBeVisible();
      await expect(dialog.locator('.import-problems')).toBeVisible();
      expect(await axeViolations(page, 'expense import')).toEqual([]);
      await context.close();
    });

    test(`has no accessibility violations (${scheme}, ${language})`, async ({ browser }) => {
      // axe is injected as a script, which the page's Content-Security-Policy would refuse.
      const context = await browser.newContext({ colorScheme: scheme, locale: language, bypassCSP: true });
      const page = await context.newPage();
      await page.goto('./');
      await page.getByRole('button', { name: language === 'fi-FI' ? 'Lataa esimerkkiyritys' : 'Load the example company' }).click();
      await expect(page.locator('.stats')).toBeVisible();
      for (const path of PAGES) {
        await page.goto(`./#/${path}`);
        await expect(page.locator('main h1')).toHaveCount(1);
        // Open the table of the first chart, so that it is checked too.
        await page.locator('.chart-table-toggle').first().click({ timeout: 1000 }).catch(() => undefined);
        expect(await axeViolations(page, path || 'overview')).toEqual([]);
      }
      await context.close();
    });
  }
}
