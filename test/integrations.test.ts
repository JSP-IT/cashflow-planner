import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultCategories, newPlannedItem } from '../src/domain/defaults';
import type { Category, PlannedItem } from '../src/domain/types';
import { CsvFormatError, createImportedCategories, exportItemsCsv, withCategoryIds } from '../src/io/csv';
import { exportExpenseCalculatorCsv, firstPaymentDate, importExpenseCalculatorCsv, type ExpenseImportResult } from '../src/io/expense-calculator';
import { BOM } from '../src/io/files';
import { QuotationFileError, decimalToCents, expectedPaymentDate, parseQuotationExport, quotationItems } from '../src/io/quotation-calculator';
import { recurring } from './helpers';

// The tests run from the repository root.
const sample = (name: string) => readFileSync(resolve('samples', name), 'utf8');
const categories = defaultCategories('en');

/** The plan after an import: new categories and payments added, updated payments replaced. */
function applyImport(plan: { items: PlannedItem[]; categories: Category[] }, result: ExpenseImportResult, remove = false) {
  const { categories: added, ids } = createImportedCategories(result.newCategories);
  const changed = result.rows.filter((r) => r.action !== 'unchanged').map((r) => r.item);
  const next = withCategoryIds(changed, ids);
  const byId = new Map(next.map((i) => [i.id, i]));
  const gone = new Set(remove ? result.stale.map((s) => s.item.id) : []);
  return {
    categories: [...plan.categories, ...added],
    items: [...plan.items.filter((i) => !gone.has(i.id)).map((i) => byId.get(i.id) ?? i), ...next.filter((i) => !plan.items.some((x) => x.id === i.id))],
  };
}

describe('Expense Calculator', () => {
  const options = { openingDate: '2026-12-09', dayOfMonth: 15, addVat: true, categories, items: [] as PlannedItem[] };

  it('finds the first payment date on or after the opening date', () => {
    expect(firstPaymentDate('2026-12-09', 1, 1, 15)).toBe('2026-12-15');
    expect(firstPaymentDate('2026-12-20', 1, 1, 15)).toBe('2027-01-15');
    // Quarterly with the first payment in February: February, May, August, November.
    expect(firstPaymentDate('2026-12-09', 3, 2, 15)).toBe('2027-02-15');
    expect(firstPaymentDate('2026-11-10', 3, 2, 15)).toBe('2026-11-15');
    // Annual in March.
    expect(firstPaymentDate('2026-12-09', 12, 3, 31)).toBe('2027-03-31');
    expect(firstPaymentDate('2027-01-31', 1, 1, 31)).toBe('2027-01-31');
    expect(firstPaymentDate('2027-02-01', 1, 1, 31)).toBe('2027-02-28');
  });

  it.each([
    ['expense-calculator-en.csv', 'en'],
    ['expense-calculator-fi.csv', 'fi'],
  ] as const)('imports the fixed expenses of %s as recurring payments', (file, language) => {
    const result = importExpenseCalculatorCsv(sample(file), options, language);
    expect(result.format).toBe(language);
    expect(result.problems).toEqual([]);
    expect(result.total).toBe(8);
    expect(result.skipped.map((s) => [s.line, s.reason])).toEqual([
      [7, 'variable'],
      [8, 'variable'],
      [9, 'excluded'],
    ]);
    expect(result.stale).toEqual([]);
    expect(result.rows.every((r) => r.action === 'create' && r.existing === null)).toBe(true);
    const items = result.rows.map((r) => r.item);
    const byName = Object.fromEntries(items.map((r) => [r.amount, r]));
    expect(items.map((r) => r.amount)).toEqual([
      215_000, // rent 2150 including VAT
      145_000, // insurance, 0 % VAT
      52_710, // accounting 420 + 25.5 % = 527.10
      89_000, // leasing including VAT
      240_000, // loan
    ]);
    expect(result.rows.map((r) => [r.line, r.period, r.paymentMonth, r.vat])).toEqual([
      [2, 'monthly', 1, 'included'],
      [3, 'annual', 3, 'none'],
      [4, 'monthly', 1, 'added'],
      [5, 'monthly', 1, 'included'],
      [6, 'quarterly', 2, 'none'],
    ]);
    expect(result.rows[2]).toMatchObject({ fileAmount: 42_000, vatRate: 255_000 });
    expect(byName[145_000]).toMatchObject({ date: '2027-03-15', recurrence: { frequency: 'yearly', interval: 1 } });
    expect(byName[240_000]).toMatchObject({ date: '2027-02-15', recurrence: { frequency: 'monthly', interval: 3 }, categoryId: 'loans' });
    expect(byName[215_000]).toMatchObject({
      date: '2026-12-15',
      direction: 'out',
      source: 'expense-calculator',
      sourceRef: language === 'fi' ? 'Verstaan vuokra' : 'Workshop rent',
      categoryId: 'premises',
      recurrence: { frequency: 'monthly', interval: 1 },
    });
    // Premises and Financing are the plan's own categories; the other three are created.
    expect(result.newCategories.length).toBe(3);
    expect(result.rows.filter((r) => r.newCategory).map((r) => r.line)).toEqual([3, 4, 5]);
  });

  it('keeps the amounts as written when asked', () => {
    const result = importExpenseCalculatorCsv(sample('expense-calculator-en.csv'), { ...options, addVat: false }, 'en');
    const accounting = result.rows.find((r) => r.item.name === 'Accounting')!;
    expect(accounting.item.amount).toBe(42_000);
    expect(accounting.vat).toBe('asWritten');
  });

  it('adds VAT with four decimals exactly and rounds once, in both number formats', () => {
    const csv = 'Name,Type,Amount,VAT %,Amount includes VAT\nTest,fixed,0.99,25.5,no\nTest 2,fixed,100,13.1234,\nTest 3,fixed,100,24,yes\nTest 4,fixed,100,0,no\n';
    const result = importExpenseCalculatorCsv(csv, options, 'en');
    // 0.99 × 1.255 = 1.24245 -> 1.24; 100 × 1.131234 = 113.1234 -> 113.12
    expect(result.rows.map((r) => [r.item.amount, r.vat])).toEqual([
      [124, 'added'],
      [11_312, 'added'],
      [10_000, 'included'],
      [10_000, 'none'],
    ]);
    const fi = 'Nimi;Tyyppi;Summa;Alv %;Summa sisältää alv:n\r\nTesti;kiinteä;0,99;25,5;ei\r\nTesti 2;kiinteä;1 000,50;13,1234;ei\r\n';
    const finnish = importExpenseCalculatorCsv(fi, options, 'fi');
    expect(finnish.format).toBe('fi');
    // 1000.50 × 1.131234 = 1131.799617 -> 1131.80
    expect(finnish.rows.map((r) => r.item.amount)).toEqual([124, 113_180]);
  });

  it('reports problems with line numbers', () => {
    const csv = 'Name,Type,Amount,Period,Payment month,Included\nA,fixed,abc,monthly,1,\nB,fixed,10,weekly,1,\nC,fixed,10,quarterly,13,\nD,other,10,,,\n,fixed,10,,,\nE,fixed,10,,,maybe\n';
    const result = importExpenseCalculatorCsv(csv, options, 'en');
    expect(result.rows).toEqual([]);
    expect(result.problems.map((p) => [p.line, p.column, p.code])).toEqual([
      [2, 'Amount', 'invalidAmount'],
      [3, 'Period', 'unknownValue'],
      [4, 'Payment month', 'invalidNumber'],
      [5, 'Type', 'unknownValue'],
      [6, 'Name', 'required'],
      [7, 'Included', 'unknownValue'],
    ]);
  });

  it('recognises the file by its columns and refuses other files', () => {
    const code = (text: string) => {
      try {
        importExpenseCalculatorCsv(text, options, 'en');
      } catch (e) {
        return `${(e as CsvFormatError).code} ${(e as CsvFormatError).column}`.trim();
      }
      return 'ok';
    };
    expect(code('Name,Amount\nA,1')).toBe('missingColumn Type');
    // Cashflow Planner's own planned payments are another format.
    expect(code(sample('planned-payments-en.csv'))).toBe('missingColumn Type');
    expect(code('')).toBe('empty');
    expect(code('Name,Type\n"A,fixed')).toBe('unclosedQuote');
    expect(code(`Name,Type\n${'A,fixed\n'.repeat(5001)}`)).toBe('tooManyRows');
    expect(code(`Name,Type,Notes\nA,fixed,${'x'.repeat(2 * 1024 * 1024)}`)).toBe('tooLarge');
  });

  it('reads formula-like values as plain text', () => {
    // Expense Calculator puts an apostrophe in front of values that a spreadsheet would run as a formula.
    const bell = String.fromCharCode(7);
    const csv = `Name,Category,Type,Amount,Notes\n"'=HYPERLINK(""https://example.com"";""Rent"")",'+Other,fixed,100,"'@SUM(A1:A2)"\nLeasing${bell},Vehicles,fixed,50,-ok\n`;
    const result = importExpenseCalculatorCsv(csv, options, 'en');
    expect(result.problems).toEqual([]);
    expect(result.rows.map((r) => [r.item.name, r.categoryName, r.item.notes])).toEqual([
      ['=HYPERLINK("https://example.com";"Rent")', '+Other', '@SUM(A1:A2)'],
      ['Leasing', 'Vehicles', '-ok'],
    ]);
    // Exported again, the values are protected once more.
    const exported = exportItemsCsv([result.rows[0]!.item], [], [], 'en');
    expect(exported).toContain(`"'=HYPERLINK(""https://example.com"";""Rent"")"`);
  });

  describe('importing again', () => {
    const manual = newPlannedItem({ name: 'Workshop rent', direction: 'out', amount: 99_900, date: '2026-12-01', recurrence: recurring({}) });
    const first = () => {
      const plan = { items: [manual], categories: [...categories] };
      return applyImport(plan, importExpenseCalculatorCsv(sample('expense-calculator-en.csv'), { ...options, items: plan.items }, 'en'));
    };

    it('updates the payments of the earlier import and adds the new expenses, without touching payments entered by hand', () => {
      const plan = first();
      expect(plan.items).toHaveLength(6);
      const result = importExpenseCalculatorCsv(sample('expense-calculator-updated-en.csv'), { ...options, categories: plan.categories, items: plan.items }, 'en');
      expect(result.problems).toEqual([]);
      expect(result.rows.map((r) => [r.line, r.item.name, r.action, r.changes])).toEqual([
        [2, 'Workshop rent', 'update', ['amount', 'notes']],
        [3, 'Business insurance', 'unchanged', []],
        [4, 'Van leasing', 'unchanged', []],
        [5, 'Loan repayment', 'update', ['schedule']],
        [8, 'Marketing', 'create', []],
        [9, 'Cleaning', 'create', []],
      ]);
      const rent = result.rows[0]!;
      expect(rent.existing!.id).not.toBe(manual.id);
      expect(rent.item).toMatchObject({ id: rent.existing!.id, amount: 225_000, notes: 'New lease from January', date: '2026-12-15' });
      // Quarterly in March, June, September and December from now on.
      expect(result.rows[3]!.item).toMatchObject({ date: '2026-12-15', recurrence: { frequency: 'monthly', interval: 3 } });
      expect(result.rows[3]!.existing!.date).toBe('2027-02-15');
      // Services was created by the first import.
      expect(result.rows[5]!.newCategory).toBe(false);
      expect(result.newCategories.map((c) => c.name)).toEqual(['Marketing']);
      expect(result.skipped.map((s) => s.reason)).toEqual(['variable', 'variable']);
      // Accounting is no longer in the file: listed, kept unless the user removes it.
      expect(result.stale.map((s) => [s.item.name, s.reason])).toEqual([['Accounting', 'notInFile']]);

      const kept = applyImport({ ...plan }, result);
      expect(kept.items).toHaveLength(8);
      expect(kept.items.filter((i) => i.name === 'Workshop rent').map((i) => [i.source, i.amount])).toEqual([
        ['manual', 99_900],
        ['expense-calculator', 225_000],
      ]);
      const removed = applyImport({ ...plan }, result, true);
      expect(removed.items.map((i) => i.name)).not.toContain('Accounting');
      expect(removed.items).toHaveLength(7);

      // The same file once more changes nothing.
      const again = importExpenseCalculatorCsv(sample('expense-calculator-updated-en.csv'), { ...options, categories: kept.categories, items: kept.items }, 'en');
      expect(again.rows.every((r) => r.action === 'unchanged')).toBe(true);
      expect(again.newCategories).toEqual([]);
    });

    it('keeps what was set in the plan: the day of the month, the weekend rule, the scenario and the category when the file has none', () => {
      const plan = first();
      const loan = plan.items.find((i) => i.name === 'Loan repayment')!;
      const edited = { ...loan, date: '2027-02-05', recurrence: { ...loan.recurrence, weekend: 'next' as const, until: '2027-03-01' }, scenarioId: 'own', categoryId: 'other-costs' };
      const items = plan.items.map((i) => (i.id === loan.id ? edited : i));
      const csv = 'Name,Type,Amount,Period,Payment month\nloan repayment,fixed,2400,quarterly,3\n';
      const result = importExpenseCalculatorCsv(csv, { ...options, categories: plan.categories, items }, 'en');
      expect(result.rows[0]!.action).toBe('update');
      expect(result.rows[0]!.changes).toEqual(['name', 'schedule']);
      // Matched in any case; the new schedule starts on the payment's own day (5 December is before the opening date),
      // and the old end, before the new first payment, is dropped.
      expect(result.rows[0]!.item).toMatchObject({
        id: loan.id,
        name: 'loan repayment',
        date: '2027-03-05',
        recurrence: { frequency: 'monthly', interval: 3, weekend: 'next', until: '' },
        scenarioId: 'own',
        categoryId: 'other-costs',
        notes: '',
      });
      expect(result.stale.map((s) => s.item.name).sort()).toEqual(['Accounting', 'Business insurance', 'Van leasing', 'Workshop rent']);
    });

    it('tells when the notes are cut, and does not see them as changed the next time', () => {
      const csv = `Name,Type,Amount,Notes\nWorkshop rent,fixed,100,${'a'.repeat(1_001)}\nAccounting,fixed,420,${'b'.repeat(1_000)}\n`;
      const result = importExpenseCalculatorCsv(csv, options, 'en');
      expect(result.rows.map((r) => [r.notesCut, r.item.notes.length])).toEqual([
        [true, 1_000],
        [false, 1_000],
      ]);
      const again = importExpenseCalculatorCsv(csv, { ...options, items: result.rows.map((r) => r.item) }, 'en');
      expect(again.rows.map((r) => [r.action, r.notesCut])).toEqual([
        ['unchanged', true],
        ['unchanged', false],
      ]);
    });

    it('does not list an expense whose row has a problem, and reports duplicates', () => {
      const plan = first();
      const twice = { ...plan.items.find((i) => i.name === 'Van leasing')!, id: 'second-van', createdAt: '2099-01-01T00:00:00.000Z' };
      const items = [...plan.items, twice];
      const csv = 'Name,Type,Amount\nWorkshop rent,fixed,abc\nVan leasing,fixed,890\nVan leasing,fixed,100\nAccounting,fixed,420\nBusiness insurance,variable,\nLoan repayment,fixed,2400\n';
      const result = importExpenseCalculatorCsv(csv, { ...options, addVat: false, categories: plan.categories, items }, 'en');
      expect(result.problems.map((p) => p.line)).toEqual([2]);
      expect(result.skipped.map((s) => [s.line, s.reason])).toEqual([
        [4, 'duplicate'],
        [6, 'variable'],
      ]);
      // The older payment is updated; the one imported twice earlier is listed.
      expect(result.rows.find((r) => r.item.name === 'Van leasing')!.existing!.id).not.toBe('second-van');
      expect(result.stale.map((s) => [s.item.name, s.reason])).toEqual([
        ['Business insurance', 'variable'],
        ['Van leasing', 'duplicate'],
      ]);
    });
  });

  it('exports recurring payments in Expense Calculator’s format', () => {
    const items = [
      newPlannedItem({ name: 'Rent', direction: 'out', amount: 215_000, date: '2026-12-01', recurrence: recurring({}), categoryId: 'premises' }),
      newPlannedItem({ name: 'Loan', direction: 'out', amount: 240_000, date: '2027-02-28', recurrence: recurring({ interval: 3 }) }),
      newPlannedItem({ name: 'Insurance', direction: 'out', amount: 145_000, date: '2027-03-01', recurrence: recurring({ frequency: 'yearly' }) }),
      newPlannedItem({ name: 'Weekly cleaning', direction: 'out', amount: 9000, date: '2027-01-04', recurrence: recurring({ frequency: 'weekly' }) }),
      newPlannedItem({ name: 'Sales', direction: 'in', amount: 9000, date: '2027-01-04', recurrence: recurring({}) }),
      newPlannedItem({ name: 'Van', direction: 'out', amount: 9000, date: '2027-01-04', recurrence: recurring({}), scenarioId: 'x' }),
    ];
    const { csv, exported, left } = exportExpenseCalculatorCsv(items, categories, 'en', '2026-12-09');
    expect(exported).toBe(3);
    expect(left).toBe(1);
    expect(csv.split('\r\n')).toEqual([
      `${BOM}Name,Category,Type,Amount,Period,Payment month,VAT %,Amount includes VAT,Percent of revenue,Included,Notes`,
      'Insurance,,fixed,1450.00,annual,3,0,yes,,yes,',
      'Loan,,fixed,2400.00,quarterly,2,0,yes,,yes,',
      'Rent,Rent and premises,fixed,2150.00,monthly,1,0,yes,,yes,',
      '',
    ]);
    // The file reads back in as the same payments.
    const back = importExpenseCalculatorCsv(csv, { ...options, openingDate: '2026-12-01', dayOfMonth: 1 }, 'en');
    expect(back.rows.map(({ item: r }) => [r.name, r.amount, r.recurrence.frequency, r.recurrence.interval])).toEqual([
      ['Insurance', 145_000, 'yearly', 1],
      ['Loan', 240_000, 'monthly', 3],
      ['Rent', 215_000, 'monthly', 1],
    ]);
    const fi = exportExpenseCalculatorCsv(items, categories, 'fi', '2026-12-09').csv.split('\r\n');
    expect(fi[0]).toBe(`${BOM}Nimi;Kategoria;Tyyppi;Summa;Jakso;Maksukuukausi;Alv %;Summa sisältää alv:n;Prosenttia myynnistä;Mukana;Muistiinpanot`);
    expect(fi[2]).toBe('Loan;;kiinteä;2400,00;neljännesvuosittain;2;0;kyllä;;kyllä;');
  });

  it('leaves ended payments out of the export', () => {
    const payment = (name: string, date: string, recurrence: Parameters<typeof recurring>[0]) =>
      newPlannedItem({ name, direction: 'out', amount: 10_000, date, recurrence: recurring(recurrence) });
    const items = [
      payment('Ended by date', '2026-01-15', { until: '2026-11-30' }),
      payment('No date left before the end', '2026-01-15', { until: '2027-01-10' }),
      payment('Ended by count', '2026-01-31', { interval: 3, count: 4 }), // The last one on 31 October.
      payment('Ended yearly', '2024-03-01', { frequency: 'yearly', count: 2 }),
      payment('Last one today', '2026-10-20', { count: 3 }),
      payment('Last one ahead', '2026-01-20', { frequency: 'yearly', count: 2 }),
      payment('Starts later', '2028-05-01', { count: 1 }),
      payment('Goes on', '2020-02-29', { frequency: 'yearly', weekend: 'next' }),
    ];
    const { csv, exported, left } = exportExpenseCalculatorCsv(items, categories, 'en', '2026-12-20');
    expect(csv.split('\r\n').slice(1, -1).map((l) => l.split(',')[0])).toEqual(['Goes on', 'Last one ahead', 'Last one today', 'Starts later']);
    expect([exported, left]).toEqual([4, 4]);
  });
});

describe('Quotation Calculator', () => {
  const quotations = parseQuotationExport(sample('quotation-calculator-export.json'));
  const options = {
    statuses: ['accepted'] as const,
    paymentTermDays: 14,
    currency: 'EUR' as const,
    openingDate: '2026-12-01',
    scenarioId: null,
    categoryId: 'sales',
    imported: new Set<string>(),
    language: 'en' as const,
  };

  it('reads the export document', () => {
    expect(quotations).toHaveLength(5);
    expect(quotations[0]).toEqual({
      id: 1,
      number: 'Q-2026-0041',
      title: 'Stairwell renovation',
      customer: 'Seaside Housing Company',
      status: 'accepted',
      issueDate: '2026-11-20',
      validUntil: '2026-12-20',
      currency: 'EUR',
      total: 3_137_500,
      statusChangedOn: '2026-12-02',
    });
    // 5421.9138 rounds to 5421.91.
    expect(quotations[4]!.total).toBe(542_191);
    expect(quotations[4]!.customer).toBe('');
  });

  it('rounds decimal totals half away from zero', () => {
    expect(decimalToCents('10.005')).toBe(1001);
    expect(decimalToCents('10.0049999')).toBe(1000);
    expect(decimalToCents('-10.005')).toBe(-1001);
    expect(decimalToCents('7')).toBe(700);
    expect(decimalToCents('1e3')).toBeNull();
    expect(decimalToCents('12,5')).toBeNull();
  });

  it('turns accepted quotations into expected income after the payment term', () => {
    const result = quotationItems(quotations, options);
    expect(result.rows.map((r) => [r.name, r.amount, r.date])).toEqual([
      ['Quotation Q-2026-0041: Stairwell renovation (Seaside Housing Company)', 3_137_500, '2026-12-16'],
      ['Quotation Q-2026-0046: Balcony railings', 542_191, '2026-12-22'],
    ]);
    expect(result.rows[0]).toMatchObject({ direction: 'in', categoryId: 'sales', source: 'quotation-calculator', sourceRef: 'Q-2026-0041', recurrence: { frequency: 'once' } });
    expect(result.skipped.map((s) => [s.number, s.reason])).toEqual([
      ['Q-2026-0044', 'status'],
      ['Q-2026-0045', 'status'],
      ['Q-2026-0039', 'status'],
    ]);
  });

  it('includes sent quotations at the end of their validity when asked, in a scenario', () => {
    const result = quotationItems(quotations, { ...options, statuses: ['accepted', 'sent'], scenarioId: 'optimistic', imported: new Set(['Q-2026-0041']), language: 'fi' });
    expect(result.rows.map((r) => [r.sourceRef, r.date, r.scenarioId])).toEqual([
      ['Q-2026-0044', '2027-01-14', 'optimistic'],
      ['Q-2026-0046', '2026-12-22', 'optimistic'],
    ]);
    expect(result.rows[0]!.name).toBe('Tarjous Q-2026-0044: Clinic floor replacement (Northwind Dental)');
    expect(result.skipped.find((s) => s.number === 'Q-2026-0041')!.reason).toBe('imported');
  });

  it('leaves out other currencies and payments before the plan starts', () => {
    expect(quotationItems(quotations, { ...options, currency: 'SEK' }).skipped.filter((s) => s.reason === 'currency')).toHaveLength(2);
    expect(quotationItems(quotations, { ...options, openingDate: '2026-12-20' }).skipped.find((s) => s.number === 'Q-2026-0041')!.reason).toBe('beforeOpening');
    expect(expectedPaymentDate({ ...quotations[0]!, statusChangedOn: '' }, 30)).toBe('2026-12-20');
  });

  it('refuses other documents', () => {
    const code = (text: string) => {
      try {
        parseQuotationExport(text);
      } catch (e) {
        return `${(e as QuotationFileError).code}${(e as QuotationFileError).path ? ` ${(e as QuotationFileError).path}` : ''}`;
      }
      return 'ok';
    };
    const doc = JSON.parse(sample('quotation-calculator-export.json'));
    expect(code('nope')).toBe('notJson');
    expect(code(JSON.stringify({ ...doc, format: 'price-list-builder-suite-export' }))).toBe('notExport');
    expect(code(JSON.stringify({ ...doc, formatVersion: 2 }))).toBe('newerVersion');
    doc.data.quotations[1].totalIncludingVat = 10542;
    expect(code(JSON.stringify(doc))).toBe('invalid data.quotations[1].totalIncludingVat');
    doc.data.quotations[1].totalIncludingVat = '10542.00';
    doc.data.quotations[2].status = 'lost';
    expect(code(JSON.stringify(doc))).toBe('invalid data.quotations[2].status');
  });
});
