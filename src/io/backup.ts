// JSON backups of all data. Restoring validates every field, drops unknown ones and refuses the whole file when
// anything is wrong, so a damaged or hand-edited backup never leaves half-restored data behind.
//
// The format is documented in docs/backup-format.md. In server mode the server checks every change and every restored
// backup with the same functions.

import { isPlanDate } from '../domain/dates.ts';
import { stripBom } from './text.ts';
import { APP_ID_PATTERN, ID_PATTERN, SUITE_ID_PATTERN } from '../domain/ids.ts';
import {
  BASE_SCENARIO_ID,
  CURRENCIES,
  DIRECTIONS,
  FREQUENCIES,
  GRANULARITIES,
  LANGUAGES,
  LIMITS,
  SOURCES,
  WEEKEND_RULES,
  type Actual,
  type AppData,
  type Category,
  type PaymentRef,
  type PlannedItem,
  type RecordMeta,
  type Recurrence,
  type Scenario,
  type Settings,
  type SourceLink,
} from '../domain/types.ts';

export const BACKUP_FORMAT = 'cashflow-planner-backup';
export const BACKUP_VERSION = 1;
/** The largest backup file that is read. */
export const MAX_BACKUP_BYTES = 20 * 1024 * 1024;

export interface Backup extends AppData {
  format: typeof BACKUP_FORMAT;
  /** The format version under the name of the JSP-IT interoperability standard. */
  formatVersion: number;
  /** The same format version under its original name, for readers of the first release. */
  version: number;
  app: 'cashflow-planner';
  exportedAt: string;
}

export function createBackup(data: AppData, now = new Date()): Backup {
  return {
    format: BACKUP_FORMAT,
    formatVersion: BACKUP_VERSION,
    version: BACKUP_VERSION,
    app: 'cashflow-planner',
    exportedAt: now.toISOString(),
    settings: data.settings,
    categories: data.categories,
    scenarios: data.scenarios,
    items: data.items,
    actuals: data.actuals,
    links: data.links,
  };
}

export function backupFileName(date: string): string {
  return `cashflow-backup-${date}.json`;
}

/** A problem in a backup file, with the path of the field, for example "items[2].recurrence.interval". */
export class BackupError extends Error {
  readonly code: 'notJson' | 'notBackup' | 'newerVersion' | 'tooLarge' | 'invalid';
  readonly path: string;

  constructor(code: BackupError['code'], path = '') {
    super(path ? `${code} at ${path}` : code);
    this.code = code;
    this.path = path;
  }
}

type Obj = Record<string, unknown>;

// No parameter properties here: the server runs this module with Node's type stripping, which allows only erasable
// TypeScript syntax.
class Reader {
  private readonly value: Obj;
  readonly path: string;

  constructor(value: Obj, path: string) {
    this.value = value;
    this.path = path;
  }

  static of(value: unknown, path: string): Reader {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new BackupError('invalid', path);
    return new Reader(value as Obj, path);
  }

  at(key: string): string {
    return this.path ? `${this.path}.${key}` : key;
  }

  raw(key: string): unknown {
    return this.value[key];
  }

  string(key: string, max: number, pattern?: RegExp): string {
    const v = this.value[key];
    if (typeof v !== 'string' || v.length > max || (pattern && !pattern.test(v))) throw new BackupError('invalid', this.at(key));
    return v;
  }

  /** Text without control characters other than line breaks and tabs. */
  text(key: string, max: number, multiline = false): string {
    const v = this.string(key, max);
    // eslint-disable-next-line no-control-regex
    if ((multiline ? /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/ : /[\x00-\x1f\x7f]/).test(v)) throw new BackupError('invalid', this.at(key));
    return v;
  }

  id(key: string): string {
    return this.string(key, 64, ID_PATTERN);
  }

  optionalId(key: string): string | null {
    return this.value[key] === null ? null : this.id(key);
  }

  date(key: string, allowEmpty = false): string {
    const v = this.string(key, 10);
    if (allowEmpty && v === '') return v;
    if (!isPlanDate(v)) throw new BackupError('invalid', this.at(key));
    return v;
  }

  timestamp(key: string): string {
    const v = this.string(key, 40);
    if (!/^\d{4}-\d{2}-\d{2}T/.test(v) || Number.isNaN(Date.parse(v))) throw new BackupError('invalid', this.at(key));
    return v;
  }

  int(key: string, min: number, max: number): number {
    const v = this.value[key];
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < min || v > max) throw new BackupError('invalid', this.at(key));
    return v;
  }

  boolean(key: string): boolean {
    const v = this.value[key];
    if (typeof v !== 'boolean') throw new BackupError('invalid', this.at(key));
    return v;
  }

  oneOf<T extends string>(key: string, values: readonly T[]): T {
    const v = this.value[key];
    if (typeof v !== 'string' || !(values as readonly string[]).includes(v)) throw new BackupError('invalid', this.at(key));
    return v as T;
  }

  array<T>(key: string, max: number, read: (item: unknown, path: string) => T): T[] {
    const v = this.value[key];
    if (!Array.isArray(v) || v.length > max) throw new BackupError('invalid', this.at(key));
    return v.map((item, i) => read(item, `${this.at(key)}[${i}]`));
  }

  meta(): RecordMeta {
    return { id: this.id('id'), version: this.int('version', 1, Number.MAX_SAFE_INTEGER), createdAt: this.timestamp('createdAt'), updatedAt: this.timestamp('updatedAt') };
  }
}

export function readSettings(value: unknown, path = 'settings'): Settings {
  const r = Reader.of(value, path);
  const settings: Settings = {
    version: r.int('version', 1, Number.MAX_SAFE_INTEGER),
    updatedAt: r.timestamp('updatedAt'),
    language: r.oneOf('language', LANGUAGES),
    currency: r.oneOf('currency', CURRENCIES),
    companyName: r.text('companyName', LIMITS.companyName),
    openingBalance: r.int('openingBalance', -LIMITS.maxBalance, LIMITS.maxBalance),
    openingDate: r.date('openingDate'),
    horizonMonths: r.int('horizonMonths', LIMITS.minHorizon, LIMITS.maxHorizon),
    minimumBalance: r.int('minimumBalance', 0, LIMITS.maxBalance),
    actualsThrough: r.date('actualsThrough', true),
    activeScenarioId: r.id('activeScenarioId'),
    granularity: r.oneOf('granularity', GRANULARITIES),
  };
  return settings;
}

function readCategory(value: unknown, path: string): Category {
  const r = Reader.of(value, path);
  return { ...r.meta(), name: nonEmpty(r, 'name', LIMITS.name), direction: r.oneOf('direction', DIRECTIONS) };
}

function nonEmpty(r: Reader, key: string, max: number): string {
  const v = r.text(key, max);
  if (v.trim() === '') throw new BackupError('invalid', r.at(key));
  return v;
}

function readScenario(value: unknown, path: string): Scenario {
  const r = Reader.of(value, path);
  return {
    ...r.meta(),
    name: nonEmpty(r, 'name', LIMITS.name),
    description: r.text('description', LIMITS.description, true),
    color: r.int('color', 0, 7),
    incomeChange: r.int('incomeChange', LIMITS.minChange, LIMITS.maxChange),
    expenseChange: r.int('expenseChange', LIMITS.minChange, LIMITS.maxChange),
    incomeDelayDays: r.int('incomeDelayDays', 0, LIMITS.maxDelayDays),
    expenseDelayDays: r.int('expenseDelayDays', 0, LIMITS.maxDelayDays),
    excludedItemIds: r.array('excludedItemIds', LIMITS.items, (v, p) => {
      if (typeof v !== 'string' || !ID_PATTERN.test(v)) throw new BackupError('invalid', p);
      return v;
    }),
  };
}

function readRecurrence(value: unknown, path: string): Recurrence {
  const r = Reader.of(value, path);
  return {
    frequency: r.oneOf('frequency', FREQUENCIES),
    interval: r.int('interval', 1, LIMITS.interval),
    until: r.date('until', true),
    count: r.int('count', 0, LIMITS.count),
    weekend: r.oneOf('weekend', WEEKEND_RULES),
  };
}

function readItem(value: unknown, path: string): PlannedItem {
  const r = Reader.of(value, path);
  const item: PlannedItem = {
    ...r.meta(),
    name: nonEmpty(r, 'name', LIMITS.name),
    direction: r.oneOf('direction', DIRECTIONS),
    amount: r.int('amount', 0, LIMITS.maxAmount),
    date: r.date('date'),
    recurrence: readRecurrence(r.raw('recurrence'), r.at('recurrence')),
    categoryId: r.optionalId('categoryId'),
    scenarioId: r.optionalId('scenarioId'),
    notes: r.text('notes', LIMITS.notes, true),
    source: r.oneOf('source', SOURCES),
    sourceRef: r.text('sourceRef', LIMITS.sourceRef),
  };
  if (item.recurrence.until !== '' && item.recurrence.until < item.date) throw new BackupError('invalid', `${path}.recurrence.until`);
  return item;
}

function readPayment(value: unknown, path: string): PaymentRef {
  const r = Reader.of(value, path);
  return { app: r.string('app', 40, APP_ID_PATTERN), id: r.string('id', 80, SUITE_ID_PATTERN), source: r.string('source', 80, SUITE_ID_PATTERN), date: r.date('date') };
}

function readActual(value: unknown, path: string): Actual {
  const r = Reader.of(value, path);
  return {
    ...r.meta(),
    date: r.date('date'),
    name: nonEmpty(r, 'name', LIMITS.name),
    direction: r.oneOf('direction', DIRECTIONS),
    amount: r.int('amount', 0, LIMITS.maxAmount),
    categoryId: r.optionalId('categoryId'),
    notes: r.text('notes', LIMITS.notes, true),
    source: r.oneOf('source', SOURCES),
    sourceRef: r.text('sourceRef', LIMITS.sourceRef),
    // Only there when the payment is known in another app.
    ...(r.raw('payment') === undefined ? {} : { payment: readPayment(r.raw('payment'), r.at('payment')) }),
  };
}

function readLink(value: unknown, path: string): SourceLink {
  const r = Reader.of(value, path);
  const probability = r.raw('probability') === null ? null : r.int('probability', 0, 100);
  // Not in backups before the invoices of Invoicing, and written only when it is chosen.
  const countInFull = r.raw('countInFull') !== undefined && r.boolean('countInFull') ? ({ countInFull: true } as const) : {};
  return { ...r.meta(), app: r.string('app', 40, APP_ID_PATTERN), source: r.string('source', 80, SUITE_ID_PATTERN), excluded: r.boolean('excluded'), probability, ...countInFull };
}

/** The validation of one record of each kind, as in a backup: for the changes that the server receives. */
export const RECORD_READERS = { categories: readCategory, scenarios: readScenario, items: readItem, actuals: readActual, links: readLink } as const;

/** The base plan has no changes: it is the plan as entered. */
export function isPlainBase(s: Scenario): boolean {
  return !s.incomeChange && !s.expenseChange && !s.incomeDelayDays && !s.expenseDelayDays && s.excludedItemIds.length === 0;
}

function uniqueIds(list: { id: string }[], path: string): Set<string> {
  const ids = new Set<string>();
  list.forEach((x, i) => {
    if (ids.has(x.id)) throw new BackupError('invalid', `${path}[${i}].id`);
    ids.add(x.id);
  });
  return ids;
}

/** Validates parsed backup data completely and returns the application data, or throws a BackupError. */
export function readBackup(value: unknown): AppData {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new BackupError('notBackup');
  const root = value as Obj;
  if (root.format !== BACKUP_FORMAT) throw new BackupError('notBackup');
  // Backups since 0.1.1 carry the format version as both formatVersion and version; those of 0.1.0 only as version.
  // formatVersion wins when it is there.
  const formatVersion = root.formatVersion !== undefined ? root.formatVersion : root.version;
  if (typeof formatVersion !== 'number' || !Number.isSafeInteger(formatVersion) || formatVersion < 1) throw new BackupError('notBackup');
  if (formatVersion > BACKUP_VERSION) throw new BackupError('newerVersion');
  const r = Reader.of(root, '');

  const settings = readSettings(root.settings);
  const categories = r.array('categories', LIMITS.categories, readCategory);
  const scenarios = r.array('scenarios', LIMITS.scenarios, readScenario);
  const items = r.array('items', LIMITS.items, readItem);
  const actuals = r.array('actuals', LIMITS.actuals, readActual);
  // Backups before 0.5.0 have no choices for the records of other apps.
  const links = root.links === undefined ? [] : r.array('links', LIMITS.links, readLink);

  const categoryIds = uniqueIds(categories, 'categories');
  const scenarioIds = uniqueIds(scenarios, 'scenarios');
  const itemIds = uniqueIds(items, 'items');
  uniqueIds(actuals, 'actuals');
  uniqueIds(links, 'links');
  // One set of choices per record of another app.
  const linked = new Set<string>();
  links.forEach((l, i) => {
    const key = `${l.app}\n${l.source}`;
    if (linked.has(key)) throw new BackupError('invalid', `links[${i}].source`);
    linked.add(key);
  });

  // A payment of another app is in the plan once.
  const paid = new Set<string>();
  actuals.forEach((a, i) => {
    if (!a.payment) return;
    const key = `${a.payment.app}\n${a.payment.id}`;
    if (paid.has(key)) throw new BackupError('invalid', `actuals[${i}].payment.id`);
    paid.add(key);
  });

  const base = scenarios.findIndex((s) => s.id === BASE_SCENARIO_ID);
  if (base < 0) throw new BackupError('invalid', 'scenarios');
  if (!isPlainBase(scenarios[base]!)) throw new BackupError('invalid', `scenarios[${base}]`);
  if (!scenarioIds.has(settings.activeScenarioId)) throw new BackupError('invalid', 'settings.activeScenarioId');
  scenarios.forEach((s, i) =>
    s.excludedItemIds.forEach((id, j) => {
      if (!itemIds.has(id)) throw new BackupError('invalid', `scenarios[${i}].excludedItemIds[${j}]`);
    }),
  );
  items.forEach((item, i) => {
    if (item.categoryId !== null && !categoryIds.has(item.categoryId)) throw new BackupError('invalid', `items[${i}].categoryId`);
    if (item.scenarioId !== null && !scenarioIds.has(item.scenarioId)) throw new BackupError('invalid', `items[${i}].scenarioId`);
  });
  actuals.forEach((a, i) => {
    if (a.categoryId !== null && !categoryIds.has(a.categoryId)) throw new BackupError('invalid', `actuals[${i}].categoryId`);
  });

  return { settings, categories, scenarios, items, actuals, links };
}

/** Parses and validates the text of a backup file. */
export function parseBackup(text: string): AppData {
  if (text.length > MAX_BACKUP_BYTES) throw new BackupError('tooLarge');
  let value: unknown;
  try {
    value = JSON.parse(stripBom(text));
  } catch {
    throw new BackupError('notJson');
  }
  return readBackup(value);
}
