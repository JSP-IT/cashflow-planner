import { baseScenario, newPlannedItem } from '../src/domain/defaults';
import type { Actual, PlannedItem, Recurrence, Scenario } from '../src/domain/types';
import type { ForecastInput, ForecastSettings } from '../src/forecast/forecast';

export const base: Scenario = baseScenario('en', '2026-01-01T00:00:00.000Z');

export function settings(fields: Partial<ForecastSettings> = {}): ForecastSettings {
  return { openingBalance: 0, openingDate: '2026-01-01', horizonMonths: 12, minimumBalance: 0, actualsThrough: '', ...fields };
}

export function recurring(fields: Partial<Recurrence>): Recurrence {
  return { frequency: 'monthly', interval: 1, until: '', count: 0, weekend: 'none', ...fields };
}

export function item(fields: Partial<PlannedItem> & Pick<PlannedItem, 'amount' | 'date'>): PlannedItem {
  return newPlannedItem({ name: 'Item', direction: 'out', ...fields });
}

let actualNo = 0;
export function actual(fields: Partial<Actual> & Pick<Actual, 'amount' | 'date' | 'direction'>): Actual {
  actualNo++;
  return {
    id: `actual-${actualNo}`,
    version: 1,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    name: 'Actual',
    categoryId: null,
    notes: '',
    source: 'manual',
    sourceRef: '',
    ...fields,
  };
}

export function input(fields: Partial<ForecastInput> = {}): ForecastInput {
  return { settings: settings(), items: [], actuals: [], scenario: base, ...fields };
}
