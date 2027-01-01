import { useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, Plus, Settings as SettingsIcon, Sparkles } from 'lucide-react';
import { addDays } from '../domain/dates';
import { sampleData } from '../domain/samples';
import { BalanceChart, FlowChart } from '../components/Charts';
import { ItemDialog } from '../components/ItemDialog';
import { FlowName } from '../components/LinkedPayments';
import { ReceivedNotice } from '../components/ReceivedPayments';
import { useToast } from '../components/Toasts';
import { BalanceWarning, Disclaimer, ScenarioSelect, StatTile } from '../components/ui';
import { balanceOn, balanceStatus, flowsBetween } from '../forecast/forecast';
import { useActiveScenario, useForecast, useMoney, usePlanItems, useToday } from '../hooks';
import { useI18n } from '../i18n';
import { formatDate } from '../i18n/format';
import { href } from '../router';
import { useAccess } from '../session';
import { useStore, useStoreState } from '../storage/context';

export function OverviewPage() {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const { canEdit, canAdmin } = useAccess();
  const toast = useToast();
  const today = useToday();
  const scenario = useActiveScenario();
  const forecast = useForecast(scenario, 'month');
  const planItems = usePlanItems();
  const money = useMoney();
  const [adding, setAdding] = useState(false);
  const { settings } = data;

  if (planItems.length === 0 && data.actuals.length === 0) {
    return (
      <div className="page">
        <h1>{settings.companyName || t('overview.title')}</h1>
        <section className="empty-state">
          <h2>{t('overview.emptyTitle')}</h2>
          <p>{t('overview.emptyText')}</p>
          {canEdit && (
            <div className="button-row">
              <a className="button" href={href('settings')}>
                <SettingsIcon size={16} aria-hidden /> {t('overview.setOpening')}
              </a>
              <button type="button" className="button button-primary" onClick={() => setAdding(true)}>
                <Plus size={16} aria-hidden /> {t('overview.addFirst')}
              </button>
              {/* In server mode loading the example replaces the plan for everyone: administrators only. */}
              {canAdmin && (
                <button
                  type="button"
                  className="button"
                  onClick={async () => {
                    try {
                      await store.replaceAll(sampleData(language, today));
                    } catch {
                      return;
                    }
                    toast(t('settings.sampleLoaded'));
                  }}
                >
                  <Sparkles size={16} aria-hidden /> {t('overview.loadSample')}
                </button>
              )}
            </div>
          )}
        </section>
        {adding && <ItemDialog item={null} direction="in" onClose={() => setAdding(false)} />}
        <Disclaimer />
      </div>
    );
  }

  const inRange = today >= forecast.start && today <= forecast.end;
  const todayBalance = balanceOn(forecast, today);
  const upcoming = flowsBetween(forecast, today, addDays(today, 30));
  const minimum = Math.max(0, settings.minimumBalance);

  return (
    <div className="page">
      <div className="page-head">
        <h1>{settings.companyName || t('overview.title')}</h1>
        <div className="toolbar">
          <ScenarioSelect />
        </div>
      </div>
      <BalanceWarning forecast={forecast} />
      <ReceivedNotice />
      <div className="stats">
        <StatTile
          label={t('overview.today')}
          value={inRange ? money(todayBalance) : money(settings.openingBalance)}
          hint={inRange ? t('overview.todayHint', { date: formatDate(today, language) }) : t('overview.beforeStart', { date: formatDate(forecast.start, language) })}
          status={inRange ? balanceStatus(todayBalance, minimum) : undefined}
        />
        <StatTile
          label={t('overview.lowest')}
          value={money(forecast.lowest)}
          hint={t('overview.lowestHint', { date: formatDate(forecast.lowestDate, language) })}
          status={balanceStatus(forecast.lowest, minimum)}
        />
        <StatTile label={t('overview.closing')} value={money(forecast.closing)} hint={t('overview.closingHint', { date: formatDate(forecast.end, language) })} />
        <StatTile label={t('overview.flows')} value={money(forecast.totalIn - forecast.totalOut)} hint={t('overview.flowsHint', { income: money(forecast.totalIn, false), payments: money(forecast.totalOut, false) })} />
      </div>
      {forecast.actualsCutoff && <p className="muted">{t('overview.actualsUsed', { date: formatDate(forecast.actualsCutoff, language) })}</p>}
      <div className="grid-2">
        <section className="card span-2">
          <BalanceChart
            title={t('overview.balanceChart')}
            subtitle={t('overview.balanceChartHint', { from: formatDate(forecast.start, language), to: formatDate(forecast.end, language) })}
            series={[{ id: scenario.id, name: scenario.name, color: 0, opening: forecast.opening, daily: forecast.daily }]}
            periods={forecast.periods}
            granularity="month"
            currency={settings.currency}
            start={forecast.start}
            end={forecast.end}
            minimum={minimum}
            today={today}
            extra={(i) => [
              { name: t('common.incomes'), value: money(forecast.periods[i]!.inflow) },
              { name: t('common.payments'), value: money(forecast.periods[i]!.outflow) },
            ]}
          />
        </section>
        <section className="card">
          <FlowChart title={t('overview.flowChart')} periods={forecast.periods} granularity="month" currency={settings.currency} />
        </section>
        <section className="card">
          <h2>{t('overview.upcoming')}</h2>
          {upcoming.length === 0 ? (
            <p className="muted">{t('overview.upcomingEmpty')}</p>
          ) : (
            <ul className="flow-list">
              {upcoming.slice(0, 12).map((f, i) => (
                <li key={`${f.sourceId}-${f.date}-${i}`}>
                  <span className="flow-date">{formatDate(f.date, language)}</span>
                  <span className="flow-name">
                    {f.direction === 'in' ? <ArrowDownLeft size={16} aria-hidden className="icon-in" /> : <ArrowUpRight size={16} aria-hidden className="icon-out" />}
                    <span className="visually-hidden">{f.direction === 'in' ? t('common.income') : t('common.payment')}: </span>
                    <FlowName sourceId={f.sourceId} name={f.name} />
                  </span>
                  <span className={`flow-amount ${f.amount < 0 ? 'negative' : 'positive'}`}>{money(f.amount)}</span>
                </li>
              ))}
            </ul>
          )}
          <a href={href('plan')}>{t('overview.allPayments')}</a>
        </section>
      </div>
      <Disclaimer />
    </div>
  );
}
