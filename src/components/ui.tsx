import { useId, type ReactNode } from 'react';
import { CircleAlert, CircleCheck, TriangleAlert } from 'lucide-react';
import { isoWeekday, ymd } from '../domain/dates';
import { formatMoney, formatPercent } from '../domain/money';
import type { Granularity, PlannedItem, Scenario } from '../domain/types';
import type { BalanceStatus, Forecast } from '../forecast/forecast';
import { useActiveScenario } from '../hooks';
import { useI18n, type Translate } from '../i18n';
import { formatDate, monthName, weekdayName } from '../i18n/format';
import { useStore, useStoreState } from '../storage/context';

interface FieldProps {
  label: string;
  error?: string;
  hint?: string;
  children: (props: { id: string; 'aria-invalid'?: boolean; 'aria-describedby'?: string }) => ReactNode;
  className?: string;
}

/** A labelled form field with an optional hint and error, linked to the control for screen readers. */
export function Field({ label, error, hint, children, className }: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint ? hintId : '', error ? errorId : ''].filter(Boolean).join(' ') || undefined;
  return (
    <div className={`field${error ? ' has-error' : ''}${className ? ` ${className}` : ''}`}>
      <label htmlFor={id}>{label}</label>
      {children({ id, 'aria-invalid': error ? true : undefined, 'aria-describedby': describedBy })}
      {hint && (
        <p id={hintId} className="hint">
          {hint}
        </p>
      )}
      {error && (
        <p id={errorId} className="error-text">
          {error}
        </p>
      )}
    </div>
  );
}

export function StatTile({ label, value, hint, status }: { label: string; value: string; hint?: string; status?: BalanceStatus }) {
  const { t } = useI18n();
  return (
    <div className={`stat${status && status !== 'ok' ? ` stat-${status}` : ''}`}>
      <span className="stat-label">{label}</span>
      <span className="stat-value">{value}</span>
      {hint && <span className="stat-hint">{hint}</span>}
      {status && status !== 'ok' && (
        <span className={`badge badge-${status}`}>
          <TriangleAlert size={14} aria-hidden /> {t(`status.${status}`)}
        </span>
      )}
    </div>
  );
}

export function StatusBadge({ status }: { status: BalanceStatus }) {
  const { t } = useI18n();
  if (status === 'ok')
    return (
      <span className="badge badge-ok">
        <CircleCheck size={14} aria-hidden /> {t('status.ok')}
      </span>
    );
  return (
    <span className={`badge badge-${status}`}>
      <TriangleAlert size={14} aria-hidden /> {t(`status.${status}`)}
    </span>
  );
}

/** Chooses the scenario in use; it is remembered with the plan. */
export function ScenarioSelect() {
  const { t } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const active = useActiveScenario();
  const id = useId();
  return (
    <div className="inline-field">
      <label htmlFor={id}>{t('scenario.select')}</label>
      <select id={id} value={active.id} onChange={(e) => store.updateSettings((s) => ({ ...s, activeScenarioId: e.target.value }))}>
        {data.scenarios.map((s) => (
          <option key={s.id} value={s.id}>
            {s.name}
          </option>
        ))}
      </select>
    </div>
  );
}

export function GranularityToggle({ value, onChange }: { value: Granularity; onChange: (g: Granularity) => void }) {
  const { t } = useI18n();
  return (
    <div className="segmented" role="group" aria-label={t('common.granularity')}>
      {(['month', 'week'] as const).map((g) => (
        <button key={g} type="button" aria-pressed={value === g} onClick={() => onChange(g)}>
          {g === 'month' ? t('common.months') : t('common.weeks')}
        </button>
      ))}
    </div>
  );
}

/** The negative or low balance warning of a forecast, or the all-clear. */
export function BalanceWarning({ forecast }: { forecast: Forecast }) {
  const { t, language } = useI18n();
  const { data } = useStoreState();
  const { currency, minimumBalance } = data.settings;
  const money = (v: number) => formatMoney(v, currency, language);
  const lowest = { amount: money(forecast.lowest), lowestDate: formatDate(forecast.lowestDate, language) };
  if (forecast.firstNegative)
    return (
      <div className="alert alert-negative" role="status">
        <CircleAlert size={20} aria-hidden />
        <p>{t('warning.negative', { date: formatDate(forecast.firstNegative, language), ...lowest })}</p>
      </div>
    );
  if (forecast.firstBelowMinimum)
    return (
      <div className="alert alert-low" role="status">
        <TriangleAlert size={20} aria-hidden />
        <p>{t('warning.low', { date: formatDate(forecast.firstBelowMinimum, language), minimum: money(minimumBalance), ...lowest })}</p>
      </div>
    );
  return (
    <div className="alert alert-ok" role="status">
      <CircleCheck size={20} aria-hidden />
      <p>{minimumBalance > 0 ? t('warning.ok', { minimum: money(minimumBalance) }) : t('warning.okZero')}</p>
    </div>
  );
}

export function Disclaimer() {
  const { t } = useI18n();
  return <p className="disclaimer">{t('app.disclaimer')}</p>;
}

/** "Monthly on day 15, until 31.12.2027" and so on. */
export function describeSchedule(item: PlannedItem, t: Translate, language: 'fi' | 'en'): string {
  const r = item.recurrence;
  const { day, month } = ymd(item.date);
  let text: string;
  switch (r.frequency) {
    case 'once':
      return t('schedule.once', { date: formatDate(item.date, language) });
    case 'weekly':
      text = t(r.interval === 1 ? 'schedule.weekly' : 'schedule.weeklyN', { n: r.interval, weekday: weekdayName(isoWeekday(item.date), language) });
      break;
    case 'monthly':
      text = t(r.interval === 1 ? 'schedule.monthly' : 'schedule.monthlyN', { n: r.interval, day });
      break;
    case 'yearly': {
      const date = language === 'fi' ? `${day}.${month}.` : t('schedule.dayMonth', { day, month: monthName(month, language) });
      text = t(r.interval === 1 ? 'schedule.yearly' : 'schedule.yearlyN', { n: r.interval, date });
      break;
    }
  }
  const parts = [text, t('schedule.from', { date: formatDate(item.date, language) })];
  if (r.until) parts.push(t('schedule.until', { date: formatDate(r.until, language) }));
  if (r.count > 0) parts.push(t('schedule.count', { count: r.count }));
  if (r.weekend !== 'none') parts.push(t(`schedule.${r.weekend}`));
  return parts.join(', ');
}

/** The changes a scenario makes to the base plan, as short phrases. */
export function describeChanges(s: Scenario, items: readonly PlannedItem[], t: Translate, language: 'fi' | 'en'): string[] {
  const list: string[] = [];
  if (s.incomeChange) list.push(t('scenarios.incomeChange', { value: formatPercent(s.incomeChange, language, true) }));
  if (s.expenseChange) list.push(t('scenarios.expenseChange', { value: formatPercent(s.expenseChange, language, true) }));
  if (s.incomeDelayDays) list.push(t('scenarios.incomeDelay', { days: s.incomeDelayDays }));
  if (s.expenseDelayDays) list.push(t('scenarios.expenseDelay', { days: s.expenseDelayDays }));
  if (s.excludedItemIds.length) list.push(t('scenarios.excluded', { count: s.excludedItemIds.length }));
  const own = items.filter((i) => i.scenarioId === s.id).length;
  if (own) list.push(t('scenarios.own', { count: own }));
  return list;
}
