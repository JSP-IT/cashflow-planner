// The example company: a small renovation business with salaries, taxes, rent, leasing, a bank loan, regular
// customers and a few larger projects. The plan starts two months before today, so it also has two months of actual
// payments to compare with the plan. Every name and figure is invented.

import { addDays, addMonths, endOfMonth, isoOf, isoWeekday, startOfMonth, ymd } from './dates.ts';
import { applyChange } from './money.ts';
import { baseScenario, defaultCategories, defaultSettings, newScenario } from './defaults.ts';
import { newId, nowIso } from './ids.ts';
import type { Actual, AppData, Direction, Language, PlannedItem, Recurrence, Scenario, WeekendRule } from './types.ts';
import { occurrences } from '../forecast/recurrence.ts';

type Repeat = 'once' | 'weekly' | 'monthly' | 'quarterly' | 'yearly';

interface SampleItem {
  key: string;
  en: string;
  fi: string;
  direction: Direction;
  /** Euros. */
  amount: number;
  /** Months after the opening month, and the day of the month. */
  month: number;
  day: number;
  repeat: Repeat;
  category: string;
  weekend?: WeekendRule;
  count?: number;
  /** The scenario the item belongs to, by key. */
  scenario?: string;
  notes?: [string, string];
}

const ITEMS: SampleItem[] = [
  { key: 'private', en: 'Private customers', fi: 'Yksityisasiakkaat', direction: 'in', amount: 5400, month: 0, day: 5, repeat: 'weekly', category: 'sales', notes: ['Card and invoice payments, weekly on average.', 'Kortti- ja laskumaksut, keskimäärin viikoittain.'] },
  { key: 'contracts', en: 'Housing company maintenance contracts', fi: 'Taloyhtiöiden huoltosopimukset', direction: 'in', amount: 12_800, month: 0, day: 31, repeat: 'monthly', category: 'sales', weekend: 'previous' },
  { key: 'stairwell', en: 'Stairwell renovation, Seaside Housing Company', fi: 'Porraskäytävän remontti, As Oy Rantapuisto', direction: 'in', amount: 31_375, month: 2, day: 16, repeat: 'once', category: 'sales', notes: ['Accepted quotation Q-2026-0041, payment term 14 days.', 'Hyväksytty tarjous Q-2026-0041, maksuehto 14 pv.'] },
  { key: 'facade1', en: 'Facade project, first instalment', fi: 'Julkisivuprojekti, 1. erä', direction: 'in', amount: 18_000, month: 6, day: 15, repeat: 'once', category: 'sales' },
  { key: 'facade2', en: 'Facade project, final instalment', fi: 'Julkisivuprojekti, loppuerä', direction: 'in', amount: 24_000, month: 8, day: 15, repeat: 'once', category: 'sales' },
  { key: 'salaries', en: 'Salaries', fi: 'Palkat', direction: 'out', amount: 14_600, month: 0, day: 15, repeat: 'monthly', category: 'salaries', weekend: 'previous' },
  { key: 'employer', en: 'Withholding tax and employer contributions', fi: 'Ennakonpidätykset ja työnantajamaksut', direction: 'out', amount: 5200, month: 0, day: 12, repeat: 'monthly', category: 'taxes', weekend: 'next' },
  { key: 'vat', en: 'VAT', fi: 'Arvonlisävero', direction: 'out', amount: 3800, month: 0, day: 12, repeat: 'monthly', category: 'taxes', weekend: 'next' },
  { key: 'prepaid', en: 'Prepayment of income tax', fi: 'Ennakkovero', direction: 'out', amount: 1900, month: 0, day: 23, repeat: 'monthly', category: 'taxes', weekend: 'next' },
  { key: 'rent', en: 'Workshop rent', fi: 'Verstaan vuokra', direction: 'out', amount: 2150, month: 0, day: 1, repeat: 'monthly', category: 'premises' },
  { key: 'materials', en: 'Materials and supplies', fi: 'Materiaalit ja tarvikkeet', direction: 'out', amount: 7400, month: 0, day: 25, repeat: 'monthly', category: 'purchases', weekend: 'next' },
  { key: 'leasing', en: 'Van leasing', fi: 'Pakettiautojen leasing', direction: 'out', amount: 1780, month: 0, day: 5, repeat: 'monthly', category: 'loans' },
  { key: 'loan', en: 'Bank loan repayment', fi: 'Pankkilainan lyhennys', direction: 'out', amount: 2400, month: 0, day: 28, repeat: 'quarterly', category: 'loans', weekend: 'next', count: 12 },
  { key: 'insurance', en: 'Business insurance', fi: 'Yritysvakuutus', direction: 'out', amount: 3620, month: 3, day: 1, repeat: 'yearly', category: 'other-costs', weekend: 'next' },
  { key: 'accounting', en: 'Accounting and software', fi: 'Kirjanpito ja ohjelmistot', direction: 'out', amount: 610, month: 0, day: 10, repeat: 'monthly', category: 'other-costs' },
  { key: 'holiday', en: 'Holiday pay', fi: 'Lomarahat', direction: 'out', amount: 8900, month: 8, day: 15, repeat: 'once', category: 'salaries', weekend: 'previous' },
  { key: 'vandown', en: 'New van, down payment', fi: 'Uusi pakettiauto, käsiraha', direction: 'out', amount: 30_000, month: 5, day: 10, repeat: 'once', category: 'loans', scenario: 'van' },
  { key: 'vanloan', en: 'New van, loan instalment', fi: 'Uusi pakettiauto, lainaerä', direction: 'out', amount: 1150, month: 6, day: 5, repeat: 'monthly', category: 'loans', scenario: 'van', count: 48 },
];

const SCENARIOS: Record<string, { en: [string, string]; fi: [string, string]; change: Partial<Scenario> }> = {
  late: {
    en: ['Customers pay three weeks late', 'All income arrives 21 days later than planned.'],
    fi: ['Asiakkaat maksavat kolme viikkoa myöhässä', 'Kaikki tulot saapuvat 21 päivää suunniteltua myöhemmin.'],
    change: { incomeDelayDays: 21 },
  },
  quiet: {
    en: ['Sales 15 % lower', 'Every income payment is 15 % smaller than planned.'],
    fi: ['Myynti 15 % pienempi', 'Jokainen tulo on 15 % suunniteltua pienempi.'],
    change: { incomeChange: -1500 },
  },
  van: {
    en: ['New van in spring', 'Replaces the leased vans with an own van: a down payment and a loan.'],
    fi: ['Uusi pakettiauto keväällä', 'Leasing-autojen tilalle oma auto: käsiraha ja laina.'],
    change: {},
  },
};

/** Differences between plan and reality in the example's actual payments, by item and payment number, in basis points. */
const ACTUAL_CHANGES: Record<string, number[]> = {
  private: [-800, 1200, -1500, 300, 0, -2200, 900, 500, -400],
  contracts: [0, 0],
  materials: [1100, 600],
  vat: [-900, 1400],
};

const RECURRENCE: Record<Repeat, Pick<Recurrence, 'frequency' | 'interval'>> = {
  once: { frequency: 'once', interval: 1 },
  weekly: { frequency: 'weekly', interval: 1 },
  monthly: { frequency: 'monthly', interval: 1 },
  quarterly: { frequency: 'monthly', interval: 3 },
  yearly: { frequency: 'yearly', interval: 1 },
};

/** The example plan, in the given language, with the plan starting on the first day of the month two months ago. */
export function sampleData(language: Language, today: string): AppData {
  const now = nowIso();
  const opening = startOfMonth(addMonths(today, -2));
  const actualsThrough = endOfMonth(addMonths(today, -1));
  const settings = {
    ...defaultSettings(language, today, now),
    companyName: language === 'fi' ? 'Rantakadun Remontti Oy' : 'Harbour Lane Renovations Ltd',
    openingBalance: 3_600_000,
    openingDate: opening,
    horizonMonths: 12,
    minimumBalance: 800_000,
    actualsThrough,
  };
  const categories = defaultCategories(language, now);
  const scenarios: Scenario[] = [baseScenario(language, now)];
  const scenarioIds: Record<string, string> = {};
  for (const [key, s] of Object.entries(SCENARIOS)) {
    const scenario = { ...newScenario(s[language][0], scenarios.map((x) => x.color)), description: s[language][1], ...s.change, createdAt: now, updatedAt: now };
    scenarioIds[key] = scenario.id;
    scenarios.push(scenario);
  }

  const items: PlannedItem[] = ITEMS.map((s) => {
    const first = addMonths(opening, s.month, 1);
    const { year, month } = ymd(first);
    // Weekly items give the ISO weekday (5 = Friday) instead of the day of the month.
    const date = s.repeat === 'weekly' ? addDays(first, (s.day - isoWeekday(first) + 7) % 7) : isoOf(year, month, Math.min(s.day, ymd(endOfMonth(first)).day));
    return {
      id: newId(),
      version: 1,
      createdAt: now,
      updatedAt: now,
      name: s[language],
      direction: s.direction,
      amount: s.amount * 100,
      date,
      recurrence: { ...RECURRENCE[s.repeat], until: '', count: s.count ?? 0, weekend: s.weekend ?? 'none' },
      categoryId: s.category,
      scenarioId: s.scenario ? scenarioIds[s.scenario]! : null,
      notes: s.notes ? s.notes[language === 'fi' ? 1 : 0] : '',
      source: 'sample',
      sourceRef: s.key,
    };
  });
  // The new van replaces the leased ones.
  const van = scenarios.find((x) => x.id === scenarioIds.van)!;
  van.excludedItemIds = [items[ITEMS.findIndex((s) => s.key === 'leasing')]!.id];

  // Actual payments: the plan's payments with the differences above, and one surprise.
  const actuals: Actual[] = [];
  items.forEach((item, i) => {
    if (item.scenarioId !== null) return;
    const changes = ACTUAL_CHANGES[ITEMS[i]!.key] ?? [];
    occurrences(item.date, item.recurrence, opening, actualsThrough).forEach((date, n) => {
      actuals.push({
        id: newId(),
        version: 1,
        createdAt: now,
        updatedAt: now,
        date,
        name: item.name,
        direction: item.direction,
        amount: applyChange(item.amount, changes[n] ?? 0),
        categoryId: item.categoryId,
        notes: '',
        source: 'sample',
        sourceRef: ITEMS[i]!.key,
      });
    });
  });
  actuals.push({
    id: newId(),
    version: 1,
    createdAt: now,
    updatedAt: now,
    date: isoOf(ymd(addMonths(opening, 1)).year, ymd(addMonths(opening, 1)).month, 18),
    name: language === 'fi' ? 'Pakettiauton korjaus' : 'Van repair',
    direction: 'out',
    amount: 124_000,
    categoryId: 'other-costs',
    notes: language === 'fi' ? 'Ei suunniteltu.' : 'Not planned.',
    source: 'sample',
    sourceRef: 'repair',
  });
  actuals.sort((a, b) => a.date.localeCompare(b.date));
  return { settings, categories, scenarios, items, actuals, links: [] };
}
