import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sampleData } from '../src/domain/samples';
import { buildForecast } from '../src/forecast/forecast';
import { parseBackup } from '../src/io/backup';
import { importActualsCsv, importItemsCsv } from '../src/io/csv';

// The files in samples/ are made by scripts/screenshots.mjs with the example company. They must keep importing.
const sample = (name: string) => readFileSync(resolve('samples', name), 'utf8');

describe('sample files', () => {
  const data = parseBackup(sample('sample-backup.json'));

  it('restores the sample backup and forecasts it', () => {
    expect(data.items).toHaveLength(18);
    expect(data.scenarios.map((s) => s.id)).toContain('base');
    const late = data.scenarios.find((s) => s.incomeDelayDays === 21)!;
    const forecast = buildForecast({ settings: data.settings, items: data.items, actuals: data.actuals, scenario: late }, 'month');
    expect(forecast.firstNegative).not.toBeNull();
    // Closing = opening + income − payments, for every period.
    for (const p of forecast.periods) expect(p.closing).toBe(p.opening + p.inflow - p.outflow);
  });

  it.each([
    ['planned-payments-en.csv', 'en'],
    ['planned-payments-fi.csv', 'fi'],
  ] as const)('imports %s without problems', (name, language) => {
    // The scenario names are in the language of the file.
    const plan = language === 'en' ? data : sampleData('fi', data.settings.openingDate);
    const result = importItemsCsv(sample(name), { categories: plan.categories, scenarios: plan.scenarios }, language);
    expect(result.problems).toEqual([]);
    expect(result.rows).toHaveLength(result.total);
    expect(result.rows.length).toBeGreaterThan(10);
  });

  it('imports the actual payments without problems', () => {
    const result = importActualsCsv(sample('actual-payments-en.csv'), { categories: data.categories }, 'en');
    expect(result.problems).toEqual([]);
    expect(result.rows).toHaveLength(data.actuals.length);
    expect(result.rows.reduce((s, a) => s + (a.direction === 'in' ? a.amount : -a.amount), 0)).toBe(
      data.actuals.reduce((s, a) => s + (a.direction === 'in' ? a.amount : -a.amount), 0),
    );
  });
});
