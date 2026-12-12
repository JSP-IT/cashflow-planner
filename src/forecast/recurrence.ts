// Payment dates of a planned item. Pure functions: no user interface, storage or clock.
//
// Rules (also in docs/calculations.md):
// - Weekly: every `interval` weeks on the weekday of the first date.
// - Monthly: every `interval` months on the day of the month of the first date. In a shorter month the payment is on
//   the month's last day; the next month returns to the original day (31 Jan → 28 Feb → 31 Mar).
// - Yearly: every `interval` years on the same day; 29 February becomes 28 February in other years.
// - The end date (`until`) and the number of payments (`count`) apply to the scheduled dates. The weekend rule moves
//   a scheduled Saturday or Sunday to the Friday before or the Monday after, afterwards; it never adds or removes a
//   payment, and a moved payment may fall just outside the end date or the forecast.

import { addDays, addMonths, isoWeekday, monthsBetween, toDay, fromDay, ymd } from '../domain/dates.ts';
import type { Recurrence, WeekendRule } from '../domain/types.ts';

/** Moves a Saturday or Sunday by the weekend rule. */
export function adjustForWeekend(iso: string, rule: WeekendRule): string {
  if (rule === 'none') return iso;
  const weekday = isoWeekday(iso);
  if (weekday < 6) return iso;
  if (rule === 'previous') return addDays(iso, weekday === 6 ? -1 : -2);
  return addDays(iso, weekday === 6 ? 2 : 1);
}

/** The scheduled (unadjusted) date of payment number n (0 = the first date). */
export function scheduledDate(first: string, recurrence: Recurrence, n: number): string {
  switch (recurrence.frequency) {
    case 'once':
      return first;
    case 'weekly':
      return fromDay(toDay(first) + 7 * recurrence.interval * n);
    case 'monthly':
      return addMonths(first, recurrence.interval * n, ymd(first).day);
    case 'yearly':
      return addMonths(first, 12 * recurrence.interval * n, ymd(first).day);
  }
}

/** The first payment number whose scheduled date could still be on or after `from`. */
function firstIndex(first: string, recurrence: Recurrence, from: string): number {
  if (recurrence.frequency === 'once' || from <= first) return 0;
  // Two days of slack: the weekend rule can move a payment two days earlier.
  const target = addDays(from, -3);
  if (target <= first) return 0;
  if (recurrence.frequency === 'weekly') return Math.max(0, Math.floor((toDay(target) - toDay(first)) / (7 * recurrence.interval)));
  const step = recurrence.frequency === 'monthly' ? recurrence.interval : 12 * recurrence.interval;
  return Math.max(0, Math.floor(monthsBetween(first, target) / step) - 1);
}

/** Every payment date from `from` to `to` (inclusive), after the weekend rule, in order. */
export function occurrences(first: string, recurrence: Recurrence, from: string, to: string): string[] {
  const result: string[] = [];
  const limit = recurrence.frequency === 'once' ? 1 : recurrence.count > 0 ? recurrence.count : Number.POSITIVE_INFINITY;
  const lastScheduled = addDays(to, 2);
  for (let n = firstIndex(first, recurrence, from); n < limit; n++) {
    const scheduled = scheduledDate(first, recurrence, n);
    if (scheduled > lastScheduled) break;
    if (recurrence.until !== '' && scheduled > recurrence.until) break;
    const date = adjustForWeekend(scheduled, recurrence.weekend);
    if (date >= from && date <= to) result.push(date);
  }
  return result;
}
