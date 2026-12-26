import { useMemo } from 'react';
import { Printer } from 'lucide-react';
import { BalanceChart } from '../components/Charts';
import { BalanceWarning, describeChanges, describeSchedule, Disclaimer, GranularityToggle, ScenarioSelect, StatusBadge } from '../components/ui';
import { inScenario } from '../forecast/forecast';
import { useActiveScenario, useForecast, useMoney, usePlanItems, useToday } from '../hooks';
import { useI18n } from '../i18n';
import { formatDate, periodLabel } from '../i18n/format';
import { useStore, useStoreState } from '../storage/context';
import type { Granularity } from '../domain/types';

/** A printable summary of the plan; the browser's print dialog saves it as PDF. */
export function ReportPage() {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const today = useToday();
  const scenario = useActiveScenario();
  const granularity = data.settings.granularity;
  const forecast = useForecast(scenario, granularity);
  const money = useMoney();
  const { settings, items, categories } = data;
  const minimum = Math.max(0, settings.minimumBalance);
  const changes = describeChanges(scenario, items, t, language);
  const categoryName = (id: string | null) => (id === null ? '' : (categories.find((c) => c.id === id)?.name ?? ''));

  // The plan's own items and the lines from other apps (server mode).
  const planItems = usePlanItems();
  const planned = useMemo(
    () =>
      planItems
        .filter((i) => inScenario(i, scenario))
        .sort((a, b) => a.direction.localeCompare(b.direction) || b.amount - a.amount || a.name.localeCompare(b.name, language)),
    [planItems, scenario, language],
  );

  return (
    <div className="page report">
      <div className="page-head no-print">
        <h1 className="visually-hidden">{t('nav.report')}</h1>
        <div className="toolbar">
          <ScenarioSelect />
          <GranularityToggle value={granularity} onChange={(g: Granularity) => store.updateSettings((s) => ({ ...s, granularity: g }))} />
          <button type="button" className="button button-primary" onClick={() => window.print()}>
            <Printer size={16} aria-hidden /> {t('report.print')}
          </button>
        </div>
      </div>
      <p className="muted no-print">{t('report.printHint')}</p>

      <article className="report-sheet" aria-labelledby="report-title">
        <header className="report-header">
          <h2 id="report-title">
            {t('report.title')}
            {settings.companyName && <span className="report-company">{settings.companyName}</span>}
          </h2>
          <p>
            {t('report.range', { from: formatDate(forecast.start, language), to: formatDate(forecast.end, language) })}
            {' · '}
            {t('report.scenario', { name: scenario.name })}
            {' · '}
            {t('report.prepared', { date: formatDate(today, language) })}
          </p>
        </header>

        <BalanceWarning forecast={forecast} />

        <section>
          <h3>{t('report.keyFigures')}</h3>
          <dl className="key-figures">
            <div>
              <dt>{t('forecast.opening')}</dt>
              <dd>{money(forecast.opening)}</dd>
            </div>
            <div>
              <dt>{t('forecast.inflow')}</dt>
              <dd>{money(forecast.totalIn)}</dd>
            </div>
            <div>
              <dt>{t('forecast.outflow')}</dt>
              <dd>{money(forecast.totalOut)}</dd>
            </div>
            <div>
              <dt>{t('overview.closing')}</dt>
              <dd>{money(forecast.closing)}</dd>
            </div>
            <div>
              <dt>{t('overview.lowest')}</dt>
              <dd className={forecast.lowest < 0 ? 'negative' : undefined}>
                {money(forecast.lowest)} <span className="cell-note">{formatDate(forecast.lowestDate, language)}</span>
              </dd>
            </div>
          </dl>
        </section>

        <section>
          <h3>{t('report.assumptions')}</h3>
          <ul className="plain-list">
            <li>{t('report.opening', { amount: money(settings.openingBalance), date: formatDate(settings.openingDate, language) })}</li>
            <li>{minimum > 0 ? t('report.minimum', { amount: money(minimum) }) : t('report.noMinimum')}</li>
            <li>{forecast.actualsCutoff ? t('report.actuals', { date: formatDate(forecast.actualsCutoff, language) }) : t('report.noActuals')}</li>
            <li>
              {t('report.scenario', { name: scenario.name })}: {changes.length ? changes.join(', ') : t('scenarios.noChanges')}
            </li>
          </ul>
        </section>

        <section className="report-chart">
          <BalanceChart
            title={t('overview.balanceChart')}
            series={[{ id: scenario.id, name: scenario.name, color: 0, opening: forecast.opening, daily: forecast.daily }]}
            periods={forecast.periods}
            granularity={granularity}
            currency={settings.currency}
            start={forecast.start}
            end={forecast.end}
            minimum={minimum}
          />
        </section>

        <section>
          <h3>{t('report.periods')}</h3>
          {/* On a narrow screen the table scrolls on its own; the region can be focused to scroll it with the keyboard. */}
          <div className="report-table" role="region" aria-label={t('report.periods')} tabIndex={0}>
            <table className="data-table compact">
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
                    {t('forecast.closing')}
                  </th>
                  <th scope="col" className="num">
                    {t('forecast.lowest')}
                  </th>
                  <th scope="col">{t('forecast.status')}</th>
                </tr>
              </thead>
              <tbody>
                {forecast.periods.map((p) => (
                  <tr key={p.key}>
                    <th scope="row">{periodLabel(p, granularity, language)}</th>
                    <td className="num">{money(p.opening)}</td>
                    <td className="num">{money(p.inflow)}</td>
                    <td className="num">{money(p.outflow)}</td>
                    <td className={`num ${p.closing < 0 ? 'negative' : ''}`}>{money(p.closing)}</td>
                    <td className={`num ${p.lowest < 0 ? 'negative' : ''}`}>{money(p.lowest)}</td>
                    <td>
                      <StatusBadge status={p.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="page-break">
          <h3>{t('report.items')}</h3>
          <div className="report-table" role="region" aria-label={t('report.items')} tabIndex={0}>
            <table className="data-table compact">
              <thead>
                <tr>
                  <th scope="col">{t('common.name')}</th>
                  <th scope="col">{t('plan.schedule')}</th>
                  <th scope="col">{t('common.category')}</th>
                  <th scope="col" className="num">
                    {t('common.amount')}
                  </th>
                </tr>
              </thead>
              <tbody>
                {planned.map((i) => (
                  <tr key={i.id}>
                    <th scope="row">{i.name}</th>
                    <td>{describeSchedule(i, t, language)}</td>
                    <td>{categoryName(i.categoryId)}</td>
                    <td className={`num ${i.direction === 'in' ? 'positive' : 'negative'}`}>{money(i.direction === 'in' ? i.amount : -i.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section>
          <h3>{t('report.notes')}</h3>
          <ol className="notes">
            <li>{t('report.note1')}</li>
            <li>{t('report.note2')}</li>
            <li>{t('report.note3')}</li>
            <li>{t('report.note4')}</li>
          </ol>
        </section>
        <Disclaimer />
      </article>
    </div>
  );
}
