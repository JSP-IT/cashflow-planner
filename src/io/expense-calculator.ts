// The contract with Expense Calculator (JSP-IT/expense-calculator), documented in docs/integrations.md.
//
// Expense Calculator works out what a business costs to run; Cashflow Planner plans when money moves. The two meet in
// Expense Calculator's expense CSV, in both directions:
// - Import: its fixed expenses become recurring payments here (monthly, every three months or yearly), on a day of
//   the month that the user chooses, starting on the first payment date on or after the plan's opening date. The
//   amount is what leaves the bank account: VAT is added to amounts entered without VAT, unless the user asks for the
//   amounts as they are. Variable expenses (a percentage of revenue) and excluded expenses are not imported.
// - Export: the plan's recurring payments (monthly, every three months or yearly) in the same CSV, as fixed expenses
//   with the amount as paid.

import { addMonths, isoOf, ymd } from '../domain/dates';
import { newId, nowIso } from '../domain/ids';
import { formatMoneyInput, mulDivRound, parseDecimal } from '../domain/money';
import { LIMITS, type Category, type Language, type PlannedItem } from '../domain/types';
import { CsvFormatError, MAX_CSV_BYTES, MAX_CSV_ROWS, normalizeHeader, parseCsv, toCsv, unescapeField, delimiterFor, type RowProblem } from './csv';

type Column = 'name' | 'category' | 'type' | 'amount' | 'period' | 'paymentMonth' | 'vat' | 'includesVat' | 'percent' | 'included' | 'notes';

/** Expense Calculator's own column names (its Csv.kt), in its column order. */
export const EXPENSE_CALCULATOR_HEADERS: Record<Language, Record<Column, string>> = {
  en: {
    name: 'Name',
    category: 'Category',
    type: 'Type',
    amount: 'Amount',
    period: 'Period',
    paymentMonth: 'Payment month',
    vat: 'VAT %',
    includesVat: 'Amount includes VAT',
    percent: 'Percent of revenue',
    included: 'Included',
    notes: 'Notes',
  },
  fi: {
    name: 'Nimi',
    category: 'Kategoria',
    type: 'Tyyppi',
    amount: 'Summa',
    period: 'Jakso',
    paymentMonth: 'Maksukuukausi',
    vat: 'Alv %',
    includesVat: 'Summa sisältää alv:n',
    percent: 'Prosenttia myynnistä',
    included: 'Mukana',
    notes: 'Muistiinpanot',
  },
};

const ALIASES = new Map<string, Column>();
for (const language of ['en', 'fi'] as const) {
  for (const [column, header] of Object.entries(EXPENSE_CALCULATOR_HEADERS[language]) as [Column, string][]) ALIASES.set(normalizeHeader(header), column);
}

const PERIODS: Record<string, 1 | 3 | 12> = {
  monthly: 1,
  kuukausittain: 1,
  month: 1,
  kuukausi: 1,
  quarterly: 3,
  neljannesvuosittain: 3,
  quarter: 3,
  neljannesvuosi: 3,
  annual: 12,
  vuosittain: 12,
  yearly: 12,
  year: 12,
  vuosi: 12,
};
const YES = new Set(['yes', 'kylla', 'true', '1', 'x', 'y', 'k']);
const NO = new Set(['no', 'ei', 'false', '0', '', 'n', 'e']);

export interface ExpenseImportOptions {
  /** The plan's opening date: the first payment is on or after it. */
  openingDate: string;
  /** The day of the month of the payments (1–31; the last day in shorter months). */
  dayOfMonth: number;
  /** Add VAT to amounts entered without VAT, so the amount is what is paid. */
  addVat: boolean;
  /** The existing categories; expense categories are matched by name, and new names become new categories. */
  categories: readonly Category[];
}

export interface SkippedExpense {
  line: number;
  name: string;
  reason: 'variable' | 'excluded';
}

export interface ExpenseImportResult {
  rows: PlannedItem[];
  problems: RowProblem[];
  skipped: SkippedExpense[];
  newCategories: { name: string; direction: 'out' }[];
  total: number;
}

/** The first payment date on or after the opening date, in a month that fits the period and payment month. */
export function firstPaymentDate(openingDate: string, months: 1 | 3 | 12, paymentMonth: number, day: number): string {
  const { year, month } = ymd(openingDate);
  for (let i = 0; i < 24; i++) {
    const candidate = addMonths(isoOf(year, month, 1), i, day);
    const m = ymd(candidate).month;
    if ((months === 1 || (((m - paymentMonth) % months) + months) % months === 0) && candidate >= openingDate) return candidate;
  }
  throw new RangeError('no payment date');
}

/** Reads Expense Calculator's expense CSV into recurring payments. Throws CsvFormatError when the file cannot be read. */
export function importExpenseCalculatorCsv(input: string, options: ExpenseImportOptions, language: Language): ExpenseImportResult {
  if (input.length > MAX_CSV_BYTES) throw new CsvFormatError('tooLarge');
  // A semicolon file comes from a decimal-comma locale; parseDecimal reads both separators.
  const records = parseCsv(input);
  if (records.length < 1) throw new CsvFormatError('empty');
  if (records.length - 1 > MAX_CSV_ROWS) throw new CsvFormatError('tooManyRows');
  const index = new Map<Column, number>();
  records[0]!.fields.forEach((h, i) => {
    const c = ALIASES.get(normalizeHeader(h));
    if (c && !index.has(c)) index.set(c, i);
  });
  const headers = EXPENSE_CALCULATOR_HEADERS[language];
  for (const required of ['name', 'type'] as const) if (!index.has(required)) throw new CsvFormatError('missingColumn', headers[required]);

  const rows: PlannedItem[] = [];
  const problems: RowProblem[] = [];
  const skipped: SkippedExpense[] = [];
  const created: { name: string; direction: 'out' }[] = [];
  const now = nowIso();
  for (const record of records.slice(1)) {
    const line = record.line;
    const get = (c: Column) => {
      const i = index.get(c);
      return i === undefined ? '' : unescapeField(record.fields[i] ?? '').trim();
    };
    const rowProblems: RowProblem[] = [];
    const name = get('name');
    if (name === '') rowProblems.push({ line, column: headers.name, code: 'required', value: '' });
    if (name.length > LIMITS.name) rowProblems.push({ line, column: headers.name, code: 'tooLong', value: name.slice(0, 40) });

    const type = normalizeHeader(get('type'));
    const flag = (c: Column, fallback: boolean) => {
      const v = normalizeHeader(get(c));
      if (index.get(c) === undefined || v === '') return fallback;
      if (YES.has(v)) return true;
      if (NO.has(v)) return false;
      rowProblems.push({ line, column: headers[c], code: 'unknownValue', value: get(c) });
      return fallback;
    };
    const included = flag('included', true);
    if (type === 'variable' || type === 'muuttuva') {
      if (rowProblems.length === 0) skipped.push({ line, name, reason: 'variable' });
      else problems.push(...rowProblems);
      continue;
    }
    if (type !== 'fixed' && type !== 'kiintea') {
      rowProblems.push({ line, column: headers.type, code: get('type') === '' ? 'required' : 'unknownValue', value: get('type') });
    }
    if (!included) {
      if (rowProblems.length === 0) skipped.push({ line, name, reason: 'excluded' });
      else problems.push(...rowProblems);
      continue;
    }

    const rawAmount = get('amount');
    // Expense Calculator allows two decimals for money and four for percentages.
    const amount = parseDecimal(rawAmount, 2);
    if (amount === null || amount > LIMITS.maxAmount) rowProblems.push({ line, column: headers.amount, code: rawAmount === '' ? 'required' : 'invalidAmount', value: rawAmount });
    const rawPeriod = get('period');
    const months = rawPeriod === '' ? 1 : PERIODS[normalizeHeader(rawPeriod)];
    if (!months) rowProblems.push({ line, column: headers.period, code: 'unknownValue', value: rawPeriod });
    const rawMonth = get('paymentMonth');
    const paymentMonth = rawMonth === '' ? 1 : parseDecimal(rawMonth, 0);
    if (paymentMonth === null || paymentMonth < 1 || paymentMonth > 12) rowProblems.push({ line, column: headers.paymentMonth, code: 'invalidNumber', value: rawMonth });
    const rawVat = get('vat');
    const vat = rawVat === '' ? 0 : parseDecimal(rawVat, 4);
    if (vat === null || vat > 1_000_000) rowProblems.push({ line, column: headers.vat, code: 'invalidNumber', value: rawVat });
    const includesVat = flag('includesVat', false);
    const notes = get('notes').slice(0, LIMITS.notes);
    const categoryName = get('category').slice(0, LIMITS.name);

    if (rowProblems.length > 0 || amount === null || !months || paymentMonth === null || vat === null) {
      problems.push(...rowProblems);
      continue;
    }
    // VAT rates have up to four decimals: 25.5 % is 255 000 millionths.
    const paid = options.addVat && !includesVat ? mulDivRound(amount, 1_000_000 + vat, 1_000_000) : amount;
    if (paid > LIMITS.maxAmount) {
      problems.push({ line, column: headers.amount, code: 'invalidAmount', value: rawAmount });
      continue;
    }
    let categoryId: string | null = null;
    if (categoryName !== '') {
      const key = categoryName.toLocaleLowerCase();
      categoryId = options.categories.find((c) => c.direction === 'out' && c.name.toLocaleLowerCase() === key)?.id ?? `new:out:${key}`;
      if (categoryId.startsWith('new:') && !created.some((c) => c.name.toLocaleLowerCase() === key)) created.push({ name: categoryName, direction: 'out' });
    }
    rows.push({
      id: newId(),
      version: 1,
      createdAt: now,
      updatedAt: now,
      name,
      direction: 'out',
      amount: paid,
      date: firstPaymentDate(options.openingDate, months, paymentMonth, options.dayOfMonth),
      recurrence: { frequency: months === 12 ? 'yearly' : 'monthly', interval: months === 12 ? 1 : months, until: '', count: 0, weekend: 'none' },
      categoryId,
      scenarioId: null,
      notes,
      source: 'expense-calculator',
      sourceRef: name,
    });
  }
  return { rows, problems, skipped, newCategories: created, total: records.length - 1 };
}

/** Which planned payments Expense Calculator can take as fixed expenses, and how. */
export function expensePeriodOf(item: PlannedItem): { period: 'monthly' | 'quarterly' | 'annual'; paymentMonth: number } | null {
  if (item.direction !== 'out' || item.scenarioId !== null) return null;
  const { frequency, interval } = item.recurrence;
  const month = ymd(item.date).month;
  if (frequency === 'monthly' && interval === 1) return { period: 'monthly', paymentMonth: 1 };
  if (frequency === 'monthly' && interval === 3) return { period: 'quarterly', paymentMonth: ((month - 1) % 3) + 1 };
  if ((frequency === 'monthly' && interval === 12) || (frequency === 'yearly' && interval === 1)) return { period: 'annual', paymentMonth: month };
  return null;
}

const PERIOD_WORDS: Record<Language, Record<'monthly' | 'quarterly' | 'annual', string>> = {
  en: { monthly: 'monthly', quarterly: 'quarterly', annual: 'annual' },
  fi: { monthly: 'kuukausittain', quarterly: 'neljännesvuosittain', annual: 'vuosittain' },
};

/**
 * The plan's recurring payments as Expense Calculator's expense CSV. Amounts are as paid (VAT 0 %, "includes VAT"),
 * so Expense Calculator counts them in full. Returns the file and the number of payments it could not take.
 */
export function exportExpenseCalculatorCsv(items: readonly PlannedItem[], categories: readonly Category[], language: Language): { csv: string; exported: number; left: number } {
  const yes = language === 'fi' ? 'kyllä' : 'yes';
  const fixed = language === 'fi' ? 'kiinteä' : 'fixed';
  const rows: string[][] = [];
  let left = 0;
  for (const item of [...items].sort((a, b) => a.name.localeCompare(b.name))) {
    if (item.direction !== 'out' || item.scenarioId !== null) continue;
    const period = expensePeriodOf(item);
    if (!period) {
      left++;
      continue;
    }
    rows.push([
      item.name,
      categories.find((c) => c.id === item.categoryId)?.name ?? '',
      fixed,
      formatMoneyInput(item.amount, language),
      PERIOD_WORDS[language][period.period],
      String(period.paymentMonth),
      '0',
      yes,
      '',
      yes,
      item.notes,
    ]);
  }
  return { csv: toCsv(Object.values(EXPENSE_CALCULATOR_HEADERS[language]), rows, delimiterFor(language)), exported: rows.length, left };
}
