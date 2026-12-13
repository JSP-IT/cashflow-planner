// Expected payments from other JSP-IT Business Suite apps (server mode): sent and accepted quotations of Quotation
// Calculator, the recurring payments of contracts in Contract Reminder and the like, as their apps' cashflow endpoint
// gives them to the person. They become one-off lines of the forecast, read-only, next to the plan's own items, so the
// scenarios change them like any other payment. The plan keeps only what the person chose for each record (left out,
// win probability); the payments are asked from the apps again. Pure functions; the rules are in docs/calculations.md.

import { ONCE } from '../domain/defaults.ts';
import type { Direction, PlannedItem, SourceLink } from '../domain/types.ts';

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
  | { included: false; reason: 'excluded' | 'noProbability' };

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

/** A forecast line made of an item of another app. */
export interface LinkedLine {
  app: string;
  source: LinkedSource;
  item: LinkedItem;
  share: LinkedShare;
  /** The line as a one-off planned payment, or null when the forecast does not count it. */
  planned: PlannedItem | null;
}

/** The choices of the plan for a record, by app and record. */
export function linkOf(links: readonly SourceLink[], app: string, source: string): SourceLink | undefined {
  return links.find((l) => l.app === app && l.source === source);
}

/**
 * The lines of every app's items with the plan's choices applied, in the order of the answer. `name` makes a line's
 * name (for example "From Contract Reminder: Office lease"). Apps in another currency and apps that gave nothing are
 * left out; so are items that disappeared from the answer, since only the answer is used.
 */
export function linkedLines(answer: LinkedAnswer | null, links: readonly SourceLink[], name: (source: LinkedSource, item: LinkedItem) => string): LinkedLine[] {
  if (!answer) return [];
  const byRecord = new Map(links.map((l) => [`${l.app}\n${l.source}`, l]));
  const lines: LinkedLine[] = [];
  for (const source of answer.sources) {
    if (source.app === null || source.state === 'currency') continue;
    for (const item of source.items) {
      const share = linkedShare(item, byRecord.get(`${source.app}\n${item.source}`));
      const amount = share.included ? weightedAmount(item.amount, share.probability) : 0;
      const planned: PlannedItem | null =
        share.included && amount > 0
          ? {
              id: `${LINKED_PREFIX}${source.app}:${item.id}`,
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
      lines.push({ app: source.app, source, item, share, planned });
    }
  }
  return lines;
}
