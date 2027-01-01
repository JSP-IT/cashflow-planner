// The data model. Amounts are whole minor units (cents) in the plan's currency, percentages are basis points
// (hundredths of a percent) and dates are ISO calendar dates (YYYY-MM-DD) without a time or time zone.
//
// Every stored record has a stable id that never changes and a version that grows by one with every change. The
// application stores everything in the browser; the ids and versions let a later version share the same records with
// a server (as Business Suite's other browser apps do) without changing the model.

export const LANGUAGES = ['fi', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];

export const CURRENCIES = ['EUR', 'SEK', 'NOK', 'DKK', 'USD', 'GBP'] as const;
export type CurrencyCode = (typeof CURRENCIES)[number];

/** Money coming in (income) or going out (payments). Amounts are always positive; the direction gives the sign. */
export const DIRECTIONS = ['in', 'out'] as const;
export type Direction = (typeof DIRECTIONS)[number];

export const FREQUENCIES = ['once', 'weekly', 'monthly', 'yearly'] as const;
export type Frequency = (typeof FREQUENCIES)[number];

/** What happens to a payment date that falls on a Saturday or Sunday. */
export const WEEKEND_RULES = ['none', 'previous', 'next'] as const;
export type WeekendRule = (typeof WEEKEND_RULES)[number];

/**
 * Where a record came from. Imports remember the source's own reference so the same thing is not imported twice. 'suite':
 * an actual payment that another Business Suite app told of.
 */
export const SOURCES = ['manual', 'csv', 'expense-calculator', 'quotation-calculator', 'suite', 'sample'] as const;
export type Source = (typeof SOURCES)[number];

export const GRANULARITIES = ['month', 'week'] as const;
export type Granularity = (typeof GRANULARITIES)[number];

/** The id of the base plan, the scenario that cannot be deleted and has no adjustments. */
export const BASE_SCENARIO_ID = 'base';

export interface RecordMeta {
  id: string;
  /** 1 when created, increased by one with every change. */
  version: number;
  createdAt: string;
  updatedAt: string;
}

export interface Recurrence {
  frequency: Frequency;
  /** Every n weeks, months or years (1 = every one). Ignored for one-off payments. */
  interval: number;
  /** The last possible scheduled date (inclusive), or '' for no end date. */
  until: string;
  /** The number of payments, or 0 for no limit. */
  count: number;
  weekend: WeekendRule;
}

/** An expected income or payment: once, or repeating from its first date. */
export interface PlannedItem extends RecordMeta {
  name: string;
  direction: Direction;
  amount: number;
  /** The first (or only) scheduled date. */
  date: string;
  recurrence: Recurrence;
  categoryId: string | null;
  /** null: part of every scenario. Otherwise the item exists only in that scenario. */
  scenarioId: string | null;
  notes: string;
  source: Source;
  /** The source's own reference, for example a quotation number; '' when there is none. */
  sourceRef: string;
}

/** A payment that was recorded in another Business Suite app: its id there, the record it was for (an invoice) and its day. */
export interface PaymentRef {
  app: string;
  id: string;
  source: string;
  date: string;
}

/** A payment that has actually happened, for comparing actuals with the forecast. */
export interface Actual extends RecordMeta {
  date: string;
  name: string;
  direction: Direction;
  amount: number;
  categoryId: string | null;
  notes: string;
  source: Source;
  sourceRef: string;
  /** The payment of another app that this is, also when it was entered by hand or came from a bank statement. One each. */
  payment?: PaymentRef;
}

export interface Category extends RecordMeta {
  name: string;
  direction: Direction;
}

/**
 * A planning scenario: every planned item that belongs to all scenarios, minus the excluded ones, plus the scenario's
 * own items, with the scenario's changes applied to each payment.
 */
export interface Scenario extends RecordMeta {
  name: string;
  description: string;
  /** Index into the chart colours (0–7), kept when other scenarios are added or deleted. */
  color: number;
  /** Change of every income amount, in basis points (−10000 = −100 %). */
  incomeChange: number;
  /** Change of every payment amount, in basis points. */
  expenseChange: number;
  /** Income arrives this many days later than planned. */
  incomeDelayDays: number;
  /** Payments are made this many days later than planned. */
  expenseDelayDays: number;
  /** Items shared by all scenarios that this scenario leaves out. */
  excludedItemIds: string[];
}

/**
 * The plan's choices for a record of another Business Suite app whose expected payments the forecast shows
 * (server mode): the app's id and the record (`source` in the app's cashflow endpoint). The payments themselves are
 * not part of the plan: the app's server asks the other apps for them with each person's own access token. The
 * choices are kept per app and record, so they survive every refresh.
 */
export interface SourceLink extends RecordMeta {
  app: string;
  source: string;
  /** Left out of the forecast. */
  excluded: boolean;
  /** The win probability in whole percent (0–100) set for a sent quotation, or null when none is set. */
  probability: number | null;
  /**
   * Counted in full although another record tells that it has taken the place of this one, or of a part of it (an
   * invoice, or a contract made from a quotation). Only there when it is chosen.
   */
  countInFull?: true;
}

export interface Settings {
  version: number;
  updatedAt: string;
  language: Language;
  currency: CurrencyCode;
  companyName: string;
  /** Cash in the bank at the start of the opening date, before that day's payments. May be negative. */
  openingBalance: number;
  openingDate: string;
  /** The forecast covers the month of the opening date and the following months: 1–36 months in all. */
  horizonMonths: number;
  /** A warning is shown when the balance falls below this buffer (0: only when it turns negative). */
  minimumBalance: number;
  /** Actuals are recorded up to and including this date: the forecast uses them up to it. '' to use the plan only. */
  actualsThrough: string;
  activeScenarioId: string;
  granularity: Granularity;
}

/**
 * In server mode the plan is shared, but each person keeps these settings in their own browser: the language, the
 * scenario in use and the periods of the forecast. The other settings are the organisation's.
 */
export const PERSONAL_SETTINGS = ['language', 'activeScenarioId', 'granularity'] as const;
export type PersonalSettings = Pick<Settings, (typeof PERSONAL_SETTINGS)[number]>;
export type SharedSettings = Omit<Settings, (typeof PERSONAL_SETTINGS)[number]>;

export interface AppData {
  settings: Settings;
  categories: Category[];
  scenarios: Scenario[];
  items: PlannedItem[];
  actuals: Actual[];
  /** Choices for the records of other apps (server mode); empty in local mode. */
  links: SourceLink[];
}

/** Limits that keep every sum an exact integer (far below Number.MAX_SAFE_INTEGER) and the browser responsive. */
export const LIMITS = {
  /** 100,000,000.00 in cents. */
  maxAmount: 10_000_000_000,
  /** Opening balance and minimum buffer, ± this many cents. */
  maxBalance: 10_000_000_000,
  name: 120,
  notes: 1000,
  companyName: 120,
  description: 500,
  sourceRef: 120,
  items: 2000,
  actuals: 20_000,
  categories: 100,
  scenarios: 20,
  /** Choices for records of other apps. */
  links: 5000,
  /** Interval of a recurrence: every 1–99 weeks, months or years. */
  interval: 99,
  /** Number of payments of a recurrence. */
  count: 9999,
  /** Scenario changes from −100 % to +100 %. */
  minChange: -10_000,
  maxChange: 10_000,
  maxDelayDays: 365,
  minHorizon: 1,
  maxHorizon: 36,
  /** Dates from 2000 to 2099. */
  minDate: '2000-01-01',
  maxDate: '2099-12-31',
} as const;
