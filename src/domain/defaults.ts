// Defaults for a new plan and factories for new records.

import { startOfMonth } from './dates.ts';
import { newId, nowIso } from './ids.ts';
import {
  BASE_SCENARIO_ID,
  type AppData,
  type Category,
  type Direction,
  type Language,
  type PersonalSettings,
  type PlannedItem,
  type Recurrence,
  type Scenario,
  type Settings,
  type SharedSettings,
  type SourceLink,
} from './types.ts';

/** The organisation's part of the settings, without the personal ones (server mode). */
export function sharedSettings(settings: Settings): SharedSettings {
  const { language: _language, activeScenarioId: _scenario, granularity: _granularity, ...shared } = settings;
  return shared;
}

/** The personal part of the settings (server mode). */
export function personalSettings(settings: Settings): PersonalSettings {
  return { language: settings.language, activeScenarioId: settings.activeScenarioId, granularity: settings.granularity };
}

const CATEGORY_NAMES: Record<Language, Record<string, [string, Direction]>> = {
  en: {
    sales: ['Sales', 'in'],
    'other-income': ['Other income', 'in'],
    salaries: ['Salaries', 'out'],
    premises: ['Rent and premises', 'out'],
    purchases: ['Purchases', 'out'],
    taxes: ['Taxes and VAT', 'out'],
    loans: ['Loans and financing', 'out'],
    'other-costs': ['Other costs', 'out'],
  },
  fi: {
    sales: ['Myynti', 'in'],
    'other-income': ['Muut tulot', 'in'],
    salaries: ['Palkat', 'out'],
    premises: ['Vuokra ja toimitilat', 'out'],
    purchases: ['Ostot', 'out'],
    taxes: ['Verot ja ALV', 'out'],
    loans: ['Lainat ja rahoitus', 'out'],
    'other-costs': ['Muut kulut', 'out'],
  },
};

export const BASE_SCENARIO_NAMES: Record<Language, { name: string; description: string }> = {
  en: { name: 'Base plan', description: 'The plan as entered, without changes.' },
  fi: { name: 'Perussuunnitelma', description: 'Suunnitelma sellaisenaan, ilman muutoksia.' },
};

function meta(id = newId(), now = nowIso()) {
  return { id, version: 1, createdAt: now, updatedAt: now };
}

export function defaultCategories(language: Language, now = nowIso()): Category[] {
  return Object.entries(CATEGORY_NAMES[language]).map(([id, [name, direction]]) => ({ ...meta(id, now), name, direction }));
}

export function baseScenario(language: Language, now = nowIso()): Scenario {
  return {
    ...meta(BASE_SCENARIO_ID, now),
    ...BASE_SCENARIO_NAMES[language],
    color: 0,
    incomeChange: 0,
    expenseChange: 0,
    incomeDelayDays: 0,
    expenseDelayDays: 0,
    excludedItemIds: [],
  };
}

export function defaultSettings(language: Language, today: string, now = nowIso()): Settings {
  return {
    version: 1,
    updatedAt: now,
    language,
    currency: 'EUR',
    companyName: '',
    openingBalance: 0,
    openingDate: startOfMonth(today),
    horizonMonths: 12,
    minimumBalance: 0,
    actualsThrough: '',
    activeScenarioId: BASE_SCENARIO_ID,
    granularity: 'month',
  };
}

/** A new, empty plan: default categories and the base plan, starting on the first day of the current month. */
export function initialData(language: Language, today: string): AppData {
  const now = nowIso();
  return {
    settings: defaultSettings(language, today, now),
    categories: defaultCategories(language, now),
    scenarios: [baseScenario(language, now)],
    items: [],
    actuals: [],
    links: [],
  };
}

export const ONCE: Recurrence = { frequency: 'once', interval: 1, until: '', count: 0, weekend: 'none' };

export function newPlannedItem(fields: Partial<PlannedItem> & Pick<PlannedItem, 'name' | 'direction' | 'amount' | 'date'>): PlannedItem {
  return {
    ...meta(),
    recurrence: ONCE,
    categoryId: null,
    scenarioId: null,
    notes: '',
    source: 'manual',
    sourceRef: '',
    ...fields,
  };
}

/** The choices for a record of another app, before the person has chosen anything: in the forecast, no probability. */
export function newSourceLink(app: string, source: string): SourceLink {
  return { ...meta(), app, source, excluded: false, probability: null };
}

export function newScenario(name: string, usedColors: number[]): Scenario {
  const color = [1, 2, 3, 4, 5, 6, 7, 0].find((c) => !usedColors.includes(c)) ?? usedColors.length % 8;
  return {
    ...meta(),
    name,
    description: '',
    color,
    incomeChange: 0,
    expenseChange: 0,
    incomeDelayDays: 0,
    expenseDelayDays: 0,
    excludedItemIds: [],
  };
}

/** Increases the version of a changed record and sets its time of change. */
export function touched<T extends { version: number; updatedAt: string }>(record: T, now = nowIso()): T {
  return { ...record, version: record.version + 1, updatedAt: now };
}
