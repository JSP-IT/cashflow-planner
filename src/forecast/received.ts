// Payments recorded in Invoicing (server mode) and the plan's actual payments: which of them are not in the plan yet,
// which entry may be the same money, and which entries are of a payment that is no longer there. Pure functions; the
// person decides, and nothing here changes the plan. The rules are in docs/calculations.md.

import { addDays } from '../domain/dates.ts';
import type { Actual, Direction, SourceLink } from '../domain/types.ts';
import type { LinkedState } from './linked.ts';

/** One payment, checked by this app's server. The amount is in cents and always positive. */
export interface ReceivedPayment {
  id: string;
  /** The record that was paid, such as invoice:31. */
  source: string;
  direction: Direction;
  date: string;
  amount: number;
  title: string;
  counterparty: string;
  url: string | null;
}

/** The answer of this app's server. `payments` is empty unless the state is ok. */
export interface ReceivedAnswer {
  state: LinkedState;
  app: string | null;
  name: string;
  /** The app's currency, or null when it has not told it. */
  currency: string | null;
  /** The days asked, or null when the plan opens later than today. */
  range: { from: string; to: string } | null;
  /** There may be payments that the answer does not have: nothing can be told to have been removed. */
  partial: boolean;
  payments: ReceivedPayment[];
}

/** An entry this many days from the payment can be the same money: a payment is often recorded a few days after the bank. */
export const SAME_WITHIN_DAYS = 7;

export interface WaitingPayment {
  payment: ReceivedPayment;
  /** Entries of the plan with the same amount and direction within a week, the nearest day first. */
  similar: Actual[];
  /** The one of them that is suggested: each entry is suggested for one payment only. */
  suggested: Actual | null;
}

export interface ReceivedOverview {
  waiting: WaitingPayment[];
  /** Payments that have been chosen not to be in the plan. */
  leftOut: ReceivedPayment[];
  /** Entries whose payment has been removed in the other app. */
  removed: Actual[];
}

const distance = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b));

export function reviewReceived(answer: ReceivedAnswer | null, actuals: readonly Actual[], links: readonly SourceLink[]): ReceivedOverview {
  const nothing: ReceivedOverview = { waiting: [], leftOut: [], removed: [] };
  if (!answer || answer.state !== 'ok' || answer.app === null || answer.range === null) return nothing;
  const { app, range } = answer;
  const known = new Set(actuals.flatMap((a) => (a.payment?.app === app ? [a.payment.id] : [])));
  const out = new Set(links.flatMap((l) => (l.app === app && l.excluded ? [l.source] : [])));
  const open = answer.payments.filter((p) => !known.has(p.id));
  const free = actuals.filter((a) => !a.payment);
  const waiting: WaitingPayment[] = open
    .filter((p) => !out.has(p.id))
    .map((payment) => ({
      payment,
      similar: free
        .filter(
          (a) =>
            a.direction === payment.direction &&
            a.amount === payment.amount &&
            a.date >= addDays(payment.date, -SAME_WITHIN_DAYS) &&
            a.date <= addDays(payment.date, SAME_WITHIN_DAYS),
        )
        .sort((a, b) => distance(a.date, payment.date) - distance(b.date, payment.date) || a.date.localeCompare(b.date) || a.id.localeCompare(b.id)),
      suggested: null,
    }));
  // The nearest pairs first, so that of two equal payments each gets its own entry.
  const pairs = waiting.flatMap((w) => w.similar.map((actual) => ({ w, actual, days: distance(actual.date, w.payment.date) }))).sort((a, b) => a.days - b.days);
  const used = new Set<string>();
  for (const { w, actual } of pairs) {
    if (w.suggested || used.has(actual.id)) continue;
    w.suggested = actual;
    used.add(actual.id);
  }
  const there = new Set(answer.payments.map((p) => p.id));
  return {
    waiting,
    leftOut: open.filter((p) => out.has(p.id)),
    removed: answer.partial ? [] : actuals.filter((a) => a.payment?.app === app && a.payment.date >= range.from && a.payment.date <= range.to && !there.has(a.payment.id)),
  };
}
