// The cash flow forecast. Pure functions of the plan: no user interface, storage or clock, so the same plan always
// gives the same forecast, and every rule can be tested on its own. The rules are documented in docs/calculations.md.

import { addDays, addMonths, endOfMonth, endOfWeek, isoWeek, maxDate, minDate, startOfMonth, ymd } from '../domain/dates.ts';
import { applyChange } from '../domain/money.ts';
import type { Actual, Direction, Granularity, PlannedItem, Scenario, Settings, SourceLink } from '../domain/types.ts';
import { occurrences } from './recurrence.ts';

export type ForecastSettings = Pick<Settings, 'openingBalance' | 'openingDate' | 'horizonMonths' | 'minimumBalance' | 'actualsThrough'>;

/** One payment in the forecast: planned (with the scenario applied) or actual. `amount` is signed: + in, − out. */
export interface Flow {
  date: string;
  amount: number;
  direction: Direction;
  name: string;
  categoryId: string | null;
  kind: 'planned' | 'actual';
  /** The planned item or the actual record. */
  sourceId: string;
  /** For planned payments: the date before the scenario's delay, for finding the payment in the plan. */
  plannedDate: string;
}

export interface Range {
  start: string;
  end: string;
}

/** The forecast covers the opening date to the end of the last month of the horizon. */
export function horizonOf(settings: Pick<Settings, 'openingDate' | 'horizonMonths'>): Range {
  const start = settings.openingDate;
  return { start, end: endOfMonth(addMonths(startOfMonth(start), settings.horizonMonths - 1)) };
}

/** Whether an item is part of a scenario: shared items unless excluded, and the scenario's own items. */
export function inScenario(item: PlannedItem, scenario: Scenario): boolean {
  if (item.scenarioId === null) return !scenario.excludedItemIds.includes(item.id);
  return item.scenarioId === scenario.id;
}

/**
 * The planned payments of a scenario within a range: every payment date of every item in the scenario, with the
 * scenario's change applied to each amount (rounded half away from zero to whole cents, per payment) and its delay to
 * each date. Only payments scheduled within the range count: a payment delayed past the end of the range falls out of
 * it, and a payment scheduled before the range stays out even when the delay would move it in, because the opening
 * balance (or the actual payments) already show what happened to it.
 */
export function plannedFlows(items: readonly PlannedItem[], scenario: Scenario, range: Range): Flow[] {
  const flows: Flow[] = [];
  for (const item of items) {
    if (!inScenario(item, scenario)) continue;
    const income = item.direction === 'in';
    const delay = income ? scenario.incomeDelayDays : scenario.expenseDelayDays;
    const amount = applyChange(item.amount, income ? scenario.incomeChange : scenario.expenseChange);
    if (amount === 0) continue;
    for (const plannedDate of occurrences(item.date, item.recurrence, range.start, range.end)) {
      const date = addDays(plannedDate, delay);
      if (date > range.end) continue;
      flows.push({
        date,
        amount: income ? amount : -amount,
        direction: item.direction,
        name: item.name,
        categoryId: item.categoryId,
        kind: 'planned',
        sourceId: item.id,
        plannedDate,
      });
    }
  }
  return sortFlows(flows);
}

export function actualFlows(actuals: readonly Actual[], range: Range): Flow[] {
  return sortFlows(
    actuals
      .filter((a) => a.date >= range.start && a.date <= range.end)
      .map((a) => ({
        date: a.date,
        amount: a.direction === 'in' ? a.amount : -a.amount,
        direction: a.direction,
        name: a.name,
        categoryId: a.categoryId,
        kind: 'actual' as const,
        sourceId: a.id,
        plannedDate: a.date,
      })),
  );
}

function sortFlows(flows: Flow[]): Flow[] {
  return flows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : b.amount - a.amount || a.name.localeCompare(b.name)));
}

/** The date up to which actuals replace the plan, within the horizon, or null when the plan alone is used. */
export function actualsCutoff(settings: ForecastSettings, range: Range): string | null {
  if (settings.actualsThrough === '' || settings.actualsThrough < range.start) return null;
  return minDate(settings.actualsThrough, range.end);
}

/**
 * The payments of the forecast. Without recorded actuals it is the plan. With actuals recorded through a date, the
 * actual payments up to and including that date replace the planned ones, and the plan continues the day after.
 *
 * An actual payment that another app told of counts on its day also after that date: the app no longer expects the money
 * of a paid invoice, so without this it would be nowhere. When the record it was for has been left out of the forecast,
 * its payments are left out too: the plan has that money as an item of its own.
 */
export function forecastFlows(input: ForecastInput): Flow[] {
  const range = horizonOf(input.settings);
  const cutoff = actualsCutoff(input.settings, range);
  const actual = cutoff === null ? [] : actualFlows(input.actuals, { start: range.start, end: cutoff });
  if (cutoff !== null && cutoff >= range.end) return actual;
  const rest = { start: cutoff === null ? range.start : addDays(cutoff, 1), end: range.end };
  const planned = plannedFlows(input.items, input.scenario, rest);
  const paid = actualFlows(
    input.actuals.filter((a) => a.payment && !input.links?.some((l) => l.excluded && l.app === a.payment!.app && l.source === a.payment!.source)),
    rest,
  );
  return [...actual, ...(paid.length === 0 ? planned : sortFlows([...planned, ...paid]))];
}

export interface ForecastInput {
  settings: ForecastSettings;
  items: readonly PlannedItem[];
  actuals: readonly Actual[];
  scenario: Scenario;
  /** The plan's choices for the records of other apps: the payments of a record that is left out are left out too. */
  links?: readonly SourceLink[];
}

export interface Period extends Range {
  key: string;
  /** Month: the year and month (1–12). Week: the ISO week-numbering year and the week number. */
  year: number;
  number: number;
  opening: number;
  inflow: number;
  outflow: number;
  net: number;
  closing: number;
  /** The lowest balance during the period (at its start or at the end of any day) and the first day it is reached. */
  lowest: number;
  lowestDate: string;
  status: BalanceStatus;
}

/** ok; low: below the minimum balance; negative: below zero. */
export type BalanceStatus = 'ok' | 'low' | 'negative';

export function balanceStatus(balance: number, minimumBalance: number): BalanceStatus {
  if (balance < 0) return 'negative';
  if (balance < minimumBalance) return 'low';
  return 'ok';
}

/** The periods of a range: calendar months, or ISO weeks (Monday to Sunday). The first and last may be partial. */
export function periodsOf(range: Range, granularity: Granularity): (Range & { key: string; year: number; number: number })[] {
  const periods: (Range & { key: string; year: number; number: number })[] = [];
  let start = range.start;
  while (start <= range.end) {
    const end = minDate(granularity === 'month' ? endOfMonth(start) : endOfWeek(start), range.end);
    if (granularity === 'month') {
      const { year, month } = ymd(start);
      periods.push({ key: start.slice(0, 7), start, end, year, number: month });
    } else {
      const { year, week } = isoWeek(start);
      periods.push({ key: `${year}-W${String(week).padStart(2, '0')}`, start, end, year, number: week });
    }
    start = addDays(end, 1);
  }
  return periods;
}

export interface Forecast extends Range {
  granularity: Granularity;
  opening: number;
  periods: Period[];
  flows: Flow[];
  totalIn: number;
  totalOut: number;
  closing: number;
  /** The lowest balance of the whole forecast and the first day it is reached. */
  lowest: number;
  lowestDate: string;
  /** The first day the balance is below zero, or null. */
  firstNegative: string | null;
  /** The first day the balance is below the minimum balance (only when one is set), or null. */
  firstBelowMinimum: string | null;
  /** The end-of-day balances of the days with payments, and of the first day: for the charts. */
  daily: { date: string; balance: number }[];
  /** The date up to which actuals are used, or null. */
  actualsCutoff: string | null;
}

/**
 * Builds the forecast: the balance starts at the opening balance on the opening date, every day's payments change it,
 * and each period shows its inflow, outflow, opening, closing and lowest balance. The lowest balance is checked at the
 * end of every day, so a shortage in the middle of a month is found even when the month ends with money in the bank.
 */
export function buildForecast(input: ForecastInput, granularity: Granularity): Forecast {
  const range = horizonOf(input.settings);
  const flows = forecastFlows(input);
  const minimum = Math.max(0, input.settings.minimumBalance);
  const opening = input.settings.openingBalance;

  // End-of-day balances.
  const daily: { date: string; balance: number }[] = [];
  let balance = opening;
  for (let i = 0; i < flows.length; ) {
    const date = flows[i]!.date;
    while (i < flows.length && flows[i]!.date === date) balance += flows[i++]!.amount;
    daily.push({ date, balance });
  }
  if (daily.length === 0 || daily[0]!.date !== range.start) daily.unshift({ date: range.start, balance: opening });

  let lowest = opening;
  let lowestDate = range.start;
  let firstNegative: string | null = opening < 0 ? range.start : null;
  let firstBelowMinimum: string | null = minimum > 0 && opening < minimum ? range.start : null;
  for (const d of daily) {
    if (d.balance < lowest) {
      lowest = d.balance;
      lowestDate = d.date;
    }
    if (firstNegative === null && d.balance < 0) firstNegative = d.date;
    if (firstBelowMinimum === null && minimum > 0 && d.balance < minimum) firstBelowMinimum = d.date;
  }

  const periods: Period[] = [];
  let f = 0;
  let d = 0;
  let running = opening;
  let totalIn = 0;
  let totalOut = 0;
  for (const p of periodsOf(range, granularity)) {
    let inflow = 0;
    let outflow = 0;
    while (f < flows.length && flows[f]!.date <= p.end) {
      const amount = flows[f++]!.amount;
      if (amount > 0) inflow += amount;
      else outflow -= amount;
    }
    let low = running;
    let lowDate = p.start;
    while (d < daily.length && daily[d]!.date <= p.end) {
      if (daily[d]!.balance < low) {
        low = daily[d]!.balance;
        lowDate = daily[d]!.date;
      }
      d++;
    }
    const closing = running + inflow - outflow;
    periods.push({ ...p, opening: running, inflow, outflow, net: inflow - outflow, closing, lowest: low, lowestDate: lowDate, status: balanceStatus(low, minimum) });
    totalIn += inflow;
    totalOut += outflow;
    running = closing;
  }

  return {
    ...range,
    granularity,
    opening,
    periods,
    flows,
    totalIn,
    totalOut,
    closing: running,
    lowest,
    lowestDate,
    firstNegative,
    firstBelowMinimum,
    daily,
    actualsCutoff: actualsCutoff(input.settings, range),
  };
}

/** The balance at the end of a day, from a forecast (the opening balance before the forecast starts). */
export function balanceOn(forecast: Forecast, date: string): number {
  let balance = forecast.opening;
  for (const d of forecast.daily) {
    if (d.date > date) break;
    balance = d.balance;
  }
  return balance;
}

/** The payments of the forecast from one day to another, inclusive. */
export function flowsBetween(forecast: Forecast, from: string, to: string): Flow[] {
  const start = maxDate(from, forecast.start);
  return forecast.flows.filter((f) => f.date >= start && f.date <= to);
}
