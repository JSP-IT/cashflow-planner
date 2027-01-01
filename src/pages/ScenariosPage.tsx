import { useMemo, useState } from 'react';
import { CircleCheck, Pencil, Plus, Trash2 } from 'lucide-react';
import { newScenario } from '../domain/defaults';
import { BASE_SCENARIO_ID, LIMITS, type Scenario } from '../domain/types';
import { BalanceChart } from '../components/Charts';
import { Confirm } from '../components/Modal';
import { ScenarioDialog } from '../components/ScenarioDialog';
import { useToast } from '../components/Toasts';
import { describeChanges, Disclaimer, StatusBadge } from '../components/ui';
import { balanceStatus, buildForecast } from '../forecast/forecast';
import { useMoney, usePlanItems, useToday } from '../hooks';
import { useI18n } from '../i18n';
import { formatDate } from '../i18n/format';
import { useAccess } from '../session';
import { useStore, useStoreState } from '../storage/context';

export function ScenariosPage() {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const { canEdit } = useAccess();
  const toast = useToast();
  const money = useMoney();
  const today = useToday();
  const [editing, setEditing] = useState<{ scenario: Scenario; isNew: boolean } | null>(null);
  const [deleting, setDeleting] = useState<Scenario | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const { settings, items, actuals, links, scenarios } = data;
  const planItems = usePlanItems();
  const minimum = Math.max(0, settings.minimumBalance);

  const forecasts = useMemo(
    () => scenarios.map((scenario) => ({ scenario, forecast: buildForecast({ settings, items: planItems, actuals, links, scenario }, 'month') })),
    [settings, planItems, actuals, links, scenarios],
  );
  const shown = forecasts.filter((f) => !hidden.has(f.scenario.id)).slice(0, 8);
  const periods = forecasts[0]!.forecast.periods;

  const changes = (s: Scenario): string[] => describeChanges(s, items, t, language);

  const create = () => {
    if (scenarios.length >= LIMITS.scenarios) {
      toast(t('scenarios.limit'), 'error');
      return;
    }
    setEditing({ scenario: newScenario(t('scenarios.newName', { n: scenarios.length }), scenarios.map((s) => s.color)), isNew: true });
  };

  return (
    <div className="page">
      <div className="page-head">
        <h1>{t('scenarios.title')}</h1>
        {canEdit && (
          <div className="toolbar">
            <button type="button" className="button button-primary" onClick={create}>
              <Plus size={16} aria-hidden /> {t('scenarios.new')}
            </button>
          </div>
        )}
      </div>
      <p className="muted intro">{t('scenarios.intro')}</p>

      <section className="card">
        <BalanceChart
          title={t('scenarios.compare')}
          subtitle={t('scenarios.compareHint')}
          series={shown.map(({ scenario, forecast }) => ({ id: scenario.id, name: scenario.name, color: scenario.color, opening: forecast.opening, daily: forecast.daily }))}
          periods={periods}
          granularity="month"
          currency={settings.currency}
          start={forecasts[0]!.forecast.start}
          end={forecasts[0]!.forecast.end}
          minimum={minimum}
          today={today}
        />
        {scenarios.length > 1 && (
          <fieldset className="checkbox-row">
            <legend>{t('scenarios.show')}</legend>
            {scenarios.map((s) => (
              <label key={s.id} className="checkbox">
                <input
                  type="checkbox"
                  checked={!hidden.has(s.id)}
                  onChange={(e) => {
                    const next = new Set(hidden);
                    if (e.target.checked) next.delete(s.id);
                    else next.add(s.id);
                    setHidden(next);
                  }}
                />
                <span className={`legend-key legend-line series-${s.color}`} aria-hidden />
                {s.name}
              </label>
            ))}
          </fieldset>
        )}
        {scenarios.length - hidden.size > 8 && <p className="hint">{t('scenarios.colorsNote')}</p>}
      </section>

      <section>
        <h2>{t('scenarios.table')}</h2>
        <div className="table-wrap">
          <table className="data-table">
            <caption className="visually-hidden">{t('scenarios.table')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('common.scenario')}</th>
                <th scope="col" className="num">
                  {t('scenarios.lowest')}
                </th>
                <th scope="col">{t('scenarios.firstNegative')}</th>
                <th scope="col" className="num">
                  {t('scenarios.closing')}
                </th>
                <th scope="col" className="num">
                  {t('scenarios.income')}
                </th>
                <th scope="col" className="num">
                  {t('scenarios.payments')}
                </th>
              </tr>
            </thead>
            <tbody>
              {forecasts.map(({ scenario, forecast }) => (
                <tr key={scenario.id}>
                  <th scope="row">
                    <span className={`legend-key legend-line series-${scenario.color}`} aria-hidden /> {scenario.name}
                  </th>
                  <td className={`num ${forecast.lowest < 0 ? 'negative' : ''}`}>
                    {money(forecast.lowest)}
                    <span className="cell-note">{formatDate(forecast.lowestDate, language)}</span>
                    <StatusBadge status={balanceStatus(forecast.lowest, minimum)} />
                  </td>
                  <td>{forecast.firstNegative ? formatDate(forecast.firstNegative, language) : t('scenarios.never')}</td>
                  <td className={`num ${forecast.closing < 0 ? 'negative' : ''}`}>{money(forecast.closing)}</td>
                  <td className="num">{money(forecast.totalIn)}</td>
                  <td className="num">{money(forecast.totalOut)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <ul className="scenario-cards">
        {scenarios.map((s) => {
          const list = changes(s);
          const active = settings.activeScenarioId === s.id;
          return (
            <li key={s.id} className={`card scenario-card${active ? ' active' : ''}`}>
              <div className="scenario-card-head">
                <h3>
                  <span className={`legend-key legend-line series-${s.color}`} aria-hidden /> {s.name}
                </h3>
                {active && (
                  <span className="badge badge-ok">
                    <CircleCheck size={14} aria-hidden /> {t('scenarios.active')}
                  </span>
                )}
              </div>
              {s.description && <p>{s.description}</p>}
              <p className="muted">{list.length ? list.join(' · ') : t('scenarios.noChanges')}</p>
              <div className="button-row">
                {!active && (
                  <button type="button" className="button" onClick={() => store.updateSettings((x) => ({ ...x, activeScenarioId: s.id }))}>
                    {t('scenarios.use')}
                  </button>
                )}
                {canEdit && (
                  <button type="button" className="button" aria-label={`${t('common.edit')}: ${s.name}`} onClick={() => setEditing({ scenario: s, isNew: false })}>
                    <Pencil size={16} aria-hidden /> {t('common.edit')}
                  </button>
                )}
                {canEdit && s.id !== BASE_SCENARIO_ID && (
                  <button type="button" className="button button-danger-outline" aria-label={`${t('common.delete')}: ${s.name}`} onClick={() => setDeleting(s)}>
                    <Trash2 size={16} aria-hidden /> {t('common.delete')}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      {editing && <ScenarioDialog scenario={editing.scenario} isNew={editing.isNew} onClose={() => setEditing(null)} />}
      {deleting && (
        <Confirm
          title={t('scenarios.deleteTitle')}
          message={t('scenarios.deleteText', { name: deleting.name, count: items.filter((i) => i.scenarioId === deleting.id).length })}
          confirmLabel={t('common.delete')}
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            store.deleteScenario(deleting.id);
            toast(t('scenarios.deleted'));
            setDeleting(null);
          }}
        />
      )}
      <Disclaimer />
    </div>
  );
}
