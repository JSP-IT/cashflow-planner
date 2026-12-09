import { describe, expect, it } from 'vitest';
import { newScenario } from '../src/domain/defaults';
import { compareActuals } from '../src/forecast/compare';
import { balanceOn, buildForecast, horizonOf, periodsOf, plannedFlows } from '../src/forecast/forecast';
import { actual, base, input, item, recurring, settings } from './helpers';

describe('horizon and periods', () => {
  it('covers the opening month and the following months', () => {
    expect(horizonOf({ openingDate: '2026-12-09', horizonMonths: 1 })).toEqual({ start: '2026-12-09', end: '2026-12-31' });
    expect(horizonOf({ openingDate: '2026-12-09', horizonMonths: 3 })).toEqual({ start: '2026-12-09', end: '2027-02-28' });
  });

  it('splits the horizon into months or ISO weeks with partial ends', () => {
    const range = { start: '2026-12-09', end: '2027-01-31' };
    expect(periodsOf(range, 'month').map((p) => [p.key, p.start, p.end])).toEqual([
      ['2026-12', '2026-12-09', '2026-12-31'],
      ['2027-01', '2027-01-01', '2027-01-31'],
    ]);
    const weeks = periodsOf(range, 'week');
    expect(weeks[0]).toMatchObject({ key: '2026-W50', start: '2026-12-09', end: '2026-12-13' });
    // The week of New Year belongs to 2026 (week 53) and spans both months.
    expect(weeks.find((w) => w.key === '2026-W53')).toMatchObject({ start: '2026-12-28', end: '2027-01-03' });
    expect(weeks.at(-1)).toMatchObject({ key: '2027-W04', start: '2027-01-25', end: '2027-01-31' });
  });
});

describe('forecast', () => {
  const salary = item({ name: 'Salaries', amount: 600_000, date: '2026-01-15', recurrence: recurring({}) });
  const sales = item({ name: 'Sales', direction: 'in', amount: 700_000, date: '2026-01-28', recurrence: recurring({}) });

  it('adds the payments to the opening balance month by month', () => {
    const f = buildForecast(input({ settings: settings({ openingBalance: 100_000, horizonMonths: 3 }), items: [salary, sales] }), 'month');
    expect(f.periods.map((p) => [p.opening, p.inflow, p.outflow, p.closing])).toEqual([
      [100_000, 700_000, 600_000, 200_000],
      [200_000, 700_000, 600_000, 300_000],
      [300_000, 700_000, 600_000, 400_000],
    ]);
    expect(f.totalIn).toBe(2_100_000);
    expect(f.totalOut).toBe(1_800_000);
    expect(f.closing).toBe(400_000);
  });

  it('finds a negative balance in the middle of a month that ends positive', () => {
    const f = buildForecast(input({ settings: settings({ openingBalance: 100_000, horizonMonths: 2 }), items: [salary, sales] }), 'month');
    // 15 January: 1 000.00 - 6 000.00 = -5 000.00, back to +2 000.00 on 28 January.
    expect(f.periods[0]!.closing).toBe(200_000);
    expect(f.periods[0]!.lowest).toBe(-500_000);
    expect(f.periods[0]!.lowestDate).toBe('2026-01-15');
    expect(f.periods[0]!.status).toBe('negative');
    expect(f.firstNegative).toBe('2026-01-15');
    expect(f.lowest).toBe(-500_000);
    expect(f.lowestDate).toBe('2026-01-15');
    expect(balanceOn(f, '2026-01-14')).toBe(100_000);
    expect(balanceOn(f, '2026-01-20')).toBe(-500_000);
  });

  it('warns below the minimum balance before the balance turns negative', () => {
    const f = buildForecast(input({ settings: settings({ openingBalance: 800_000, minimumBalance: 300_000, horizonMonths: 2 }), items: [salary, sales] }), 'month');
    expect(f.firstNegative).toBeNull();
    expect(f.firstBelowMinimum).toBe('2026-01-15');
    expect(f.periods[0]!.status).toBe('low');
  });

  it('flags a negative opening balance on the first day', () => {
    const f = buildForecast(input({ settings: settings({ openingBalance: -1, horizonMonths: 1 }) }), 'month');
    expect(f.firstNegative).toBe('2026-01-01');
    expect(f.periods[0]!.status).toBe('negative');
  });

  it('gives the same totals by week and by month', () => {
    const items = [salary, sales, item({ amount: 12_345, date: '2026-01-05', recurrence: recurring({ frequency: 'weekly' }) })];
    const s = settings({ openingDate: '2026-01-07', openingBalance: 50_000, horizonMonths: 6 });
    const months = buildForecast(input({ settings: s, items }), 'month');
    const weeks = buildForecast(input({ settings: s, items }), 'week');
    expect(weeks.totalIn).toBe(months.totalIn);
    expect(weeks.totalOut).toBe(months.totalOut);
    expect(weeks.closing).toBe(months.closing);
    expect(weeks.lowest).toBe(months.lowest);
    expect(weeks.periods.reduce((sum, p) => sum + p.net, 0)).toBe(months.closing - 50_000);
    expect(weeks.periods[0]!.start).toBe('2026-01-07');
  });

  it('ignores payments before the opening date', () => {
    const f = buildForecast(input({ settings: settings({ openingDate: '2026-01-20', horizonMonths: 1 }), items: [salary, sales] }), 'month');
    expect(f.totalOut).toBe(0);
    expect(f.totalIn).toBe(700_000);
  });

  it('is reproducible: the same plan gives the same forecast', () => {
    const plan = input({ settings: settings({ openingBalance: 1234, horizonMonths: 12 }), items: [salary, sales] });
    expect(buildForecast(plan, 'week')).toEqual(buildForecast(plan, 'week'));
  });
});

describe('scenarios', () => {
  const sales = item({ name: 'Sales', direction: 'in', amount: 1001, date: '2026-01-10', recurrence: recurring({}) });
  const rent = item({ name: 'Rent', amount: 1000, date: '2026-01-05', recurrence: recurring({}) });

  it('changes amounts per payment and rounds each to whole cents', () => {
    const slow = { ...newScenario('Slow', []), incomeChange: -1500, expenseChange: 1000 };
    const flows = plannedFlows([sales, rent], slow, { start: '2026-01-01', end: '2026-01-31' });
    // 10.01 - 15 % = 8.5085 -> 8.51; 10.00 + 10 % = 11.00
    expect(flows.map((f) => f.amount)).toEqual([-1100, 851]);
  });

  it('delays income and payments, moving them between periods and out of the horizon', () => {
    const late = { ...newScenario('Late', []), incomeDelayDays: 30 };
    const f = buildForecast(input({ settings: settings({ horizonMonths: 2 }), items: [sales, rent], scenario: late }), 'month');
    // January's sales arrive on 9 February; February's would arrive on 12 March, after the horizon.
    expect(f.periods[0]!.inflow).toBe(0);
    expect(f.periods[1]!.inflow).toBe(1001);
    expect(f.flows.find((x) => x.direction === 'in')).toMatchObject({ date: '2026-02-09', plannedDate: '2026-01-10' });
  });

  it('keeps a payment scheduled before the opening date out, even when delayed into the forecast', () => {
    const late = { ...newScenario('Late', []), expenseDelayDays: 10 };
    const before = item({ amount: 500, date: '2025-12-28' });
    const f = buildForecast(input({ settings: settings({ horizonMonths: 1 }), items: [before], scenario: late }), 'month');
    expect(f.flows).toHaveLength(0);
  });

  it('does not count a planned payment twice when actuals cover its scheduled date', () => {
    const late = { ...newScenario('Late', []), incomeDelayDays: 10 };
    const s = settings({ horizonMonths: 2, actualsThrough: '2026-01-31' });
    const received = actual({ date: '2026-01-10', direction: 'in', amount: 1001 });
    const f = buildForecast(input({ settings: s, items: [sales], actuals: [received], scenario: late }), 'month');
    // January's sales are the actual payment; February's planned sales (10 Feb) arrive on 20 Feb.
    expect(f.flows.map((x) => [x.date, x.kind])).toEqual([
      ['2026-01-10', 'actual'],
      ['2026-02-20', 'planned'],
    ]);
  });

  it('leaves out excluded items and adds the scenario’s own items', () => {
    const scenario = newScenario('Van', []);
    const van = item({ name: 'Van', amount: 3_000_000, date: '2026-03-01', scenarioId: scenario.id });
    const withVan = { ...scenario, excludedItemIds: [rent.id] };
    const own = plannedFlows([sales, rent, van], withVan, { start: '2026-01-01', end: '2026-03-31' });
    expect(own.some((f) => f.name === 'Rent')).toBe(false);
    expect(own.some((f) => f.name === 'Van')).toBe(true);
    const inBase = plannedFlows([sales, rent, van], base, { start: '2026-01-01', end: '2026-03-31' });
    expect(inBase.some((f) => f.name === 'Van')).toBe(false);
    expect(inBase.filter((f) => f.name === 'Rent')).toHaveLength(3);
  });

  it('changes the forecast when the scenario changes', () => {
    const plan = input({ settings: settings({ openingBalance: 10_000, horizonMonths: 3 }), items: [sales, rent] });
    const before = buildForecast(plan, 'month');
    const after = buildForecast({ ...plan, scenario: { ...newScenario('Down', []), incomeChange: -10_000 } }, 'month');
    expect(before.closing).toBe(10_000 + 3 * 1001 - 3 * 1000);
    expect(after.closing).toBe(10_000 - 3 * 1000);
    expect(after.totalIn).toBe(0);
  });
});

describe('actuals', () => {
  const rent = item({ name: 'Rent', amount: 100_000, date: '2026-01-05', recurrence: recurring({}) });
  const sales = item({ name: 'Sales', direction: 'in', amount: 300_000, date: '2026-01-20', recurrence: recurring({}) });
  const actuals = [
    actual({ date: '2026-01-05', direction: 'out', amount: 100_000 }),
    actual({ date: '2026-01-25', direction: 'in', amount: 250_000 }),
    actual({ date: '2026-02-05', direction: 'out', amount: 110_000 }),
  ];

  it('uses actual payments up to the actuals date and the plan after it', () => {
    const s = settings({ openingBalance: 50_000, horizonMonths: 3, actualsThrough: '2026-02-10' });
    const f = buildForecast(input({ settings: s, items: [rent, sales], actuals }), 'month');
    expect(f.actualsCutoff).toBe('2026-02-10');
    expect(f.periods[0]!.inflow).toBe(250_000);
    // February: the actual rent and the planned sales of 20 February.
    expect(f.periods[1]!.outflow).toBe(110_000);
    expect(f.periods[1]!.inflow).toBe(300_000);
    expect(f.flows.filter((x) => x.kind === 'actual')).toHaveLength(3);
  });

  it('uses the plan alone when no actuals date is set', () => {
    const f = buildForecast(input({ settings: settings({ horizonMonths: 2 }), items: [rent, sales], actuals }), 'month');
    expect(f.flows.every((x) => x.kind === 'planned')).toBe(true);
    expect(f.actualsCutoff).toBeNull();
  });

  it('compares actuals with the plan by period and category', () => {
    const s = settings({ openingBalance: 50_000, horizonMonths: 3, actualsThrough: '2026-02-10' });
    const c = compareActuals(input({ settings: s, items: [rent, sales], actuals }), 'month')!;
    expect(c.end).toBe('2026-02-10');
    expect(c.periods).toHaveLength(2);
    expect(c.periods[0]).toMatchObject({ plannedIn: 300_000, actualIn: 250_000, plannedOut: 100_000, actualOut: 100_000, variance: -50_000, partial: false });
    // February is compared up to 10 February only: the planned sales of 20 February are not yet due.
    expect(c.periods[1]).toMatchObject({ partial: true, plannedIn: 0, plannedOut: 100_000, actualOut: 110_000, variance: -10_000 });
    expect(c.periods[1]!.actualClosing).toBe(50_000 + 250_000 - 210_000);
    const salesRow = c.categories.find((x) => x.direction === 'in')!;
    expect(salesRow).toMatchObject({ planned: 300_000, actual: 250_000, variance: -50_000 });
  });

  it('compares up to the last actual payment when no date is set', () => {
    const c = compareActuals(input({ settings: settings({ horizonMonths: 3 }), items: [rent], actuals }), 'week')!;
    expect(c.end).toBe('2026-02-05');
    expect(compareActuals(input({ items: [rent] }), 'month')).toBeNull();
  });
});
