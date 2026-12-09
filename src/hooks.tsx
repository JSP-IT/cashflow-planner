import { createContext, useContext, useMemo } from 'react';
import { localIsoDate } from './domain/dates';
import { formatMoney } from './domain/money';
import { BASE_SCENARIO_ID, type Granularity, type Scenario } from './domain/types';
import { buildForecast, type Forecast } from './forecast/forecast';
import { useI18n } from './i18n';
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

export function useForecast(scenario: Scenario, granularity: Granularity): Forecast {
  const { data } = useStoreState();
  const { settings, items, actuals } = data;
  return useMemo(() => buildForecast({ settings, items, actuals, scenario }, granularity), [settings, items, actuals, scenario, granularity]);
}

/** Formats cents in the plan's currency and the interface language. */
export function useMoney(): (cents: number, decimals?: boolean) => string {
  const { data } = useStoreState();
  const { language } = useI18n();
  const currency = data.settings.currency;
  return useMemo(() => (cents: number, decimals = true) => formatMoney(cents, currency, language, decimals), [currency, language]);
}
