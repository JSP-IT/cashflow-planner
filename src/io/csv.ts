// CSV import and export of planned payments, actual payments and the forecast. The formats are documented in
// docs/csv-format.md.
//
// Import reads RFC 4180 files with a comma, semicolon or tab as the delimiter (detected from the header line), with
// or without a byte order mark. Columns are found by their header, in English or Finnish, in any order. Every row is
// checked; rows with problems are listed with their line numbers and skipped, and nothing is imported before the user
// has seen the result.
//
// Export writes UTF-8 with a byte order mark, so spreadsheet programs open Finnish letters correctly: semicolons and
// decimal commas in Finnish, commas and decimal points in English. Dates are ISO dates (2026-12-31) in both. Cells that
// a spreadsheet would run as a formula get a leading apostrophe, which the import removes again.

import { parseDate } from '../domain/dates';
import { newId, nowIso } from '../domain/ids';
import { formatMoneyInput, parseDecimal, parseMoney, parseSignedMoney } from '../domain/money';
import {
  LIMITS,
  type Actual,
  type Category,
  type Direction,
  type Frequency,
  type Language,
  type PlannedItem,
  type Recurrence,
  type Scenario,
  type Source,
  type WeekendRule,
} from '../domain/types';
import type { Forecast } from '../forecast/forecast';
import { BOM, stripBom } from './files';

export type Delimiter = ',' | ';' | '\t';

export const MAX_CSV_BYTES = 2 * 1024 * 1024;
export const MAX_CSV_ROWS = 5000;

export class CsvFormatError extends Error {
  constructor(
    readonly code: 'empty' | 'tooLarge' | 'unclosedQuote' | 'missingColumn' | 'tooManyRows',
    readonly column = '',
  ) {
    super(column ? `${code}: ${column}` : code);
  }
}

/** Detects the delimiter from the first line: the most frequent of ; , and tab outside quotes. */
export function detectDelimiter(text: string): Delimiter {
  const counts: Record<Delimiter, number> = { ',': 0, ';': 0, '\t': 0 };
  let quoted = false;
  for (const ch of text) {
    if (ch === '"') quoted = !quoted;
    else if (!quoted && (ch === '\n' || ch === '\r')) break;
    else if (!quoted && (ch === ',' || ch === ';' || ch === '\t')) counts[ch]++;
  }
  if (counts[';'] >= counts[','] && counts[';'] >= counts['\t'] && counts[';'] > 0) return ';';
  if (counts['\t'] > counts[',']) return '\t';
  return ',';
}

export interface CsvRecord {
  line: number;
  fields: string[];
}

/** Splits CSV text into records of fields. Each record carries the line number where it starts. */
export function parseCsv(input: string, delimiter?: Delimiter): CsvRecord[] {
  const src = stripBom(input);
  const d = delimiter ?? detectDelimiter(src);
  const records: CsvRecord[] = [];
  let fields: string[] = [];
  let field = '';
  let quoted = false;
  let line = 1;
  let recordLine = 1;
  let i = 0;
  while (i < src.length) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i += 2;
          continue;
        }
        quoted = false;
      } else {
        if (ch === '\n') line++;
        field += ch;
      }
      i++;
      continue;
    }
    if (ch === '"' && field === '') {
      quoted = true;
    } else if (ch === d) {
      fields.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      fields.push(field);
      records.push({ line: recordLine, fields });
      fields = [];
      field = '';
      if (ch === '\r' && src[i + 1] === '\n') i++;
      line++;
      recordLine = line;
    } else {
      field += ch;
    }
    i++;
  }
  if (quoted) throw new CsvFormatError('unclosedQuote');
  if (field !== '' || fields.length > 0) {
    fields.push(field);
    records.push({ line: recordLine, fields });
  }
  return records.filter((r) => r.fields.some((f) => f.trim() !== ''));
}

/** A header in a comparable form: lower case, without accents, words joined with "_". "Päättyy" is "paattyy". */
export function normalizeHeader(header: string): string {
  return header
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
}

/** Quotes a field when needed; values a spreadsheet would run as a formula get a leading apostrophe. */
export function csvField(value: string, delimiter: Delimiter): string {
  let s = value;
  // A plain negative number ("-1000,00") is not a formula, and stays a number in the spreadsheet.
  if (/^[=+\-@\t\r]/.test(s) && !/^-\d+([.,]\d+)?$/.test(s)) s = `'${s}`;
  return /["\r\n]/.test(s) || s.includes(delimiter) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Removes the apostrophe that the export adds in front of formula-like values. */
export function unescapeField(value: string): string {
  return /^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value;
}

export function delimiterFor(language: Language): Delimiter {
  return language === 'fi' ? ';' : ',';
}

/** A CSV file: a byte order mark, a header line and rows, with CRLF line ends. */
export function toCsv(header: string[], rows: string[][], delimiter: Delimiter): string {
  return BOM + [header, ...rows].map((r) => r.map((f) => csvField(f, delimiter)).join(delimiter)).join('\r\n') + '\r\n';
}

/** A problem in a row of an imported file: the line number, the column and what is wrong. */
export interface RowProblem {
  line: number;
  column: string;
  code: 'required' | 'invalidAmount' | 'invalidDate' | 'invalidNumber' | 'unknownValue' | 'tooLong' | 'unknownScenario' | 'untilBeforeDate';
  value: string;
}

export interface ImportResult<T> {
  rows: T[];
  problems: RowProblem[];
  /** Category names that do not exist yet and will be created, with their direction. */
  newCategories: { name: string; direction: Direction }[];
  /** The number of data rows in the file. */
  total: number;
}

/** Column lookup by header aliases. */
class Columns<C extends string> {
  private readonly index = new Map<C, number>();

  constructor(header: string[], aliases: Record<string, C>) {
    header.forEach((h, i) => {
      const column = aliases[normalizeHeader(unescapeField(h))];
      if (column && !this.index.has(column)) this.index.set(column, i);
    });
  }

  has(column: C): boolean {
    return this.index.has(column);
  }

  get(record: CsvRecord, column: C): string {
    const i = this.index.get(column);
    return i === undefined ? '' : unescapeField(record.fields[i] ?? '').trim();
  }
}

function checkSize(text: string): CsvRecord[] {
  if (text.length > MAX_CSV_BYTES) throw new CsvFormatError('tooLarge');
  const records = parseCsv(text);
  if (records.length < 1) throw new CsvFormatError('empty');
  if (records.length - 1 > MAX_CSV_ROWS) throw new CsvFormatError('tooManyRows');
  return records;
}

const words = <T extends string>(map: Record<T, string[]>) => {
  const lookup = new Map<string, T>();
  for (const [value, list] of Object.entries(map) as [T, string[]][]) for (const w of list) lookup.set(normalizeHeader(w), value);
  return (s: string): T | undefined => lookup.get(normalizeHeader(s));
};

export const DIRECTION_WORDS: Record<Language, Record<Direction, string>> = {
  en: { in: 'income', out: 'payment' },
  fi: { in: 'tulo', out: 'meno' },
};
const readDirection = words<Direction>({
  in: ['income', 'in', 'inflow', 'receipt', 'tulo', 'tulot', 'sisaan', 'saapuva'],
  out: ['payment', 'out', 'outflow', 'expense', 'cost', 'meno', 'menot', 'maksu', 'ulos', 'lahteva', 'kulu'],
});

const FREQUENCY_WORDS: Record<Language, Record<Frequency, string>> = {
  en: { once: 'once', weekly: 'weekly', monthly: 'monthly', yearly: 'yearly' },
  fi: { once: 'kerran', weekly: 'viikoittain', monthly: 'kuukausittain', yearly: 'vuosittain' },
};
const readFrequency = words<Frequency | 'quarterly'>({
  once: ['once', 'one-off', 'none', 'kerran', 'kertaluonteinen', 'ei'],
  weekly: ['weekly', 'week', 'viikoittain', 'viikko'],
  monthly: ['monthly', 'month', 'kuukausittain', 'kuukausi'],
  quarterly: ['quarterly', 'quarter', 'neljannesvuosittain', 'neljannesvuosi'],
  yearly: ['yearly', 'annual', 'annually', 'year', 'vuosittain', 'vuosi'],
});

const WEEKEND_WORDS: Record<Language, Record<WeekendRule, string>> = {
  en: { none: 'none', previous: 'previous weekday', next: 'next weekday' },
  fi: { none: 'ei siirtoa', previous: 'edellinen arkipäivä', next: 'seuraava arkipäivä' },
};
const readWeekend = words<WeekendRule>({
  none: ['none', 'no', 'ei', 'ei siirtoa', ''],
  previous: ['previous', 'previous weekday', 'before', 'edellinen', 'edellinen arkipaiva', 'aiemmin'],
  next: ['next', 'next weekday', 'after', 'seuraava', 'seuraava arkipaiva', 'myohemmin'],
});

// Planned payments

type ItemColumn = 'name' | 'direction' | 'amount' | 'date' | 'repeat' | 'every' | 'until' | 'count' | 'weekend' | 'category' | 'scenario' | 'notes';

const ITEM_HEADERS: Record<Language, Record<ItemColumn, string>> = {
  en: {
    name: 'Name',
    direction: 'Direction',
    amount: 'Amount',
    date: 'Date',
    repeat: 'Repeat',
    every: 'Every',
    until: 'Until',
    count: 'Occurrences',
    weekend: 'Weekend',
    category: 'Category',
    scenario: 'Scenario',
    notes: 'Notes',
  },
  fi: {
    name: 'Nimi',
    direction: 'Suunta',
    amount: 'Summa',
    date: 'Päivä',
    repeat: 'Toisto',
    every: 'Välein',
    until: 'Päättyy',
    count: 'Kertoja',
    weekend: 'Viikonloppu',
    category: 'Kategoria',
    scenario: 'Skenaario',
    notes: 'Muistiinpanot',
  },
};

const ITEM_ALIASES: Record<string, ItemColumn> = {
  ...aliasesOf(ITEM_HEADERS),
  description: 'name',
  selite: 'name',
  kuvaus: 'name',
  type: 'direction',
  tyyppi: 'direction',
  sum: 'amount',
  maara: 'amount',
  first_date: 'date',
  start_date: 'date',
  due_date: 'date',
  paivamaara: 'date',
  erapaiva: 'date',
  alkaa: 'date',
  frequency: 'repeat',
  toistuvuus: 'repeat',
  interval: 'every',
  end_date: 'until',
  paattymispaiva: 'until',
  count: 'count',
  times: 'count',
  lukumaara: 'count',
  notes: 'notes',
  lisatiedot: 'notes',
};

function aliasesOf<C extends string>(headers: Record<Language, Record<C, string>>): Record<string, C> {
  const result: Record<string, C> = {};
  for (const language of ['en', 'fi'] as const) for (const [column, header] of Object.entries(headers[language]) as [C, string][]) result[normalizeHeader(header)] = column;
  return result;
}

interface ImportContext {
  categories: readonly Category[];
  scenarios: readonly Scenario[];
  source?: Source;
}

/** Finds a category by name (in any case) and direction, or plans a new one. */
class CategoryResolver {
  readonly created: { name: string; direction: Direction }[] = [];

  constructor(private readonly categories: readonly Category[]) {}

  resolve(name: string, direction: Direction): string | null {
    if (name === '') return null;
    const key = name.toLocaleLowerCase();
    const found = this.categories.find((c) => c.direction === direction && c.name.toLocaleLowerCase() === key);
    if (found) return found.id;
    if (!this.created.some((c) => c.direction === direction && c.name.toLocaleLowerCase() === key)) this.created.push({ name, direction });
    return `new:${direction}:${key}`;
  }
}

/** Replaces the placeholders of new categories with the ids of the created categories. */
export function createImportedCategories(newCategories: { name: string; direction: Direction }[]): { categories: Category[]; ids: Map<string, string> } {
  const now = nowIso();
  const ids = new Map<string, string>();
  const categories = newCategories.map(({ name, direction }) => {
    const id = newId();
    ids.set(`new:${direction}:${name.toLocaleLowerCase()}`, id);
    return { id, version: 1, createdAt: now, updatedAt: now, name, direction };
  });
  return { categories, ids };
}

export function withCategoryIds<T extends { categoryId: string | null }>(rows: T[], ids: Map<string, string>): T[] {
  return rows.map((r) => (r.categoryId?.startsWith('new:') ? { ...r, categoryId: ids.get(r.categoryId) ?? null } : r));
}

/** Reads the amount and direction of a row: a positive amount and a direction, or a signed amount without one. */
function amountAndDirection(
  get: (c: 'amount' | 'direction') => string,
  hasDirection: boolean,
  line: number,
  problems: RowProblem[],
  headers: { amount: string; direction: string },
): { amount: number; direction: Direction } | null {
  const rawAmount = get('amount');
  const rawDirection = get('direction');
  if (rawAmount === '') {
    problems.push({ line, column: headers.amount, code: 'required', value: '' });
    return null;
  }
  if (hasDirection && rawDirection !== '') {
    const direction = rawDirection === '+' ? 'in' : rawDirection === '-' ? 'out' : readDirection(rawDirection);
    const amount = parseMoney(rawAmount);
    if (!direction) problems.push({ line, column: headers.direction, code: 'unknownValue', value: rawDirection });
    if (amount === null) problems.push({ line, column: headers.amount, code: 'invalidAmount', value: rawAmount });
    return direction && amount !== null ? { amount, direction } : null;
  }
  const signed = parseSignedMoney(rawAmount);
  if (signed === null || Math.abs(signed) > LIMITS.maxAmount) {
    problems.push({ line, column: headers.amount, code: 'invalidAmount', value: rawAmount });
    return null;
  }
  return { amount: Math.abs(signed), direction: signed < 0 ? 'out' : 'in' };
}

function text(value: string, max: number, line: number, column: string, problems: RowProblem[], required = false): string {
  if (required && value === '') problems.push({ line, column, code: 'required', value });
  if (value.length > max) problems.push({ line, column, code: 'tooLong', value: value.slice(0, 40) });
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, '');
}

/** Reads planned payments from CSV. Throws CsvFormatError when the file cannot be read at all. */
export function importItemsCsv(input: string, context: ImportContext, language: Language): ImportResult<PlannedItem> {
  const records = checkSize(input);
  const cols = new Columns(records[0]!.fields, ITEM_ALIASES);
  const headers = ITEM_HEADERS[language];
  for (const required of ['name', 'amount', 'date'] as const) if (!cols.has(required)) throw new CsvFormatError('missingColumn', headers[required]);
  const categories = new CategoryResolver(context.categories);
  const problems: RowProblem[] = [];
  const rows: PlannedItem[] = [];
  const now = nowIso();
  for (const record of records.slice(1)) {
    const line = record.line;
    const rowProblems: RowProblem[] = [];
    const get = (c: ItemColumn) => cols.get(record, c);
    const name = text(get('name'), LIMITS.name, line, headers.name, rowProblems, true);
    const notes = text(get('notes'), LIMITS.notes, line, headers.notes, rowProblems);
    const money = amountAndDirection(get, cols.has('direction'), line, rowProblems, headers);
    const date = parseDate(get('date'));
    if (date === null) rowProblems.push({ line, column: headers.date, code: get('date') === '' ? 'required' : 'invalidDate', value: get('date') });

    const rawRepeat = get('repeat');
    const repeat = rawRepeat === '' ? 'once' : readFrequency(rawRepeat);
    if (!repeat) rowProblems.push({ line, column: headers.repeat, code: 'unknownValue', value: rawRepeat });
    const rawEvery = get('every');
    let interval = rawEvery === '' ? (repeat === 'quarterly' ? 3 : 1) : parseDecimal(rawEvery, 0);
    if (interval === null || interval < 1 || interval > LIMITS.interval) {
      rowProblems.push({ line, column: headers.every, code: 'invalidNumber', value: rawEvery });
      interval = 1;
    } else if (repeat === 'quarterly' && rawEvery !== '') {
      interval *= 3;
      if (interval > LIMITS.interval) rowProblems.push({ line, column: headers.every, code: 'invalidNumber', value: rawEvery });
    }
    const rawUntil = get('until');
    const until = rawUntil === '' ? '' : parseDate(rawUntil);
    if (until === null) rowProblems.push({ line, column: headers.until, code: 'invalidDate', value: rawUntil });
    else if (until !== '' && date !== null && until < date) rowProblems.push({ line, column: headers.until, code: 'untilBeforeDate', value: rawUntil });
    const rawCount = get('count');
    const count = rawCount === '' ? 0 : parseDecimal(rawCount, 0);
    if (count === null || count < 0 || count > LIMITS.count) rowProblems.push({ line, column: headers.count, code: 'invalidNumber', value: rawCount });
    const rawWeekend = get('weekend');
    const weekend = readWeekend(rawWeekend);
    if (!weekend) rowProblems.push({ line, column: headers.weekend, code: 'unknownValue', value: rawWeekend });

    const rawScenario = get('scenario');
    let scenarioId: string | null = null;
    if (rawScenario !== '') {
      const key = rawScenario.toLocaleLowerCase();
      const found = context.scenarios.find((s) => s.name.toLocaleLowerCase() === key);
      // The base plan's name means "every scenario", as in the export.
      if (!found) rowProblems.push({ line, column: headers.scenario, code: 'unknownScenario', value: rawScenario });
      else if (found.id !== 'base') scenarioId = found.id;
    }
    const categoryName = text(get('category'), LIMITS.name, line, headers.category, rowProblems);

    if (rowProblems.length > 0 || !money || date === null || !repeat || until === null || count === null || !weekend) {
      problems.push(...rowProblems);
      continue;
    }
    const frequency: Frequency = repeat === 'quarterly' ? 'monthly' : repeat;
    const recurrence: Recurrence = { frequency, interval: frequency === 'once' ? 1 : interval, until: frequency === 'once' ? '' : until, count: frequency === 'once' ? 0 : count, weekend };
    rows.push({
      id: newId(),
      version: 1,
      createdAt: now,
      updatedAt: now,
      name,
      direction: money.direction,
      amount: money.amount,
      date,
      recurrence,
      categoryId: categories.resolve(categoryName, money.direction),
      scenarioId,
      notes,
      source: context.source ?? 'csv',
      sourceRef: '',
    });
  }
  return { rows, problems, newCategories: categories.created.filter((c) => rows.some((r) => r.categoryId === `new:${c.direction}:${c.name.toLocaleLowerCase()}`)), total: records.length - 1 };
}

const nameOf = (list: readonly { id: string; name: string }[], id: string | null) => (id === null ? '' : (list.find((x) => x.id === id)?.name ?? ''));

/** Planned payments as CSV, in the language's format. Items of every scenario have an empty scenario. */
export function exportItemsCsv(items: readonly PlannedItem[], categories: readonly Category[], scenarios: readonly Scenario[], language: Language): string {
  const h = ITEM_HEADERS[language];
  const d = delimiterFor(language);
  const rows = [...items]
    .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name))
    .map((item) => {
      const once = item.recurrence.frequency === 'once';
      return [
        item.name,
        DIRECTION_WORDS[language][item.direction],
        formatMoneyInput(item.amount, language),
        item.date,
        FREQUENCY_WORDS[language][item.recurrence.frequency],
        once ? '' : String(item.recurrence.interval),
        once ? '' : item.recurrence.until,
        once || item.recurrence.count === 0 ? '' : String(item.recurrence.count),
        WEEKEND_WORDS[language][item.recurrence.weekend],
        nameOf(categories, item.categoryId),
        nameOf(scenarios, item.scenarioId),
        item.notes,
      ];
    });
  return toCsv(Object.values(h), rows, d);
}

// Actual payments

type ActualColumn = 'date' | 'name' | 'direction' | 'amount' | 'category' | 'notes';

const ACTUAL_HEADERS: Record<Language, Record<ActualColumn, string>> = {
  en: { date: 'Date', name: 'Name', direction: 'Direction', amount: 'Amount', category: 'Category', notes: 'Notes' },
  fi: { date: 'Päivä', name: 'Nimi', direction: 'Suunta', amount: 'Summa', category: 'Kategoria', notes: 'Muistiinpanot' },
};

const ACTUAL_ALIASES: Record<string, ActualColumn> = {
  ...aliasesOf(ACTUAL_HEADERS),
  booking_date: 'date',
  value_date: 'date',
  payment_date: 'date',
  paivamaara: 'date',
  kirjauspaiva: 'date',
  arvopaiva: 'date',
  maksupaiva: 'date',
  description: 'name',
  payee: 'name',
  payer: 'name',
  counterparty: 'name',
  selite: 'name',
  saaja: 'name',
  maksaja: 'name',
  saaja_maksaja: 'name',
  kuvaus: 'name',
  type: 'direction',
  tyyppi: 'direction',
  maara: 'amount',
  maara_eur: 'amount',
  amount_eur: 'amount',
  viesti: 'notes',
  message: 'notes',
  reference: 'notes',
  lisatiedot: 'notes',
};

/**
 * Reads actual payments from CSV: the application's own export, or a bank statement saved as CSV with a date, a
 * description and a signed amount (negative for payments).
 */
export function importActualsCsv(input: string, context: Pick<ImportContext, 'categories'>, language: Language): ImportResult<Actual> {
  const records = checkSize(input);
  const cols = new Columns(records[0]!.fields, ACTUAL_ALIASES);
  const headers = ACTUAL_HEADERS[language];
  for (const required of ['date', 'amount'] as const) if (!cols.has(required)) throw new CsvFormatError('missingColumn', headers[required]);
  const categories = new CategoryResolver(context.categories);
  const problems: RowProblem[] = [];
  const rows: Actual[] = [];
  const now = nowIso();
  for (const record of records.slice(1)) {
    const line = record.line;
    const rowProblems: RowProblem[] = [];
    const get = (c: ActualColumn) => cols.get(record, c);
    const date = parseDate(get('date'));
    if (date === null) rowProblems.push({ line, column: headers.date, code: get('date') === '' ? 'required' : 'invalidDate', value: get('date') });
    const money = amountAndDirection(get, cols.has('direction'), line, rowProblems, headers);
    const name = text(get('name'), LIMITS.name, line, headers.name, rowProblems, cols.has('name'));
    const notes = text(get('notes'), LIMITS.notes, line, headers.notes, rowProblems);
    const categoryName = text(get('category'), LIMITS.name, line, headers.category, rowProblems);
    if (rowProblems.length > 0 || date === null || !money) {
      problems.push(...rowProblems);
      continue;
    }
    rows.push({
      id: newId(),
      version: 1,
      createdAt: now,
      updatedAt: now,
      date,
      name: name || (language === 'fi' ? (money.direction === 'in' ? 'Tulo' : 'Meno') : money.direction === 'in' ? 'Income' : 'Payment'),
      direction: money.direction,
      amount: money.amount,
      categoryId: categories.resolve(categoryName, money.direction),
      notes,
      source: 'csv',
      sourceRef: '',
    });
  }
  return { rows, problems, newCategories: categories.created.filter((c) => rows.some((r) => r.categoryId === `new:${c.direction}:${c.name.toLocaleLowerCase()}`)), total: records.length - 1 };
}

export function exportActualsCsv(actuals: readonly Actual[], categories: readonly Category[], language: Language): string {
  const rows = [...actuals]
    .sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name))
    .map((a) => [a.date, a.name, DIRECTION_WORDS[language][a.direction], formatMoneyInput(a.amount, language), nameOf(categories, a.categoryId), a.notes]);
  return toCsv(Object.values(ACTUAL_HEADERS[language]), rows, delimiterFor(language));
}

// Forecast

const FORECAST_HEADERS: Record<Language, string[]> = {
  en: ['Period', 'Start', 'End', 'Opening balance', 'Income', 'Payments', 'Net', 'Closing balance', 'Lowest balance', 'Lowest on', 'Status'],
  fi: ['Jakso', 'Alku', 'Loppu', 'Alkusaldo', 'Tulot', 'Menot', 'Netto', 'Loppusaldo', 'Alin saldo', 'Alin päivä', 'Tila'],
};

const STATUS_WORDS: Record<Language, Record<'ok' | 'low' | 'negative', string>> = {
  en: { ok: 'ok', low: 'below minimum', negative: 'negative' },
  fi: { ok: 'ok', low: 'alle minimin', negative: 'negatiivinen' },
};

/** The forecast's periods as CSV: one row per month or week. */
export function exportForecastCsv(forecast: Forecast, language: Language): string {
  const m = (cents: number) => formatMoneyInput(cents, language);
  const rows = forecast.periods.map((p) => [
    p.key,
    p.start,
    p.end,
    m(p.opening),
    m(p.inflow),
    m(p.outflow),
    m(p.net),
    m(p.closing),
    m(p.lowest),
    p.lowestDate,
    STATUS_WORDS[language][p.status],
  ]);
  return toCsv(FORECAST_HEADERS[language], rows, delimiterFor(language));
}
