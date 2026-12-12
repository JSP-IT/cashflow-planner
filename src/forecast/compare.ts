// Actual versus forecast. The plan (with the chosen scenario, without actuals) is compared with the recorded actual
// payments, period by period and category by category, up to the date through which actuals are recorded (or the
// last actual payment when no date is set). A period that is only partly recorded is compared for its recorded days.

import { minDate } from '../domain/dates.ts';
import type { Granularity } from '../domain/types.ts';
import { actualFlows, horizonOf, periodsOf, plannedFlows, type Flow, type ForecastInput, type Range } from './forecast.ts';

export interface ComparisonPeriod extends Range {
  key: string;
  year: number;
  number: number;
  /** True when only part of the period is recorded; the planned figures then cover the same days. */
  partial: boolean;
  plannedIn: number;
  plannedOut: number;
  actualIn: number;
  actualOut: number;
  plannedNet: number;
  actualNet: number;
  /** Actual net minus planned net: positive is better than planned. */
  variance: number;
  plannedClosing: number;
  actualClosing: number;
}

export interface CategoryComparison {
  categoryId: string | null;
  direction: 'in' | 'out';
  planned: number;
  actual: number;
  /** For income actual − planned, for payments planned − actual: positive is better than planned either way. */
  variance: number;
}

export interface Comparison extends Range {
  periods: ComparisonPeriod[];
  categories: CategoryComparison[];
  plannedNet: number;
  actualNet: number;
}

/** The compared range: from the opening date to the actuals date, or to the last actual payment. Null without actuals. */
export function comparisonRange(input: ForecastInput): Range | null {
  const horizon = horizonOf(input.settings);
  let end = input.settings.actualsThrough;
  if (end === '') {
    for (const a of input.actuals) if (a.date >= horizon.start && a.date <= horizon.end && a.date > end) end = a.date;
  }
  if (end === '' || end < horizon.start) return null;
  return { start: horizon.start, end: minDate(end, horizon.end) };
}

function sums(flows: Flow[], from: string, to: string): { inflow: number; outflow: number } {
  let inflow = 0;
  let outflow = 0;
  for (const f of flows) {
    if (f.date < from || f.date > to) continue;
    if (f.amount > 0) inflow += f.amount;
    else outflow -= f.amount;
  }
  return { inflow, outflow };
}

export function compareActuals(input: ForecastInput, granularity: Granularity): Comparison | null {
  const range = comparisonRange(input);
  if (!range) return null;
  const planned = plannedFlows(input.items, input.scenario, range);
  const actual = actualFlows(input.actuals, range);
  const fullPeriods = periodsOf(horizonOf(input.settings), granularity);
  const periods: ComparisonPeriod[] = [];
  let plannedBalance = input.settings.openingBalance;
  let actualBalance = input.settings.openingBalance;
  for (const p of fullPeriods) {
    if (p.start > range.end) break;
    const end = minDate(p.end, range.end);
    const pl = sums(planned, p.start, end);
    const ac = sums(actual, p.start, end);
    const plannedNet = pl.inflow - pl.outflow;
    const actualNet = ac.inflow - ac.outflow;
    plannedBalance += plannedNet;
    actualBalance += actualNet;
    periods.push({
      key: p.key,
      year: p.year,
      number: p.number,
      start: p.start,
      end,
      partial: end < p.end,
      plannedIn: pl.inflow,
      plannedOut: pl.outflow,
      actualIn: ac.inflow,
      actualOut: ac.outflow,
      plannedNet,
      actualNet,
      variance: actualNet - plannedNet,
      plannedClosing: plannedBalance,
      actualClosing: actualBalance,
    });
  }

  const byCategory = new Map<string, CategoryComparison>();
  const add = (f: Flow, field: 'planned' | 'actual') => {
    const key = `${f.direction}:${f.categoryId ?? ''}`;
    const row = byCategory.get(key) ?? { categoryId: f.categoryId, direction: f.direction, planned: 0, actual: 0, variance: 0 };
    row[field] += Math.abs(f.amount);
    byCategory.set(key, row);
  };
  for (const f of planned) add(f, 'planned');
  for (const f of actual) add(f, 'actual');
  const categories = [...byCategory.values()].map((c) => ({ ...c, variance: c.direction === 'in' ? c.actual - c.planned : c.planned - c.actual }));
  categories.sort((a, b) => (a.direction === b.direction ? Math.abs(b.variance) - Math.abs(a.variance) : a.direction === 'in' ? -1 : 1));

  return {
    ...range,
    periods,
    categories,
    plannedNet: plannedBalance - input.settings.openingBalance,
    actualNet: actualBalance - input.settings.openingBalance,
  };
}
