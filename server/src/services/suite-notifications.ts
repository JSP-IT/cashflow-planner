// The notifications of the JSP-IT Business Suite dashboard's bell (integration contract version 1, "Notifications
// endpoint"): what a person must know, from the data the app already has. The plan has no assignees or due dates of
// its own; the one personal matter is the cash running short in the base plan's forecast, which editors and
// administrators can do something about (viewers only read the plan, so they get nothing).
import type { Db } from '../db/database.ts';
import type { Role } from '../auth/sessions.ts';
import { formatMoney, type Forecast, type Language } from '../shared.ts';
import { addDays, formatInZone, serverTimeZone } from './dates.ts';
import { basePlan, clip, fill, formatDay, pageUrl } from './suite.ts';

/** Without `since`: this many days back. */
export const NOTIFICATION_DAYS = 30;
/** At most this many notifications in an answer. */
export const MAX_NOTIFICATIONS = 100;

export type NotificationKind = 'balance_below_minimum';
export type Severity = 'info' | 'warning' | 'danger';

export interface NotificationItem {
  id: string;
  kind: NotificationKind;
  severity: Severity;
  title: string;
  detail?: string;
  time: string;
  url: string;
}

const labels: Record<Language, { kind: string; low: string; negative: string; detail: string }> = {
  en: {
    kind: 'Cash falls below the minimum balance or zero in the forecast',
    low: 'Cash below the minimum balance from {date}',
    negative: 'Cash runs out: the balance is negative from {date}',
    detail: 'Lowest forecast balance {amount} on {date}',
  },
  fi: {
    kind: 'Ennustettu kassa laskee alle vähimmäissaldon tai nollan',
    low: 'Kassa alle vähimmäissaldon {date} alkaen',
    negative: 'Kassa loppuu: saldo on negatiivinen {date} alkaen',
    detail: 'Pienin ennustettu saldo {date}: {amount}',
  },
};

/** Changing the plan is for editors and administrators: only they are told when the cash runs short. */
const canAct = (role: Role) => role === 'editor' || role === 'admin';

/** The kinds the app can send to a person with this role, with translated labels. */
export function notificationKinds(role: Role, lang: Language): { id: NotificationKind; label: string }[] {
  return canAct(role) ? [{ id: 'balance_below_minimum', label: clip(labels[lang].kind, 80) }] : [];
}

/** A stretch of days whose end-of-day balance is below the minimum balance (or below zero without one). */
export interface Shortage {
  /** The first day of the stretch. */
  start: string;
  /** The first day of the stretch the balance is below zero, or null. */
  negative: string | null;
  /** The lowest balance of the stretch and the first day it is reached. */
  lowest: number;
  lowestDate: string;
}

/**
 * The shortage that concerns the person now: the first stretch below the threshold (the minimum balance, or zero
 * without one) that has not ended before `today`, within the forecast's range. A stretch that began before today and
 * goes on keeps its start, so the notification stays the same from day to day. Null when there is none, or when the
 * forecast has ended.
 */
export function shortageAhead(forecast: Forecast, minimumBalance: number, today: string): Shortage | null {
  if (today > forecast.end) return null;
  const threshold = Math.max(0, minimumBalance);
  const below = (balance: number) => balance < threshold;
  const days = forecast.daily;
  for (let i = 0; i < days.length; i++) {
    const day = days[i]!;
    if (!below(day.balance) || (i > 0 && below(days[i - 1]!.balance))) continue;
    const shortage: Shortage = { start: day.date, negative: null, lowest: day.balance, lowestDate: day.date };
    let j = i;
    for (; j < days.length && below(days[j]!.balance); j++) {
      const d = days[j]!;
      if (shortage.negative === null && d.balance < 0) shortage.negative = d.date;
      if (d.balance < shortage.lowest) {
        shortage.lowest = d.balance;
        shortage.lowestDate = d.date;
      }
    }
    // The stretch lasts until the day before the balance is back up, or to the end of the forecast.
    const last = j < days.length ? addDays(days[j]!.date, -1) : forecast.end;
    if (last >= today) return shortage;
  }
  return null;
}

/**
 * The person's notifications from `since` (epoch milliseconds) to now, newest first. The cash shortage ahead is one
 * notification per stretch (`balance_below_minimum:<first day>`); its time is the plan's last change that the forecast
 * depends on (the settings, the planned payments of the base plan and the actual payments), so it stays the same
 * while the plan stays the same and is new again after a change that still leaves the cash short. A change the person
 * made themselves is not told to them: they have just seen the forecast.
 */
export function suiteNotifications(
  db: Db,
  person: { userId: number; role: Role },
  lang: Language,
  publicUrl: string,
  since: number,
  now: Date,
  today: string,
): NotificationItem[] {
  if (!canAct(person.role)) return [];
  const base = basePlan(db);
  if (!base) return [];
  const { plan, forecast } = base;
  const shortage = shortageAhead(forecast, plan.settings.minimumBalance, today);
  if (!shortage) return [];

  const change = db
    .prepare(
      `SELECT updated_at, updated_by FROM records
        WHERE kind IN ('settings', 'actuals') OR (kind = 'items' AND json_extract(data, '$.scenarioId') IS NULL)
        ORDER BY updated_at DESC, rowid DESC LIMIT 1`,
    )
    .get() as { updated_at: string; updated_by: number | null } | undefined;
  if (!change || change.updated_by === person.userId) return [];
  const at = Date.parse(change.updated_at);
  if (!Number.isFinite(at) || at < since || at > now.getTime()) return [];

  const l = labels[lang];
  const money = (cents: number) => formatMoney(cents, plan.settings.currency, lang);
  const negative = shortage.negative !== null;
  const item: NotificationItem = {
    id: `balance_below_minimum:${shortage.start}`,
    kind: 'balance_below_minimum',
    severity: negative ? 'danger' : 'warning',
    title: clip(fill(negative ? l.negative : l.low, { date: formatDay(shortage.negative ?? shortage.start, lang) }), 160),
    detail: clip(fill(l.detail, { amount: money(shortage.lowest), date: formatDay(shortage.lowestDate, lang) }), 200),
    time: formatInZone(at, serverTimeZone()),
    url: pageUrl(publicUrl, 'forecast'),
  };
  return [item];
}
