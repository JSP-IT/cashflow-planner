// The contract with Quotation Calculator (JSP-IT/quotation-calculator), documented in docs/integrations.md.
//
// Quotation Calculator prices quotations; Cashflow Planner plans when their money arrives. Its export document
// (`GET /api/suite/export`, format "quotation-calculator-suite-export", version 1, saved as a JSON file) is read here,
// and the quotations the user chooses become expected income:
// - accepted quotations: the day of acceptance (or the issue date, for quotations accepted before Quotation Calculator
//   recorded the time) plus the payment term;
// - sent quotations, when the user includes them: the last day of validity plus the payment term, the latest the
//   money could arrive if the customer accepts;
// - the amount is the quotation's total including VAT, rounded half away from zero to whole cents.
// Draft and rejected quotations, quotations in another currency and quotations already imported are left out.

import { addDays, isIsoDate, isPlanDate } from '../domain/dates';
import { newId, nowIso } from '../domain/ids';
import { LIMITS, type CurrencyCode, type Language, type PlannedItem } from '../domain/types';
import { stripBom } from './files';

export const QUOTATION_FORMAT = 'quotation-calculator-suite-export';
export const QUOTATION_FORMAT_VERSION = 1;
export const MAX_QUOTATION_BYTES = 64 * 1024 * 1024;

export const QUOTE_STATUSES = ['draft', 'sent', 'accepted', 'rejected'] as const;
export type QuoteStatus = (typeof QUOTE_STATUSES)[number];

/** The fields of a quotation that the plan uses. */
export interface Quotation {
  id: number;
  number: string;
  title: string;
  customer: string;
  status: QuoteStatus;
  issueDate: string;
  validUntil: string;
  currency: string;
  /** The total including VAT in cents, rounded half away from zero. */
  total: number;
  /** The day of the last status change (acceptance for accepted quotations), or '' when not recorded. */
  statusChangedOn: string;
}

export class QuotationFileError extends Error {
  constructor(
    readonly code: 'notJson' | 'notExport' | 'newerVersion' | 'tooLarge' | 'invalid',
    readonly path = '',
  ) {
    super(path ? `${code} at ${path}` : code);
  }
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);

function str(o: Obj, key: string, path: string, max = 1000): string {
  const v = o[key];
  if (typeof v !== 'string' || v.length > max) throw new QuotationFileError('invalid', `${path}.${key}`);
  return v;
}

/**
 * A decimal string with a dot ("1549.3", "-12.345") in cents, rounded half away from zero: the third decimal decides,
 * because everything after the second decimal is at least half a cent exactly when the third decimal is 5 or more.
 */
export function decimalToCents(value: string): number | null {
  const m = /^(-?)(\d{1,13})(?:\.(\d{1,28}))?$/.exec(value);
  if (!m) return null;
  const fraction = (m[3] ?? '').padEnd(3, '0');
  const cents = Number(m[2]) * 100 + Number(fraction.slice(0, 2)) + (Number(fraction[2]) >= 5 ? 1 : 0);
  return m[1] === '-' && cents !== 0 ? -cents : cents;
}

/** Reads the quotations and customer names of an export document; refuses anything else. */
export function parseQuotationExport(text: string): Quotation[] {
  if (text.length > MAX_QUOTATION_BYTES) throw new QuotationFileError('tooLarge');
  let root: unknown;
  try {
    root = JSON.parse(stripBom(text));
  } catch {
    throw new QuotationFileError('notJson');
  }
  if (!isObj(root) || root.format !== QUOTATION_FORMAT) throw new QuotationFileError('notExport');
  if (typeof root.formatVersion !== 'number' || !Number.isSafeInteger(root.formatVersion) || root.formatVersion < 1) throw new QuotationFileError('notExport');
  if (root.formatVersion > QUOTATION_FORMAT_VERSION) throw new QuotationFileError('newerVersion');
  const data = root.data;
  if (!isObj(data) || !Array.isArray(data.quotations) || !Array.isArray(data.customers)) throw new QuotationFileError('invalid', 'data');

  const customers = new Map<number, string>();
  data.customers.forEach((c, i) => {
    const path = `data.customers[${i}]`;
    if (!isObj(c) || typeof c.id !== 'number' || !Number.isSafeInteger(c.id)) throw new QuotationFileError('invalid', path);
    customers.set(c.id, str(c, 'name', path, 200));
  });

  return data.quotations.map((q, i) => {
    const path = `data.quotations[${i}]`;
    if (!isObj(q) || typeof q.id !== 'number' || !Number.isSafeInteger(q.id)) throw new QuotationFileError('invalid', path);
    const status = q.status;
    if (typeof status !== 'string' || !(QUOTE_STATUSES as readonly string[]).includes(status)) throw new QuotationFileError('invalid', `${path}.status`);
    const issueDate = str(q, 'issueDate', path, 10);
    const validUntil = str(q, 'validUntil', path, 10);
    if (!isIsoDate(issueDate)) throw new QuotationFileError('invalid', `${path}.issueDate`);
    if (!isIsoDate(validUntil)) throw new QuotationFileError('invalid', `${path}.validUntil`);
    // Amounts are decimal strings ("1549.30"), never JSON numbers: no floating point in transit.
    const total = decimalToCents(str(q, 'totalIncludingVat', path, 60));
    if (total === null) throw new QuotationFileError('invalid', `${path}.totalIncludingVat`);
    const changed = q.statusChangedAt;
    let statusChangedOn = '';
    if (changed !== null && changed !== undefined) {
      if (typeof changed !== 'string' || !/^\d{4}-\d{2}-\d{2}T/.test(changed) || Number.isNaN(Date.parse(changed))) throw new QuotationFileError('invalid', `${path}.statusChangedAt`);
      statusChangedOn = changed.slice(0, 10);
    }
    const customerId = q.customerId;
    if (customerId !== null && customerId !== undefined && (typeof customerId !== 'number' || !Number.isSafeInteger(customerId))) {
      throw new QuotationFileError('invalid', `${path}.customerId`);
    }
    return {
      id: q.id,
      number: str(q, 'number', path, 50),
      title: str(q, 'title', path, 300),
      customer: typeof customerId === 'number' ? (customers.get(customerId) ?? '') : '',
      status: status as QuoteStatus,
      issueDate,
      validUntil,
      currency: str(q, 'currencyCode', path, 3),
      total,
      statusChangedOn,
    };
  });
}

export interface QuotationImportOptions {
  /** Which statuses become expected income. */
  statuses: readonly ('accepted' | 'sent')[];
  /** Days from acceptance (or the end of validity) to the payment. */
  paymentTermDays: number;
  currency: CurrencyCode;
  /** Payments before this date are left out: they belong before the plan starts. */
  openingDate: string;
  /** The scenario the income belongs to, or null for every scenario. */
  scenarioId: string | null;
  categoryId: string | null;
  /** The quotation numbers already in the plan. */
  imported: ReadonlySet<string>;
  language: Language;
}

export type QuotationSkipReason = 'status' | 'currency' | 'imported' | 'beforeOpening' | 'zero';

export interface QuotationImportResult {
  rows: PlannedItem[];
  skipped: { number: string; title: string; reason: QuotationSkipReason }[];
}

/** The reference that marks an imported quotation, so it is not imported twice. */
export function quotationRef(number: string): string {
  return number.slice(0, LIMITS.sourceRef);
}

/** The date the money of a quotation is expected. */
export function expectedPaymentDate(q: Quotation, paymentTermDays: number): string {
  const from = q.status === 'accepted' ? q.statusChangedOn || q.issueDate : q.validUntil;
  return addDays(from, paymentTermDays);
}

export function quotationItems(quotations: readonly Quotation[], options: QuotationImportOptions): QuotationImportResult {
  const rows: PlannedItem[] = [];
  const skipped: QuotationImportResult['skipped'] = [];
  const now = nowIso();
  const fi = options.language === 'fi';
  for (const q of quotations) {
    const skip = (reason: QuotationSkipReason) => skipped.push({ number: q.number, title: q.title, reason });
    if (!(options.statuses as readonly string[]).includes(q.status)) {
      skip('status');
      continue;
    }
    if (q.currency !== options.currency) {
      skip('currency');
      continue;
    }
    if (options.imported.has(quotationRef(q.number))) {
      skip('imported');
      continue;
    }
    if (q.total <= 0 || q.total > LIMITS.maxAmount) {
      skip('zero');
      continue;
    }
    const date = expectedPaymentDate(q, options.paymentTermDays);
    if (date < options.openingDate || !isPlanDate(date)) {
      skip('beforeOpening');
      continue;
    }
    const label = fi ? 'Tarjous' : 'Quotation';
    const name = `${label} ${q.number}: ${q.title}${q.customer ? ` (${q.customer})` : ''}`.slice(0, LIMITS.name);
    const status = fi ? { accepted: 'hyväksytty', sent: 'lähetetty' }[q.status as 'accepted' | 'sent'] : q.status;
    const notes = fi
      ? `Tarjouslaskurista: ${status}, voimassa ${q.validUntil} asti, maksuehto ${options.paymentTermDays} pv.`
      : `From Quotation Calculator: ${status}, valid until ${q.validUntil}, payment term ${options.paymentTermDays} days.`;
    rows.push({
      id: newId(),
      version: 1,
      createdAt: now,
      updatedAt: now,
      name,
      direction: 'in',
      amount: q.total,
      date,
      recurrence: { frequency: 'once', interval: 1, until: '', count: 0, weekend: 'none' },
      categoryId: options.categoryId,
      scenarioId: options.scenarioId,
      notes,
      source: 'quotation-calculator',
      sourceRef: quotationRef(q.number),
    });
  }
  return { rows, skipped };
}
