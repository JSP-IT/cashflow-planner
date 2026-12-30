// The contract with Expense Calculator (JSP-IT/expense-calculator), documented in docs/integrations.md.
//
// Expense Calculator works out what a business costs to run; Cashflow Planner plans when money moves. The two meet in
// Expense Calculator's expense CSV, in both directions:
// - Import: its fixed expenses become recurring payments here (monthly, every three months or yearly), on a day of
//   the month that the user chooses, starting on the first payment date on or after the plan's opening date. The
//   amount is what leaves the bank account: VAT is added to amounts entered without VAT, unless the user asks for the
//   amounts as they are. Variable expenses (a percentage of revenue) and excluded expenses are not imported.
//   Importing a file again updates the payments that earlier imports created (source "expense-calculator", matched by
//   the expense's name in any case) instead of adding them twice; payments entered by hand are never touched.
//   Earlier imports that the file no longer has are listed, and removed only when the user asks.
// - Export: the plan's recurring payments (monthly, every three months or yearly) in the same CSV, as fixed expenses
//   with the amount as paid. A payment whose last date has passed is no longer a running cost and is left out.

import { addDays, addMonths, isoOf, maxDate, ymd } from '../domain/dates';
import { newId, nowIso } from '../domain/ids';
import { formatMoneyInput, mulDivRound, parseDecimal } from '../domain/money';
import { LIMITS, type Category, type Language, type PlannedItem, type Recurrence } from '../domain/types';
import { occurrences } from '../forecast/recurrence';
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

const ALIASES = new Map<string, { column: Column; language: Language }>();
for (const language of ['en', 'fi'] as const) {
  for (const [column, header] of Object.entries(EXPENSE_CALCULATOR_HEADERS[language]) as [Column, string][]) ALIASES.set(normalizeHeader(header), { column, language });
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

/**
 * Expense Calculator's example categories (and the plain words for them) that mean one of the plan's default
 * categories, by the default category's id. A category of the same name in the plan always comes first.
 */
const DEFAULT_CATEGORY_WORDS: Record<string, string> = {
  premises: 'premises',
  toimitilat: 'premises',
  rent: 'premises',
  vuokra: 'premises',
  personnel: 'salaries',
  henkilosto: 'salaries',
  salaries: 'salaries',
  palkat: 'salaries',
  financing: 'loans',
  rahoitus: 'loans',
  materials: 'purchases',
  raaka_aineet: 'purchases',
  taxes: 'taxes',
  verot: 'taxes',
};

export interface ExpenseImportOptions {
  /** The plan's opening date: the first payment is on or after it. */
  openingDate: string;
  /** The day of the month of new payments (1–31; the last day in shorter months). Updated payments keep their day. */
  dayOfMonth: number;
  /** Add VAT to amounts entered without VAT, so the amount is what is paid. */
  addVat: boolean;
  /** The existing categories; expense categories are matched by name, and new names become new categories. */
  categories: readonly Category[];
  /** The plan's planned payments: the ones earlier imports created are updated instead of added again. */
  items: readonly PlannedItem[];
}

export type ExpensePeriod = 'monthly' | 'quarterly' | 'annual';

/** How the VAT of the file's amount was handled: added, already included, left out on request, or no VAT. */
export type VatHandling = 'added' | 'included' | 'asWritten' | 'none';

/** What changes in a payment that an earlier import created. */
export type ExpenseChange = 'name' | 'amount' | 'schedule' | 'category' | 'notes';

/** A fixed expense of the file and the payment it becomes. */
export interface ExpenseRow {
  line: number;
  /** create: a new payment; update: an earlier import is changed; unchanged: an earlier import is already the same. */
  action: 'create' | 'update' | 'unchanged';
  /** The payment as it will be: new, or the earlier import with the file's values. */
  item: PlannedItem;
  /** The earlier import that the row updates. */
  existing: PlannedItem | null;
  changes: ExpenseChange[];
  period: ExpensePeriod;
  /** The month (1–12) of a payment of a quarterly or annual expense. */
  paymentMonth: number;
  /** The amount in the file, in cents. */
  fileAmount: number;
  /** The VAT rate in millionths: 25.5 % is 255 000. */
  vatRate: number;
  vat: VatHandling;
  /** The file's notes are longer than the plan's (Expense Calculator allows 2,000 characters): only the beginning is taken. */
  notesCut: boolean;
  /** The category name of the file ('' when none), and whether the category is created by the import. */
  categoryName: string;
  newCategory: boolean;
}

export interface SkippedExpense {
  line: number;
  name: string;
  /** variable: a percentage of revenue; excluded: left out in Expense Calculator; duplicate: the name is on an earlier line. */
  reason: 'variable' | 'excluded' | 'duplicate';
}

/** A payment that an earlier import created and that this file does not update. It is kept unless the user removes it. */
export interface StalePayment {
  item: PlannedItem;
  /** notInFile: the expense is not in the file; variable or excluded: it is, but is not imported; duplicate: imported twice earlier. */
  reason: 'notInFile' | 'variable' | 'excluded' | 'duplicate';
}

export interface ExpenseImportResult {
  /** The language of the file's column names. */
  format: Language;
  rows: ExpenseRow[];
  problems: RowProblem[];
  skipped: SkippedExpense[];
  stale: StalePayment[];
  newCategories: { name: string; direction: 'out' }[];
  /** The number of data rows in the file. */
  total: number;
}

/** How earlier imports are matched: the expense's name, in any case and without surrounding spaces. */
export function expenseKey(name: string): string {
  return name.trim().toLocaleLowerCase();
}

/** Every number of months between payments as one number: 0 for weekly and one-off payments. */
function monthsOf(r: Recurrence): number {
  return r.frequency === 'monthly' ? r.interval : r.frequency === 'yearly' ? r.interval * 12 : 0;
}

/** True when a payment already repeats every `months` months in the months of the payment month. */
function fitsSchedule(item: PlannedItem, months: 1 | 3 | 12, paymentMonth: number): boolean {
  if (monthsOf(item.recurrence) !== months) return false;
  const m = ymd(item.date).month;
  return months === 1 || (((m - paymentMonth) % months) + months) % months === 0;
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g;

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

/**
 * Reads Expense Calculator's expense CSV into recurring payments: new ones, and updates of the payments that earlier
 * imports created. Throws CsvFormatError when the file cannot be read or is not Expense Calculator's expense CSV.
 */
export function importExpenseCalculatorCsv(input: string, options: ExpenseImportOptions, language: Language): ExpenseImportResult {
  if (input.length > MAX_CSV_BYTES) throw new CsvFormatError('tooLarge');
  // A semicolon file comes from a decimal-comma locale; parseDecimal reads both separators.
  const records = parseCsv(input);
  if (records.length < 1) throw new CsvFormatError('empty');
  if (records.length - 1 > MAX_CSV_ROWS) throw new CsvFormatError('tooManyRows');
  const index = new Map<Column, number>();
  const languages: Record<Language, number> = { en: 0, fi: 0 };
  records[0]!.fields.forEach((h, i) => {
    const alias = ALIASES.get(normalizeHeader(unescapeField(h)));
    if (alias && !index.has(alias.column)) {
      index.set(alias.column, i);
      languages[alias.language]++;
    }
  });
  const format: Language = languages.fi > languages.en ? 'fi' : 'en';
  const headers = EXPENSE_CALCULATOR_HEADERS[language];
  for (const required of ['name', 'type'] as const) if (!index.has(required)) throw new CsvFormatError('missingColumn', headers[required]);

  // The payments that earlier imports created, by name; the oldest one is updated when there are several.
  const earlier = new Map<string, PlannedItem[]>();
  const imported = options.items.filter((i) => i.source === 'expense-calculator').sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
  for (const item of imported) {
    const key = expenseKey(item.sourceRef || item.name);
    earlier.set(key, [...(earlier.get(key) ?? []), item]);
  }
  const seen = new Set<string>();
  /** Names of the file that are not imported, with the reason; names of rows with problems are not listed. */
  const notImported = new Map<string, 'variable' | 'excluded' | null>();

  const rows: ExpenseRow[] = [];
  const problems: RowProblem[] = [];
  const skipped: SkippedExpense[] = [];
  const created: { name: string; direction: 'out' }[] = [];
  const now = nowIso();
  const resolveCategory = (categoryName: string): string | null => {
    if (categoryName === '') return null;
    const key = categoryName.toLocaleLowerCase();
    const out = options.categories.filter((c) => c.direction === 'out');
    const found = out.find((c) => c.name.toLocaleLowerCase() === key) ?? out.find((c) => c.id === DEFAULT_CATEGORY_WORDS[normalizeHeader(categoryName)]);
    if (found) return found.id;
    if (!created.some((c) => c.name.toLocaleLowerCase() === key)) created.push({ name: categoryName, direction: 'out' });
    return `new:out:${key}`;
  };
  for (const record of records.slice(1)) {
    const line = record.line;
    const get = (c: Column) => {
      const i = index.get(c);
      return i === undefined ? '' : unescapeField(record.fields[i] ?? '').trim();
    };
    const rowProblems: RowProblem[] = [];
    const name = get('name').replace(CONTROL, '');
    if (name === '') rowProblems.push({ line, column: headers.name, code: 'required', value: '' });
    if (name.length > LIMITS.name) rowProblems.push({ line, column: headers.name, code: 'tooLong', value: name.slice(0, 40) });
    const key = expenseKey(name);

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
    const skip = (reason: 'variable' | 'excluded') => {
      if (rowProblems.length > 0) {
        problems.push(...rowProblems);
        notImported.set(key, null);
        return;
      }
      skipped.push({ line, name, reason });
      if (!notImported.has(key)) notImported.set(key, reason);
    };
    if (type === 'variable' || type === 'muuttuva') {
      skip('variable');
      continue;
    }
    if (type !== 'fixed' && type !== 'kiintea') {
      rowProblems.push({ line, column: headers.type, code: get('type') === '' ? 'required' : 'unknownValue', value: get('type') });
    }
    if (!included) {
      skip('excluded');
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
    const fileNotes = get('notes').replace(CONTROL, '');
    const notes = fileNotes.slice(0, LIMITS.notes);
    const categoryName = get('category').replace(CONTROL, '').slice(0, LIMITS.name);

    if (rowProblems.length > 0 || amount === null || !months || paymentMonth === null || vat === null) {
      problems.push(...rowProblems);
      notImported.set(key, null);
      continue;
    }
    // VAT rates have up to four decimals: 25.5 % is 255 000 millionths.
    const paid = options.addVat && !includesVat ? mulDivRound(amount, 1_000_000 + vat, 1_000_000) : amount;
    if (paid > LIMITS.maxAmount) {
      problems.push({ line, column: headers.amount, code: 'invalidAmount', value: rawAmount });
      notImported.set(key, null);
      continue;
    }
    if (seen.has(key)) {
      // Two expenses of the same name cannot both be matched again later: the first one is imported.
      skipped.push({ line, name, reason: 'duplicate' });
      continue;
    }
    seen.add(key);

    const fileCategory = resolveCategory(categoryName);
    const frequency = months === 12 ? 'yearly' : 'monthly';
    const interval = months === 12 ? 1 : months;
    const existing = earlier.get(key)?.[0] ?? null;
    let item: PlannedItem;
    const changes: ExpenseChange[] = [];
    if (existing) {
      // The file decides the name, amount, schedule, category and notes; the plan keeps the day of the month, the
      // weekend rule, the end, the scenario and the scenarios that leave the payment out. An empty category or notes
      // in the file keeps the payment's own.
      let { date, recurrence } = existing;
      const reschedule = !fitsSchedule(existing, months, paymentMonth);
      if (reschedule) {
        date = firstPaymentDate(options.openingDate, months, paymentMonth, ymd(existing.date).day);
        // A payment that is in the file is still being paid: an end before the new first payment is dropped.
        recurrence = { ...recurrence, frequency, interval, until: recurrence.until !== '' && recurrence.until < date ? '' : recurrence.until };
      }
      const categoryId = fileCategory ?? existing.categoryId;
      const itemNotes = notes === '' ? existing.notes : notes;
      if (existing.name !== name) changes.push('name');
      if (existing.amount !== paid) changes.push('amount');
      if (reschedule) changes.push('schedule');
      if (existing.categoryId !== categoryId) changes.push('category');
      if (existing.notes !== itemNotes) changes.push('notes');
      item = { ...existing, name, amount: paid, date, recurrence, categoryId, notes: itemNotes, sourceRef: name };
    } else {
      item = {
        id: newId(),
        version: 1,
        createdAt: now,
        updatedAt: now,
        name,
        direction: 'out',
        amount: paid,
        date: firstPaymentDate(options.openingDate, months, paymentMonth, options.dayOfMonth),
        recurrence: { frequency, interval, until: '', count: 0, weekend: 'none' },
        categoryId: fileCategory,
        scenarioId: null,
        notes,
        source: 'expense-calculator',
        sourceRef: name,
      };
    }
    rows.push({
      line,
      action: existing ? (changes.length > 0 ? 'update' : 'unchanged') : 'create',
      item,
      existing,
      changes,
      period: months === 1 ? 'monthly' : months === 3 ? 'quarterly' : 'annual',
      paymentMonth,
      fileAmount: amount,
      vatRate: vat,
      notesCut: fileNotes.length > LIMITS.notes,
      vat: vat === 0 ? 'none' : includesVat ? 'included' : options.addVat ? 'added' : 'asWritten',
      categoryName,
      newCategory: item.categoryId?.startsWith('new:') ?? false,
    });
  }

  const stale: StalePayment[] = [];
  for (const [key, items] of earlier) {
    if (seen.has(key)) {
      // The oldest one is updated; the others were imported twice by earlier versions.
      for (const item of items.slice(1)) stale.push({ item, reason: 'duplicate' });
      continue;
    }
    const reason = notImported.get(key);
    // An expense whose row has a problem is not listed: the file does not say what to do with it.
    if (reason === null) continue;
    for (const item of items) stale.push({ item, reason: reason ?? 'notInFile' });
  }
  stale.sort((a, b) => a.item.name.localeCompare(b.item.name));
  return {
    format,
    rows,
    problems,
    skipped,
    stale,
    newCategories: created.filter((c) => rows.some((r) => r.item.categoryId === `new:out:${c.name.toLocaleLowerCase()}`)),
    total: records.length - 1,
  };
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

/** True when a payment that repeats every `months` months has no dates left from `today` on. */
function hasEnded(item: PlannedItem, months: number, today: string): boolean {
  // One whole period from today or the first payment always has a date, unless the payment has ended. The three days
  // are for the weekend rule.
  const end = addDays(addMonths(maxDate(today, item.date), months), 3);
  return occurrences(item.date, item.recurrence, today, end).length === 0;
}

const PERIOD_WORDS: Record<Language, Record<'monthly' | 'quarterly' | 'annual', string>> = {
  en: { monthly: 'monthly', quarterly: 'quarterly', annual: 'annual' },
  fi: { monthly: 'kuukausittain', quarterly: 'neljännesvuosittain', annual: 'vuosittain' },
};

/**
 * The plan's recurring payments as Expense Calculator's expense CSV. Amounts are as paid (VAT 0 %, "includes VAT"),
 * so Expense Calculator counts them in full. Returns the file and the number of payments that were left out: those it
 * cannot take, and those that have ended before today.
 */
export function exportExpenseCalculatorCsv(
  items: readonly PlannedItem[],
  categories: readonly Category[],
  language: Language,
  today: string,
): { csv: string; exported: number; left: number } {
  const yes = language === 'fi' ? 'kyllä' : 'yes';
  const fixed = language === 'fi' ? 'kiinteä' : 'fixed';
  const rows: string[][] = [];
  let left = 0;
  for (const item of [...items].sort((a, b) => a.name.localeCompare(b.name))) {
    if (item.direction !== 'out' || item.scenarioId !== null) continue;
    const period = expensePeriodOf(item);
    if (!period || hasEnded(item, monthsOf(item.recurrence), today)) {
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
