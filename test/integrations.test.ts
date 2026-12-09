import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { defaultCategories, newPlannedItem } from '../src/domain/defaults';
import { CsvFormatError } from '../src/io/csv';
import { exportExpenseCalculatorCsv, firstPaymentDate, importExpenseCalculatorCsv } from '../src/io/expense-calculator';
import { BOM } from '../src/io/files';
import { QuotationFileError, decimalToCents, expectedPaymentDate, parseQuotationExport, quotationItems } from '../src/io/quotation-calculator';
import { recurring } from './helpers';

// The tests run from the repository root.
const sample = (name: string) => readFileSync(resolve('samples', name), 'utf8');
const categories = defaultCategories('en');

describe('Expense Calculator', () => {
  const options = { openingDate: '2026-12-09', dayOfMonth: 15, addVat: true, categories };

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
    expect(result.problems).toEqual([]);
    expect(result.total).toBe(8);
    expect(result.skipped.map((s) => s.reason)).toEqual(['variable', 'variable', 'excluded']);
    const byName = Object.fromEntries(result.rows.map((r) => [r.amount, r]));
    expect(result.rows.map((r) => r.amount)).toEqual([
      215_000, // rent 2150 including VAT
      145_000, // insurance, 0 % VAT
      52_710, // accounting 420 + 25.5 % = 527.10
      89_000, // leasing including VAT
      240_000, // loan
    ]);
    expect(byName[145_000]).toMatchObject({ date: '2027-03-15', recurrence: { frequency: 'yearly', interval: 1 } });
    expect(byName[240_000]).toMatchObject({ date: '2027-02-15', recurrence: { frequency: 'monthly', interval: 3 } });
    expect(byName[215_000]).toMatchObject({ date: '2026-12-15', direction: 'out', source: 'expense-calculator', recurrence: { frequency: 'monthly', interval: 1 } });
    expect(result.newCategories.length).toBe(5);
  });

  it('keeps the amounts as written when asked', () => {
    const result = importExpenseCalculatorCsv(sample('expense-calculator-en.csv'), { ...options, addVat: false }, 'en');
    expect(result.rows.find((r) => r.name === 'Accounting')!.amount).toBe(42_000);
  });

  it('adds VAT with four decimals exactly and rounds once', () => {
    const csv = 'Name,Type,Amount,VAT %\nTest,fixed,0.99,25.5\nTest 2,fixed,100,13.1234\n';
    const result = importExpenseCalculatorCsv(csv, options, 'en');
    // 0.99 × 1.255 = 1.24245 -> 1.24; 100 × 1.131234 = 113.1234 -> 113.12
    expect(result.rows.map((r) => r.amount)).toEqual([124, 11_312]);
  });

  it('reports problems with line numbers', () => {
    const csv = 'Name,Type,Amount,Period,Payment month\nA,fixed,abc,monthly,1\nB,fixed,10,weekly,1\nC,fixed,10,quarterly,13\nD,other,10,,\n';
    const result = importExpenseCalculatorCsv(csv, options, 'en');
    expect(result.rows).toEqual([]);
    expect(result.problems.map((p) => [p.line, p.code])).toEqual([
      [2, 'invalidAmount'],
      [3, 'unknownValue'],
      [4, 'invalidNumber'],
      [5, 'unknownValue'],
    ]);
    expect(() => importExpenseCalculatorCsv('Name,Amount\nA,1', options, 'en')).toThrow(CsvFormatError);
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
    const { csv, exported, left } = exportExpenseCalculatorCsv(items, categories, 'en');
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
    expect(back.rows.map((r) => [r.name, r.amount, r.recurrence.frequency, r.recurrence.interval])).toEqual([
      ['Insurance', 145_000, 'yearly', 1],
      ['Loan', 240_000, 'monthly', 3],
      ['Rent', 215_000, 'monthly', 1],
    ]);
    const fi = exportExpenseCalculatorCsv(items, categories, 'fi').csv.split('\r\n');
    expect(fi[0]).toBe(`${BOM}Nimi;Kategoria;Tyyppi;Summa;Jakso;Maksukuukausi;Alv %;Summa sisältää alv:n;Prosenttia myynnistä;Mukana;Muistiinpanot`);
    expect(fi[2]).toBe('Loan;;kiinteä;2400,00;neljännesvuosittain;2;0;kyllä;;kyllä;');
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
