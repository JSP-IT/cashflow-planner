import { createContext, useContext, useMemo } from 'react';
import { localIsoDate } from './domain/dates';
import { formatMoney } from './domain/money';
import { BASE_SCENARIO_ID, type Granularity, type PlannedItem, type Scenario } from './domain/types';
import { buildForecast, type Forecast } from './forecast/forecast';
import { useI18n } from './i18n';
import { useLinkedLines } from './linked';
import { useStoreState } from './storage/context';

/** Today's date; the tests and screenshots set it. */
export const TodayContext = createContext<string>(localIsoDate());

export function useToday(): string {
  return useContext(TodayContext);
}

/** The scenario in use, or the base plan. */
export function useActiveScenario(): Scenario {
  const { data } = useStoreState();
  return data.scenarios.find((s) => s.id === data.settings.activeScenarioId) ?? data.scenarios.find((s) => s.id === BASE_SCENARIO_ID)!;
}

/**
 * The planned payments of the forecast: the plan's own items and, in server mode with other apps configured, the
 * expected payments of the other apps as one-off lines (with the plan's choices applied).
 */
export function usePlanItems(): PlannedItem[] {
  const { data } = useStoreState();
  const { planned } = useLinkedLines();
  return useMemo(() => (planned.length ? [...data.items, ...planned] : data.items), [data.items, planned]);
}

export function useForecast(scenario: Scenario, granularity: Granularity): Forecast {
  const { data } = useStoreState();
  const { settings, actuals, links } = data;
  const items = usePlanItems();
  return useMemo(() => buildForecast({ settings, items, actuals, scenario, links }, granularity), [settings, items, actuals, scenario, links, granularity]);
}

/** Formats cents in the plan's currency and the interface language. */
export function useMoney(): (cents: number, decimals?: boolean) => string {
  const { data } = useStoreState();
  const { language } = useI18n();
  const currency = data.settings.currency;
  return useMemo(() => (cents: number, decimals = true) => formatMoney(cents, currency, language, decimals), [currency, language]);
}
