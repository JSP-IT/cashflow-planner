import { useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { localIsoDate } from '../domain/dates';
import type { Granularity } from '../domain/types';
import { BalanceChart, FlowChart } from '../components/Charts';
import { FlowName } from '../components/LinkedPayments';
import { ReceivedNotice } from '../components/ReceivedPayments';
import { BalanceWarning, Disclaimer, GranularityToggle, ScenarioSelect, StatusBadge } from '../components/ui';
import { useActiveScenario, useForecast, useMoney, useToday } from '../hooks';
import { useI18n } from '../i18n';
import { formatDate, periodLabel } from '../i18n/format';
import { exportForecastCsv } from '../io/csv';
import { download } from '../io/files';
import { href } from '../router';
import { useStore, useStoreState } from '../storage/context';

export function ForecastPage() {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const today = useToday();
  const scenario = useActiveScenario();
  const granularity = data.settings.granularity;
  const forecast = useForecast(scenario, granularity);
  const money = useMoney();
  const [selected, setSelected] = useState<string | null>(null);
  const setGranularity = (g: Granularity) => {
    setSelected(null);
    store.updateSettings((s) => ({ ...s, granularity: g }));
  };
  const period = forecast.periods.find((p) => p.key === selected) ?? null;
  const flows = period ? forecast.flows.filter((f) => f.date >= period.start && f.date <= period.end) : [];

  return (
    <div className="page">
      <div className="page-head">
        <h1>{t('forecast.title')}</h1>
        <div className="toolbar">
          <ScenarioSelect />
          <GranularityToggle value={granularity} onChange={setGranularity} />
        </div>
      </div>
      <p className="muted intro">{t('forecast.intro', { from: formatDate(forecast.start, language), to: formatDate(forecast.end, language) })}</p>
      <BalanceWarning forecast={forecast} />
      <ReceivedNotice />
      <section className="card">
        <BalanceChart
          title={t('overview.balanceChart')}
          subtitle={scenario.name}
          series={[{ id: scenario.id, name: scenario.name, color: 0, opening: forecast.opening, daily: forecast.daily }]}
          periods={forecast.periods}
          granularity={granularity}
          currency={data.settings.currency}
          start={forecast.start}
          end={forecast.end}
          minimum={Math.max(0, data.settings.minimumBalance)}
          today={today}
          extra={(i) => [
            { name: t('common.incomes'), value: money(forecast.periods[i]!.inflow) },
            { name: t('common.payments'), value: money(forecast.periods[i]!.outflow) },
          ]}
        />
      </section>
      <section className="card">
        <FlowChart title={`${t('common.incomes')} / ${t('common.payments')}`} periods={forecast.periods} granularity={granularity} currency={data.settings.currency} />
      </section>
      <div className="toolbar secondary">
        <button
          type="button"
          className="button"
          onClick={() => download(exportForecastCsv(forecast, language), `cashflow-forecast-${granularity}-${localIsoDate()}.csv`, 'text/csv;charset=utf-8')}
        >
          <Download size={16} aria-hidden /> {t('common.exportCsv')}
        </button>
        <a className="button" href={href('report')}>
          <Printer size={16} aria-hidden /> {t('forecast.print')}
        </a>
      </div>
      <div className="table-wrap">
        <table className="data-table forecast-table">
          <caption className="visually-hidden">{t('forecast.title')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('common.period')}</th>
              <th scope="col" className="num">
                {t('forecast.opening')}
              </th>
              <th scope="col" className="num">
                {t('forecast.inflow')}
              </th>
              <th scope="col" className="num">
                {t('forecast.outflow')}
              </th>
              <th scope="col" className="num">
                {t('forecast.net')}
              </th>
              <th scope="col" className="num">
                {t('forecast.closing')}
              </th>
              <th scope="col" className="num">
                {t('forecast.lowest')}
              </th>
              <th scope="col">{t('forecast.status')}</th>
            </tr>
          </thead>
          <tbody>
            {forecast.periods.map((p) => {
              const label = periodLabel(p, granularity, language);
              return (
                <tr key={p.key} className={p.key === selected ? 'selected' : undefined}>
                  <th scope="row">
                    <button
                      type="button"
                      className="link-button"
                      aria-expanded={p.key === selected}
                      aria-controls="period-details"
                      aria-label={t('forecast.showDetails', { period: label })}
                      onClick={() => setSelected(p.key === selected ? null : p.key)}
                    >
                      {label}
                    </button>
                  </th>
                  <td className="num">{money(p.opening)}</td>
                  <td className="num">{money(p.inflow)}</td>
                  <td className="num">{money(p.outflow)}</td>
                  <td className={`num ${p.net < 0 ? 'negative' : ''}`}>{money(p.net)}</td>
                  <td className={`num ${p.closing < 0 ? 'negative' : ''}`}>{money(p.closing)}</td>
                  <td className={`num ${p.lowest < 0 ? 'negative' : ''}`}>
                    {money(p.lowest)}
                    <span className="cell-note">{formatDate(p.lowestDate, language)}</span>
                  </td>
                  <td>
                    <StatusBadge status={p.status} />
                  </td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row">{t('forecast.total')}</th>
              <td className="num">{money(forecast.opening)}</td>
              <td className="num">{money(forecast.totalIn)}</td>
              <td className="num">{money(forecast.totalOut)}</td>
              <td className="num">{money(forecast.totalIn - forecast.totalOut)}</td>
              <td className="num">{money(forecast.closing)}</td>
              <td className="num">{money(forecast.lowest)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <section id="period-details" className="card" hidden={!period} aria-live="polite">
        {period && (
          <>
            <h2>{t('forecast.details', { period: periodLabel(period, granularity, language) })}</h2>
            {flows.length === 0 ? (
              <p className="muted">{t('forecast.noFlows')}</p>
            ) : (
              <ul className="flow-list">
                {flows.map((f, i) => (
                  <li key={`${f.sourceId}-${f.date}-${i}`}>
                    <span className="flow-date">{formatDate(f.date, language)}</span>
                    <span className="flow-name">
                      <FlowName sourceId={f.sourceId} name={f.name} />
                      {f.kind === 'actual' && <span className="tag">{t('forecast.actual')}</span>}
                      {f.kind === 'planned' && f.plannedDate !== f.date && <span className="tag">{t('forecast.delayed', { date: formatDate(f.plannedDate, language) })}</span>}
                    </span>
                    <span className={`flow-amount ${f.amount < 0 ? 'negative' : 'positive'}`}>{money(f.amount)}</span>
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </section>
      <Disclaimer />
    </div>
  );
}
