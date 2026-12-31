// Expected payments from other Business Suite apps (server mode): sent and accepted quotations of Quotation
// Calculator, the recurring payments of contracts in Contract Reminder and the like, as their apps' cashflow endpoint
// gives them to the person. They become one-off lines of the forecast, read-only, next to the plan's own items, so the
// scenarios change them like any other payment. The plan keeps only what the person chose for each record (left out,
// win probability, counted in full); the payments are asked from the apps again. One sale can be a quotation, then a
// contract, then invoices: it is counted once, by what the later records tell of the earlier ones by id. Pure functions; the rules are in docs/calculations.md.

import { ONCE } from '../domain/defaults.ts';
import type { Direction, PlannedItem, SourceLink } from '../domain/types.ts';

/** A record of an app, such as quote:42 of Quotation Calculator. */
export interface RecordRef {
  app: string;
  source: string;
}

/**
 * What an invoice has taken over: `amount`, with VAT, of what the record (`app`, `source`) promised is now on the
 * invoice `by` of the app that tells it, also when the invoice has been paid.
 */
export interface LinkedCover extends RecordRef {
  by: string;
  /** The payment of the record that the invoice is for, such as contract:17:2027-02-01, or null. */
  item: string | null;
  amount: number;
  /** The due date of the invoice, its name and its page, when the app tells them. */
  date: string | null;
  title: string | null;
  url: string | null;
}

/** One expected payment of another app, checked by this app's server. Amounts in cents. */
export interface LinkedItem {
  id: string;
  /** The record in the app, such as contract:17. All payments of a record share it. */
  source: string;
  direction: Direction;
  date: string;
  amount: number;
  vat: number | null;
  title: string;
  counterparty: string;
  status: string;
  /** How likely the payment is (0–100) when the app knows; null otherwise. */
  probability: number | null;
  url: string | null;
  /** The record this one was made from, when the app tells it: a contract made from a quotation. */
  origin?: RecordRef;
}

/**
 * How an app answered: `ok`; `sign_in` (the person must sign in again); `forbidden` (no role in the app);
 * `unsupported` (the app's version has no cashflow endpoint); `unavailable` (not reachable right now, or an answer
 * that is not a cashflow answer); `currency` (the app's amounts are in another currency than the plan's).
 */
export type LinkedState = 'ok' | 'sign_in' | 'forbidden' | 'unsupported' | 'unavailable' | 'currency';

export interface LinkedSource {
  /** The app's id from its answer, or null when it has not answered yet. */
  app: string | null;
  /** The app's name, for apps this app does not know by name. */
  name: string;
  state: LinkedState;
  currency: string | null;
  /** When the items were fetched, or null when there are none. */
  fetchedAt: string | null;
  /** The items are the last ones the app gave, not a fresh answer: the app could not be asked now. */
  stale: boolean;
  items: LinkedItem[];
  /** What the app's invoices have taken over from other records. Missing when the app does not give covers. */
  covers?: LinkedCover[];
}

/** The answer of this app's server: the days asked (null when actuals cover the whole forecast) and every app. */
export interface LinkedAnswer {
  range: { from: string; to: string } | null;
  /** The person must sign in again before every app can be asked. */
  signIn: boolean;
  sources: LinkedSource[];
}

/** Forecast lines from other apps have ids with this prefix; they are never stored. */
export const LINKED_PREFIX = 'linked:';

export const isLinkedId = (id: string) => id.startsWith(LINKED_PREFIX);

/** Statuses of a payment that is only likely: a quotation that has been sent but not accepted. */
export const SENT_STATUS = 'sent';

export type LinkedShare =
  | { included: true; probability: number }
  | { included: false; reason: 'excluded' | 'noProbability' | 'covered' | 'replaced' };

/**
 * Whether and how much of an item the forecast counts: nothing when the person has left its record out; the app's
 * probability when the app gives one; for a sent quotation without one, the win probability the person set (none set:
 * not counted yet); otherwise all of it.
 */
export function linkedShare(item: Pick<LinkedItem, 'status' | 'probability'>, link: Pick<SourceLink, 'excluded' | 'probability'> | undefined): LinkedShare {
  if (link?.excluded) return { included: false, reason: 'excluded' };
  if (item.probability !== null) return { included: true, probability: item.probability };
  if (item.status === SENT_STATUS) {
    if (link?.probability === null || link?.probability === undefined) return { included: false, reason: 'noProbability' };
    return { included: true, probability: link.probability };
  }
  return { included: true, probability: 100 };
}

/** The share `probability` (0–100 %, at most two decimals count) of `amount` cents, rounded half up to whole cents. */
export function weightedAmount(amount: number, probability: number): number {
  const basisPoints = Math.min(10_000, Math.max(0, Math.round(probability * 100)));
  return Math.floor((amount * basisPoints + 5_000) / 10_000);
}

/** Whether the person may set a win probability for the item: a sent quotation for which the app gives none. */
export const needsProbability = (item: Pick<LinkedItem, 'status' | 'probability'>) => item.probability === null && item.status === SENT_STATUS;

/** Statuses of an invoice that is open, as Invoicing gives them. */
const OPEN_INVOICE: readonly string[] = ['issued', 'partially_paid', 'overdue'];

/**
 * An item as the forecast from `range.from` on has it, or null when it is not in the forecast. An open invoice from before
 * is still to be paid, though the actual payments are recorded over its day (an overdue one is dated today): it is
 * expected on the first day of the forecast. Any other payment from before belongs to the actual payments.
 */
export function inForecast(item: LinkedItem, range: { from: string; to: string }): LinkedItem | null {
  if (item.date > range.to) return null;
  if (item.date >= range.from) return item;
  return item.direction === 'in' && OPEN_INVOICE.includes(item.status) ? { ...item, date: range.from } : null;
}

/** The share of a payment that is on an invoice. */
export interface CoveredBy {
  /** The invoice's app and id, and its name and address when the app tells them (also of a paid invoice). */
  source: LinkedSource;
  by: string;
  title: string | null;
  url: string | null;
  amount: number;
}

/** A forecast line made of an item of another app. */
export interface LinkedLine {
  app: string;
  source: LinkedSource;
  item: LinkedItem;
  share: LinkedShare;
  /** What invoices have taken over of the item, also when the person has chosen to count it in full. */
  covered: CoveredBy[];
  /** The record made from this one that is counted instead, also when the person has chosen to count this in full. */
  replacedBy: { source: LinkedSource; title: string; url: string | null } | null;
  /** What is left of the item's amount after the invoices, before the probability. */
  rest: number;
  /** The line as a one-off planned payment, or null when the forecast does not count it. */
  planned: PlannedItem | null;
}

/** The choices of the plan for a record, by app and record. */
export function linkOf(links: readonly SourceLink[], app: string, source: string): SourceLink | undefined {
  return links.find((l) => l.app === app && l.source === source);
}

/** An item of the forecast while the sales are sorted out. */
interface Entry {
  app: string;
  source: LinkedSource;
  item: LinkedItem;
  left: number;
  covered: CoveredBy[];
  replacedBy: LinkedLine['replacedBy'];
}

const keyOf = (record: RecordRef) => `${record.app}\n${record.source}`;

/** A payment of a record that repeats: the only payment of a record has the record's own id. */
const repeats = (item: LinkedItem) => item.id !== item.source;

/** Whether the item id is of a payment on a day outside the days asked: <kind>:<record>:<date>, as the contract has it. */
function isOutside(id: string, range: LinkedAnswer['range']): boolean {
  const day = /:(\d{4}-\d{2}-\d{2})$/.exec(id)?.[1];
  return day !== undefined && range !== null && (day < range.from || day > range.to);
}

/**
 * Counts each sale once. Precedence: invoice, contract, quotation; and only when the later record tells by id what it
 * is about. Names, amounts and customers are never compared.
 *
 * - A record gives way to one made from it (`origin`) that is in the forecast, as a quotation to its contract. The
 *   records of an app that gives covers do not replace anything this way: their covers tell how much they are about.
 * - A cover is subtracted from the payments of its record: first from the payment it names, then from the earliest one
 *   on. When the record is not in the forecast, or has given way, the cover goes to what was made from the record. A
 *   payment never goes under zero. A cover of a payment outside the days asked is not subtracted from the others, and a
 *   cover that names no payment is not subtracted from repeating payments when its invoice was due before those days:
 *   last month's invoice was about last month.
 *
 * Only income gives way, and only the other apps' payments: the plan's own payments are not looked at here.
 */
function countOnce(entries: readonly Entry[], sources: readonly LinkedSource[], range: LinkedAnswer['range']): void {
  const records = new Map<string, Entry[]>();
  const madeFrom = new Map<string, Set<string>>();
  const originOf = new Map<string, string>();
  for (const entry of entries) {
    if (entry.item.direction !== 'in') continue;
    const key = keyOf({ app: entry.app, source: entry.item.source });
    records.set(key, [...(records.get(key) ?? []), entry]);
    const { origin } = entry.item;
    // Within one app a record made from another, such as a renewed contract, is new money.
    if (origin && origin.app !== entry.app && !entry.source.covers && !originOf.has(key)) {
      originOf.set(key, keyOf(origin));
      madeFrom.set(keyOf(origin), (madeFrom.get(keyOf(origin)) ?? new Set()).add(key));
    }
  }
  for (const list of records.values()) list.sort((a, b) => (a.item.date < b.item.date ? -1 : a.item.date > b.item.date ? 1 : 0));

  /** Two records that say they were made from each other: neither can be believed. */
  const isAncestor = (key: string, of: string): boolean => {
    const seen = new Set<string>();
    for (let at = originOf.get(of); at !== undefined && !seen.has(at); at = originOf.get(at)) {
      if (at === key) return true;
      seen.add(at);
    }
    return false;
  };
  for (const [key, list] of records) {
    const next = [...(madeFrom.get(key) ?? [])].find((k) => !isAncestor(k, key));
    const by = next === undefined ? undefined : records.get(next)?.[0];
    if (by) for (const entry of list) entry.replacedBy = { source: by.source, title: by.item.title, url: by.item.url };
  }

  /** The payments that a cover of the record is about, in date order. */
  const reached = (key: string, seen: Set<string>): Entry[] => {
    if (seen.has(key)) return [];
    seen.add(key);
    const own = records.get(key);
    if (own && !own[0]!.replacedBy) return own;
    return [...(madeFrom.get(key) ?? [])].flatMap((k) => reached(k, seen)).sort((a, b) => (a.item.date < b.item.date ? -1 : a.item.date > b.item.date ? 1 : 0));
  };
  const titles = new Map(entries.map((e) => [`${e.app}\n${e.item.source}`, e.item]));
  const covers = sources.flatMap((source) =>
    (source.app === null || source.state === 'currency' ? [] : (source.covers ?? []))
      // An invoice does not cover itself.
      .filter((c) => c.app !== source.app || c.source !== c.by)
      .map((cover) => ({ source, cover, left: cover.amount })),
  );
  const take = (from: (typeof covers)[number], entry: Entry) => {
    const amount = Math.min(from.left, entry.left);
    if (amount <= 0) return;
    from.left -= amount;
    entry.left -= amount;
    const invoice = titles.get(`${from.source.app}\n${from.cover.by}`);
    entry.covered.push({ source: from.source, by: from.cover.by, title: invoice?.title ?? from.cover.title, url: invoice?.url ?? from.cover.url, amount });
  };
  // The covers that name their payment come first, so that the others do not use it up.
  for (const c of covers) {
    const named = c.cover.item === null ? undefined : reached(keyOf(c.cover), new Set()).find((e) => e.app === c.cover.app && e.item.id === c.cover.item);
    if (named) take(c, named);
    else if (c.cover.item !== null && isOutside(c.cover.item, range)) c.left = 0;
  }
  for (const c of covers) {
    if (c.left <= 0) continue;
    const isPast = c.cover.item === null && c.cover.date !== null && range !== null && c.cover.date < range.from;
    for (const entry of reached(keyOf(c.cover), new Set())) if (!isPast || !repeats(entry.item)) take(c, entry);
  }
}

/**
 * The lines of every app's items with the plan's choices applied, in the order of the answer. `name` makes a line's
 * name (for example "From Contract Reminder: Office lease"). Apps in another currency and apps that gave nothing are
 * left out; so are items that disappeared from the answer, since only the answer is used.
 */
export function linkedLines(answer: LinkedAnswer | null, links: readonly SourceLink[], name: (source: LinkedSource, item: LinkedItem) => string): LinkedLine[] {
  if (!answer) return [];
  const byRecord = new Map(links.map((l) => [keyOf(l), l]));
  const entries: Entry[] = answer.sources.flatMap((source) =>
    source.app === null || source.state === 'currency' ? [] : source.items.map((item) => ({ app: source.app!, source, item, left: item.amount, covered: [], replacedBy: null })),
  );
  countOnce(entries, answer.sources, answer.range);
  return entries.map(({ app, source, item, left, covered, replacedBy }) => {
    const link = byRecord.get(keyOf({ app, source: item.source }));
    const whole = link?.countInFull === true;
    const rest = whole ? item.amount : replacedBy ? 0 : left;
    let share = linkedShare(item, link);
    if (rest === 0 && !link?.excluded) share = { included: false, reason: replacedBy ? 'replaced' : 'covered' };
    const amount = share.included ? weightedAmount(rest, share.probability) : 0;
    const planned: PlannedItem | null =
      share.included && amount > 0
        ? {
            id: `${LINKED_PREFIX}${app}:${item.id}`,
            version: 1,
            createdAt: '',
            updatedAt: '',
            name: name(source, item),
            direction: item.direction,
            amount,
            date: item.date,
            recurrence: ONCE,
            categoryId: null,
            scenarioId: null,
            notes: '',
            source: 'manual',
            sourceRef: item.source,
          }
        : null;
    return { app, source, item, share, covered, replacedBy, rest, planned };
  });
}
