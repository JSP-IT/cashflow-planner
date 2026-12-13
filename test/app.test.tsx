import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { sampleData } from '../src/domain/samples';
import type { Language } from '../src/domain/types';
import { createBackup } from '../src/io/backup';
import { Database } from '../src/storage/db';
import { AppStore } from '../src/storage/store';

const TODAY = '2026-03-10';
let factory: IDBFactory;
let stores: AppStore[];

async function open(language: Language) {
  const store = await AppStore.open(language, await Database.open('ui', factory), TODAY);
  stores.push(store);
  return store;
}

async function start(language: Language = 'en') {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue([language === 'fi' ? 'fi-FI' : 'en-GB']);
  const user = userEvent.setup();
  render(<App open={open} today={TODAY} />);
  await screen.findByRole('navigation', { name: language === 'fi' ? 'Päävalikko' : 'Main' });
  return user;
}

async function loadSample(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: 'Load the example company' }));
  await screen.findByRole('heading', { level: 1, name: 'Harbour Lane Renovations Ltd' });
}

beforeEach(() => {
  factory = new IDBFactory();
  stores = [];
  window.location.hash = '';
});

describe('application', () => {
  it('starts in the browser language with an empty plan', async () => {
    await start('fi');
    expect(screen.getByRole('heading', { level: 2, name: 'Suunnittele kassavirtasi' })).toBeInTheDocument();
    await waitFor(() => expect(document.documentElement.lang).toBe('fi'));
  });

  it('sets the opening balance, adds a monthly payment and warns before the balance turns negative', async () => {
    const user = await start();
    await user.click(screen.getByRole('link', { name: 'Set the opening balance' }));
    const opening = await screen.findByLabelText('Opening balance (EUR)');
    await user.clear(opening);
    await user.type(opening, '1000');
    await user.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Settings saved.');

    await user.click(screen.getByRole('link', { name: 'Plan' }));
    await user.click(await screen.findByRole('button', { name: 'Add payment' }));
    const dialog = await screen.findByRole('dialog', { name: 'New payment' });
    await user.type(within(dialog).getByLabelText('Name'), 'Rent');
    await user.type(within(dialog).getByLabelText('Amount (EUR)'), '400');
    await user.selectOptions(within(dialog).getByLabelText('Repeats'), 'monthly');
    expect(within(dialog).getByText(/10 Mar 2026, 10 Apr 2026, 10 May 2026/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('rowheader', { name: 'Rent' })).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Forecast' }));
    expect(await screen.findByText(/The balance turns negative on 10 May 2026\. The lowest balance is -€3,800\.00 on 10 Feb 2027\./)).toBeInTheDocument();
    const may = screen.getByRole('row', { name: /May 2026/ });
    expect(within(may).getByText('Negative')).toBeInTheDocument();
    expect(within(may).getAllByText('-€200.00').length).toBeGreaterThan(0);

    // Saved in the browser database.
    await stores[0]!.flush();
    const saved = await (await Database.open('ui', factory)).load();
    expect(saved?.settings.openingBalance).toBe(100_000);
    expect(saved?.items.map((i) => [i.name, i.amount, i.recurrence.frequency])).toEqual([['Rent', 40_000, 'monthly']]);
  });

  it('validates the payment form', async () => {
    const user = await start();
    await user.click(screen.getByRole('link', { name: 'Plan' }));
    await user.click(await screen.findByRole('button', { name: 'Add income' }));
    const dialog = await screen.findByRole('dialog', { name: 'New income' });
    await user.type(within(dialog).getByLabelText('Amount (EUR)'), '12,345.678');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Check the highlighted fields.');
    expect(within(dialog).getByLabelText('Name')).toHaveAccessibleDescription('Required.');
    expect(within(dialog).getByLabelText('Amount (EUR)')).toHaveAttribute('aria-invalid', 'true');
  });

  it('loads the example company and shows the warning of a scenario', async () => {
    const user = await start();
    await loadSample(user);
    expect(screen.getByText('The balance stays above €8,000.00 for the whole forecast.')).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText('Scenario'), 'Customers pay three weeks late');
    expect(await screen.findByText(/The balance turns negative on/)).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Scenarios' }));
    const table = await screen.findByRole('table', { name: 'Scenarios side by side' });
    expect(within(table).getAllByRole('row')).toHaveLength(5);
  });

  it('moves between the periods of a chart with the keyboard', async () => {
    const user = await start();
    await loadSample(user);
    await user.click(screen.getByRole('link', { name: 'Forecast' }));
    const chart = await screen.findByRole('group', { name: 'Cash balance' });
    chart.focus();
    await waitFor(() => expect(screen.getByText(/^January 2026: /)).toBeInTheDocument());
    await user.keyboard('{ArrowRight}');
    expect(screen.getByText(/^February 2026: /)).toBeInTheDocument();
    await user.keyboard('{End}');
    expect(screen.getByText(/^December 2026: /)).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'Show as table' })[0]!);
    expect(screen.getAllByRole('table', { name: 'Cash balance' })).toHaveLength(1);
  });

  it('restores a backup after confirmation and rejects a damaged one', async () => {
    const user = await start();
    await user.click(screen.getByRole('link', { name: 'Settings' }));
    const input = (await screen.findByRole('heading', { name: 'Data and backups' })).parentElement!.querySelector<HTMLInputElement>('input[type="file"]')!;

    await user.upload(input, new File(['{"format":"cashflow-planner-backup","version":1}'], 'broken.json', { type: 'application/json' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The backup is damaged or has been edited');

    const backup = JSON.stringify(createBackup(sampleData('en', TODAY), new Date('2026-03-01T12:00:00Z')));
    await user.upload(input, new File([backup], 'cashflow-backup-2026-03-01.json', { type: 'application/json' }));
    const dialog = await screen.findByRole('dialog', { name: 'Restore from backup' });
    expect(dialog).toHaveTextContent('backup from 1 Mar 2026: 18 planned payments');
    await user.click(within(dialog).getByRole('button', { name: 'Restore from backup' }));
    expect(await screen.findByText('Backup restored.')).toBeInTheDocument();
    expect(screen.getByLabelText('Company name')).toHaveValue('Harbour Lane Renovations Ltd');

    await stores[0]!.flush();
    const saved = await (await Database.open('ui', factory)).load();
    expect(saved?.items).toHaveLength(18);
    expect(saved?.scenarios).toHaveLength(4);
  });

  it('imports Expense Calculator’s costs with a preview, and updates them from a newer file', async () => {
    const user = await start();
    const upload = async (dialog: HTMLElement, file: string) =>
      user.upload(within(dialog).getByLabelText('CSV file'), new File([readFileSync(resolve('samples', file), 'utf8')], file, { type: 'text/csv' }));
    await user.click(screen.getByRole('link', { name: 'Plan' }));
    await user.click(await screen.findByRole('button', { name: 'From Expense Calculator' }));
    let dialog = await screen.findByRole('dialog', { name: 'Import from Expense Calculator' });
    expect(within(dialog).getByRole('button', { name: 'Import and update (0)' })).toBeDisabled();
    await upload(dialog, 'expense-calculator-en.csv');
    expect(await within(dialog).findByRole('status')).toHaveTextContent(
      'Expense Calculator’s expense CSV, English column names. Rows: 8. New payments: 5. Updated: 0. Unchanged: 0. Not imported: 3.',
    );
    let table = within(dialog).getByRole('table', { name: 'Payments from the file' });
    expect(within(table).getAllByRole('row')).toHaveLength(6);
    const accounting = within(table).getByRole('row', { name: /Accounting/ });
    for (const text of ['Line 4', '€527.10', 'Monthly', '1 Mar 2026', 'Services (new category)', '25.5% VAT added to €420.00', 'New']) expect(accounting).toHaveTextContent(text);
    expect(within(table).getByRole('row', { name: /Loan repayment/ })).toHaveTextContent('Quarterly');
    expect(within(dialog).getByText('Marketing (line 9): excluded in Expense Calculator')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Import and update (5)' }));
    expect(await screen.findByText('Imported from Expense Calculator: 5 new, 0 updated, 0 removed.')).toBeInTheDocument();
    expect(screen.getByRole('rowheader', { name: /Accounting/ })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'From Expense Calculator' }));
    dialog = await screen.findByRole('dialog', { name: 'Import from Expense Calculator' });
    await upload(dialog, 'expense-calculator-updated-en.csv');
    table = await within(dialog).findByRole('table', { name: 'Payments from the file' });
    const rent = within(table).getByRole('row', { name: /Workshop rent/ });
    expect(rent).toHaveTextContent('€2,250.00was €2,150.00');
    expect(rent).toHaveTextContent('Updated: amount, notes');
    expect(within(table).getByRole('row', { name: /Business insurance/ })).toHaveTextContent('Unchanged');
    expect(within(dialog).getByText('Accounting: not in the file')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Import and update (4)' })).toBeEnabled();
    await user.click(within(dialog).getByLabelText('Remove these payments from the plan (1)'));
    await user.click(within(dialog).getByRole('button', { name: 'Import and update (5)' }));
    expect(await screen.findByText('Imported from Expense Calculator: 2 new, 2 updated, 1 removed.')).toBeInTheDocument();
    expect(screen.queryByRole('rowheader', { name: /Accounting/ })).not.toBeInTheDocument();

    await stores[0]!.flush();
    const saved = await (await Database.open('ui', factory)).load();
    expect(saved?.items.map((i) => [i.name, i.amount, i.version]).sort()).toEqual([
      ['Business insurance', 145_000, 1],
      ['Cleaning', 22_590, 1],
      ['Loan repayment', 240_000, 2],
      ['Marketing', 37_650, 1],
      ['Van leasing', 89_000, 1],
      ['Workshop rent', 225_000, 2],
    ]);
  });

  it('switches the language and keeps it', async () => {
    const user = await start();
    await user.selectOptions(screen.getByLabelText('Language'), 'fi');
    expect(await screen.findByRole('navigation', { name: 'Päävalikko' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Ennuste' })).toBeInTheDocument();
    await stores[0]!.flush();
    const saved = await (await Database.open('ui', factory)).load();
    expect(saved?.settings.language).toBe('fi');
  });

  it('shows an explanation when the browser does not allow storing data', async () => {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-GB']);
    render(<App open={() => Promise.reject(new Error('blocked'))} today={TODAY} />);
    expect(await screen.findByRole('heading', { name: 'The plan cannot be opened' })).toBeInTheDocument();
  });
});
