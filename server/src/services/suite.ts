// What this app shows on the Business Suite dashboard (integration contract version 1), from the base plan's
// forecast: a few numbers (summary), the payments and income of a day and the day's changes of the plan (the "Today"
// feed), and the payments of a range of days with the dates the balance falls below the minimum or below zero (the
// agenda). Every role may open the whole plan, so all of them show the same for everyone.
import { createHash } from 'node:crypto';
import type { Db } from '../db/database.ts';
import {
  BASE_SCENARIO_ID,
  buildForecast,
  formatMoney,
  type Actual,
  type Category,
  type Forecast,
  type Language,
  type PlannedItem,
  type Scenario,
  type SharedSettings,
  type SourceLink,
} from '../shared.ts';
import { addDays, formatInZone, startOfDayInZone } from './dates.ts';
import { readPlan } from './records.ts';

export type Tone = 'neutral' | 'good' | 'warning' | 'danger';

export interface SummaryItem {
  id: string;
  label: string;
  value: number;
  tone: Tone;
  url: string;
}

export interface FeedItem {
  id: string;
  kind: 'agenda' | 'activity';
  time: string;
  allDay: boolean;
  end?: string;
  title: string;
  detail?: string;
  tone: Tone;
  url: string;
  /**
   * Whether the person did this themselves. Payments and balances belong to the organisation's shared plan and have no
   * responsible person, so they are nobody's own.
   */
  mine: boolean;
}

/** The day of the feed: a calendar date and the IANA time zone that defines it. */
export interface FeedDay {
  date: string;
  tz: string;
}

/** The days of the agenda, from and to inclusive, and the IANA time zone that defines them. */
export interface AgendaRange {
  from: string;
  to: string;
  tz: string;
}

/** At most this many items in a feed answer. */
export const MAX_FEED_ITEMS = 50;

/** At most this many items in an agenda answer, and at most this many days in its range. */
export const MAX_AGENDA_ITEMS = 500;
export const MAX_AGENDA_DAYS = 92;

/** The summary's payments and income are those of the next this many days, today included. */
export const DUE_DAYS = 7;

type SummaryKey = 'balance_today' | 'lowest_balance' | 'payments_due' | 'income_due';
type FeedKey =
  | 'paymentDue'
  | 'incomeDue'
  | 'paid'
  | 'received'
  | 'belowMinimum'
  | 'negative'
  | 'balanceDetail'
  | 'items'
  | 'actuals'
  | 'scenarios'
  | 'categories'
  | 'settings'
  | 'by'
  | 'more';

const summaryLabels: Record<Language, Record<SummaryKey, string>> = {
  en: {
    balance_today: 'Cash today ({currency})',
    lowest_balance: 'Lowest balance ahead, {date} ({currency})',
    payments_due: `Payments in the next ${DUE_DAYS} days ({currency})`,
    income_due: `Income in the next ${DUE_DAYS} days ({currency})`,
  },
  fi: {
    balance_today: 'Kassa tänään ({currency})',
    lowest_balance: 'Pienin saldo jatkossa, {date} ({currency})',
    payments_due: `Maksut seuraavan ${DUE_DAYS} päivän aikana ({currency})`,
    income_due: `Tulot seuraavan ${DUE_DAYS} päivän aikana ({currency})`,
  },
};

const feedLabels: Record<Language, Record<FeedKey, string>> = {
  en: {
    paymentDue: 'Payment due: {name}',
    incomeDue: 'Income expected: {name}',
    paid: 'Paid: {name}',
    received: 'Received: {name}',
    belowMinimum: 'Cash falls below the minimum balance',
    negative: 'Cash runs out: the balance turns negative',
    balanceDetail: 'Forecast balance at the end of the day {amount}',
    items: 'Planned payments changed: {names}',
    actuals: 'Actual payments recorded: {names}',
    scenarios: 'Scenarios changed: {names}',
    categories: 'Categories changed: {names}',
    settings: 'Plan settings changed',
    by: 'By {name}',
    more: '{names} and {count} more',
  },
  fi: {
    paymentDue: 'Maksu erääntyy: {name}',
    incomeDue: 'Tulo odotettavissa: {name}',
    paid: 'Maksettu: {name}',
    received: 'Saatu: {name}',
    belowMinimum: 'Kassa laskee alle vähimmäissaldon',
    negative: 'Kassa loppuu: saldo painuu negatiiviseksi',
    balanceDetail: 'Ennustettu saldo päivän lopussa {amount}',
    items: 'Suunniteltuja maksuja muutettu: {names}',
    actuals: 'Toteutuneita maksuja kirjattu: {names}',
    scenarios: 'Skenaarioita muutettu: {names}',
    categories: 'Luokkia muutettu: {names}',
    settings: 'Suunnitelman asetuksia muutettu',
    by: 'Muutti {name}',
    more: '{names} ja {count} muuta',
  },
};

const MONTHS_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A calendar date as people write it: 15.3.2027 or 15 Mar 2027. */
export function formatDay(date: string, lang: Language): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  return lang === 'fi' ? `${d}.${m}.${y}` : `${d} ${MONTHS_EN[m - 1]} ${y}`;
}

export const fill = (text: string, params: Record<string, string>) => text.replace(/\{(\w+)\}/g, (m, k: string) => params[k] ?? m);

/** Plain text of at most `max` characters, cut with an ellipsis. */
export const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).trimEnd()}…`);

/** The app's pages: the client uses hash addresses (#/forecast). */
export const pageUrl = (publicUrl: string, page: '' | 'plan' | 'forecast' | 'actuals' | 'scenarios' | 'settings') => `${publicUrl}/#/${page}`;

/** Cents to whole currency units, rounded half away from zero, for the summary's whole numbers. */
export const wholeUnits = (cents: number) => Math.sign(cents) * Math.round(Math.abs(cents) / 100) + 0;

export interface Plan {
  settings: SharedSettings;
  categories: Category[];
  scenarios: Scenario[];
  items: PlannedItem[];
  actuals: Actual[];
  links: SourceLink[];
}

/** The plan and its base plan's forecast, or null before anyone has opened the app (nothing to show). */
export function basePlan(db: Db): { plan: Plan; forecast: Forecast } | null {
  if (!db.prepare("SELECT 1 FROM records WHERE kind = 'settings'").get()) return null;
  const plan = readPlan(db);
  const scenario = plan.scenarios.find((s) => s.id === BASE_SCENARIO_ID);
  if (!scenario) return null;
  return { plan, forecast: buildForecast({ settings: plan.settings, items: plan.items, actuals: plan.actuals, links: plan.links, scenario }, 'month') };
}

/** The balance at the end of a day: the opening balance before the forecast starts. */
function balanceOn(forecast: Forecast, date: string): number {
  let balance = forecast.opening;
  for (const d of forecast.daily) {
    if (d.date > date) break;
    balance = d.balance;
  }
  return balance;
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
 * goes on keeps its start, so the bell's notification stays the same from day to day. Null when there is none, or when the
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

/** Danger below zero, a warning below the minimum balance; never for a value shown as zero (the contract's rule). */
const toneOf = (balance: number, minimum: number): Tone =>
  wholeUnits(balance) === 0 ? 'neutral' : balance < 0 ? 'danger' : minimum > 0 && balance < minimum ? 'warning' : 'neutral';

/**
 * The numbers of the base plan for the dashboard: the forecast cash balance today, the lowest balance from today to
 * the end of the plan (with its date), and the planned payments and income of the next seven days. Amounts are whole
 * units of the plan's currency, which the labels name.
 */
export function suiteSummaryItems(db: Db, lang: Language, publicUrl: string, today: string): SummaryItem[] {
  const base = basePlan(db);
  if (!base) return [];
  const { plan, forecast } = base;
  const l = summaryLabels[lang];
  const currency = plan.settings.currency;
  const minimum = plan.settings.minimumBalance;
  const items: SummaryItem[] = [];

  const now = balanceOn(forecast, today);
  items.push({ id: 'balance_today', label: fill(l.balance_today, { currency }), value: wholeUnits(now), tone: toneOf(now, minimum), url: pageUrl(publicUrl, '') });

  if (today <= forecast.end) {
    let lowest = now;
    let lowestDate = today < forecast.start ? forecast.start : today;
    for (const d of forecast.daily) {
      if (d.date > today && d.balance < lowest) {
        lowest = d.balance;
        lowestDate = d.date;
      }
    }
    items.push({
      id: 'lowest_balance',
      label: fill(l.lowest_balance, { date: formatDay(lowestDate, lang), currency }),
      value: wholeUnits(lowest),
      tone: toneOf(lowest, minimum),
      url: pageUrl(publicUrl, 'forecast'),
    });
  }

  // Planned payments and income still to come: actual payments are already done.
  const last = addDays(today, DUE_DAYS - 1);
  let out = 0;
  let income = 0;
  for (const f of forecast.flows) {
    if (f.kind !== 'planned' || f.date < today || f.date > last) continue;
    if (f.amount < 0) out -= f.amount;
    else income += f.amount;
  }
  items.push({ id: 'payments_due', label: fill(l.payments_due, { currency }), value: wholeUnits(out), tone: 'neutral', url: pageUrl(publicUrl, 'plan') });
  items.push({ id: 'income_due', label: fill(l.income_due, { currency }), value: wholeUnits(income), tone: 'neutral', url: pageUrl(publicUrl, 'plan') });
  return items;
}

/** A part of a feed id from an id of the app: ids of the app may have capitals, which feed ids may not. */
function idPart(id: string): string {
  return /^[a-z0-9_-]{1,40}$/.test(id) ? id : createHash('sha256').update(id).digest('hex').slice(0, 32);
}

/** Feed and agenda items in the order of the contract: by time, then by id. */
const byTime = (a: { at: number; item: FeedItem }, b: { at: number; item: FeedItem }) => a.at - b.at || a.item.id.localeCompare(b.item.id);

/**
 * The agenda items of the days from `range.from` to `range.to` in the base plan's forecast: each planned payment and
 * income on its due date, the actual payments of the days the forecast uses actuals for (done, so "good"), and the
 * days the balance first falls below the minimum balance and below zero. All are all-day items: the plan has dates,
 * not times. A payment due today is a warning, and a negative balance a danger. The nearest 500 are kept.
 *
 * Nothing is late in this app: a planned payment whose day has passed counts as paid in the balance until actual
 * payments replace it, so it is neutral. Only a shortage of cash that goes on keeps its tone after its first day.
 *
 * With `all` (the dashboard's `scope=all`) the balance days are those of the shortage the app's bell tells about: the one
 * that goes on or the next one ahead, also when an earlier one is over.
 */
export function suiteAgendaItems(db: Db, lang: Language, publicUrl: string, range: AgendaRange, today: string, all: boolean): FeedItem[] {
  const base = basePlan(db);
  if (!base) return [];
  const { plan, forecast } = base;
  const l = feedLabels[lang];
  const money = (cents: number) => formatMoney(cents, plan.settings.currency, lang);
  const categories = new Map(plan.categories.map((c) => [c.id, c.name]));
  const items: { at: number; item: FeedItem }[] = [];
  const startOf = new Map<string, number>();
  const dayStart = (date: string) => {
    let ms = startOf.get(date);
    if (ms === undefined) startOf.set(date, (ms = startOfDayInZone(date, range.tz)));
    return ms;
  };
  const add = (date: string, id: string, title: string, detail: string, tone: Tone, url: string) =>
    items.push({
      at: dayStart(date),
      item: {
        id,
        kind: 'agenda',
        time: formatInZone(dayStart(date), range.tz),
        allDay: true,
        title: clip(title, 160),
        ...(detail ? { detail: clip(detail, 200) } : {}),
        tone,
        url,
        mine: false,
      },
    });

  for (const f of forecast.flows) {
    if (f.date < range.from || f.date > range.to) continue;
    const category = f.categoryId ? categories.get(f.categoryId) : undefined;
    const detail = [money(Math.abs(f.amount)), category].filter(Boolean).join(' · ');
    if (f.kind === 'planned') {
      const key = f.direction === 'out' ? 'paymentDue' : 'incomeDue';
      const tone: Tone = f.direction === 'out' && f.date === today ? 'warning' : 'neutral';
      add(f.date, `payment:${idPart(f.sourceId)}:${f.plannedDate}`, fill(l[key], { name: f.name }), detail, tone, pageUrl(publicUrl, 'plan'));
    } else {
      const key = f.direction === 'out' ? 'paid' : 'received';
      add(f.date, `actual:${idPart(f.sourceId)}`, fill(l[key], { name: f.name }), detail, 'good', pageUrl(publicUrl, 'actuals'));
    }
  }
  const shortage = shortageAhead(forecast, plan.settings.minimumBalance, today);
  const low = all ? (shortage?.start ?? null) : forecast.firstBelowMinimum;
  const negative = all ? (shortage?.negative ?? null) : forecast.firstNegative;
  const alerts: [string | null, 'belowMinimum' | 'negative', Tone][] = [
    [low, 'belowMinimum', 'warning'],
    [negative, 'negative', 'danger'],
  ];
  for (const [date, key, tone] of alerts) {
    // Below zero is also below the minimum: the stronger alert is enough on the same day.
    if (date === null || date < range.from || date > range.to) continue;
    if (key === 'belowMinimum' && negative === date) continue;
    const over = date < today && (!shortage || date < shortage.start);
    const detail = fill(l.balanceDetail, { amount: money(balanceOn(forecast, date)) });
    add(date, `balance:${key === 'negative' ? 'negative' : 'low'}:${date}`, l[key], detail, over ? 'neutral' : tone, pageUrl(publicUrl, 'forecast'));
  }

  // The nearest ones: from today on first, then the past, latest first.
  const todayMs = dayStart(today < range.from ? range.from : today > range.to ? range.to : today);
  const kept = items
    .sort((a, b) => Number(a.at < todayMs) - Number(b.at < todayMs) || (a.at < todayMs ? b.at - a.at : a.at - b.at))
    .slice(0, MAX_AGENDA_ITEMS);
  return kept.sort(byTime).map((i) => i.item);
}

interface ActivityRow {
  kind: 'settings' | 'categories' | 'scenarios' | 'items' | 'actuals';
  data: string;
  version: number;
  created_at: string;
  updated_at: string;
  created_by: number | null;
  updated_by: number | null;
  created_by_name: string | null;
  updated_by_name: string | null;
}

/**
 * The day's agenda items and the changes of the plan during the day, up to now: per kind of record and person, the
 * names of what they added or changed (an import of a thousand actual payments is one item), and the plan settings.
 * The choices for records of other apps (links) have no names and are left out. What the person changed is theirs
 * (`mine`), by their user in this app, never by name.
 */
export function suiteFeedItems(db: Db, userId: number, lang: Language, publicUrl: string, day: FeedDay, now: Date, today: string): FeedItem[] {
  const l = feedLabels[lang];
  const start = new Date(startOfDayInZone(day.date, day.tz)).toISOString();
  const endMs = Math.min(startOfDayInZone(addDays(day.date, 1), day.tz), now.getTime() + 1);
  const end = new Date(Math.max(Date.parse(start), endMs)).toISOString();
  const rows = db
    .prepare(
      `SELECT r.kind, r.data, r.version, r.created_at, r.updated_at, r.created_by, r.updated_by,
              cu.name AS created_by_name, uu.name AS updated_by_name
         FROM records r
         LEFT JOIN users cu ON cu.id = r.created_by
         LEFT JOIN users uu ON uu.id = r.updated_by
        WHERE r.kind <> 'links' AND ((r.created_at >= ? AND r.created_at < ?) OR (r.updated_at >= ? AND r.updated_at < ?))
        ORDER BY r.updated_at, r.rowid`,
    )
    .all(start, end, start, end) as unknown as ActivityRow[];

  const items = suiteAgendaItems(db, lang, publicUrl, { from: day.date, to: day.date, tz: day.tz }, today, true).map((item) => ({ at: Date.parse(item.time), item }));

  // The day's changes, grouped by kind and by the person who made them (who changed a record last).
  const groups = new Map<string, { kind: ActivityRow['kind']; by: string | null; userId: number | null; at: string; names: string[] }>();
  for (const r of rows) {
    // Created during the day and not changed since: the creator; otherwise who changed it last.
    const changed = r.updated_at >= start && r.updated_at < end;
    const at = changed ? r.updated_at : r.created_at;
    const byId = changed ? r.updated_by : r.created_by;
    const by = changed ? r.updated_by_name : r.created_by_name;
    // Records the app created by itself (the defaults of a new plan) are nobody's activity.
    if (byId === null) continue;
    const key = `${r.kind}:${byId}`;
    const group = groups.get(key) ?? { kind: r.kind, by, userId: byId, at, names: [] };
    if (at > group.at) group.at = at;
    if (r.kind !== 'settings') group.names.push((JSON.parse(r.data) as { name: string }).name);
    groups.set(key, group);
  }
  const url: Record<ActivityRow['kind'], string> = {
    settings: pageUrl(publicUrl, 'settings'),
    categories: pageUrl(publicUrl, 'settings'),
    scenarios: pageUrl(publicUrl, 'scenarios'),
    items: pageUrl(publicUrl, 'plan'),
    actuals: pageUrl(publicUrl, 'actuals'),
  };
  for (const g of groups.values()) {
    const shown = g.names.slice(0, 3).join(', ');
    const names = g.names.length > 3 ? fill(l.more, { names: shown, count: String(g.names.length - 3) }) : shown;
    items.push({
      at: Date.parse(g.at),
      item: {
        id: `activity:${g.kind}:${g.userId}`,
        kind: 'activity',
        time: formatInZone(Date.parse(g.at), day.tz),
        allDay: false,
        title: clip(g.kind === 'settings' ? l.settings : fill(l[g.kind], { names }), 160),
        ...(g.by ? { detail: clip(fill(l.by, { name: g.by }), 200) } : {}),
        tone: 'neutral',
        url: url[g.kind],
        mine: g.userId === userId,
      },
    });
  }
  return items
    .sort(byTime)
    .slice(0, MAX_FEED_ITEMS)
    .map((i) => i.item);
}
