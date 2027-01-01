import { useMemo, useState } from 'react';
import { Download, FileInput, Pencil, Plus, Trash2 } from 'lucide-react';
import { appName } from '../domain/app-names';
import { addDays, isPlanDate, localIsoDate } from '../domain/dates';
import type { Actual, Granularity } from '../domain/types';
import { ActualDialog } from '../components/ActualDialog';
import { BalanceChart } from '../components/Charts';
import { CsvImportDialog } from '../components/ImportDialogs';
import { Confirm } from '../components/Modal';
import { ReceivedPaymentsSection } from '../components/ReceivedPayments';
import { useToast } from '../components/Toasts';
import { Disclaimer, Field, GranularityToggle, ScenarioSelect } from '../components/ui';
import { compareActuals } from '../forecast/compare';
import { actualFlows, horizonOf, plannedFlows } from '../forecast/forecast';
import { useActiveScenario, useMoney, useToday } from '../hooks';
import { useI18n } from '../i18n';
import { formatDate, periodLabel } from '../i18n/format';
import { exportActualsCsv } from '../io/csv';
import { download } from '../io/files';
import { useAccess } from '../session';
import { useStore, useStoreState } from '../storage/context';

const LISTED = 100;

/** End-of-day balances of a list of flows. */
function dailyOf(flows: { date: string; amount: number }[], opening: number) {
  const daily: { date: string; balance: number }[] = [];
  let balance = opening;
  for (const f of flows) {
    balance += f.amount;
    if (daily.length && daily[daily.length - 1]!.date === f.date) daily[daily.length - 1]!.balance = balance;
    else daily.push({ date: f.date, balance });
  }
  return daily;
}

export function ActualsPage() {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const { canEdit } = useAccess();
  const toast = useToast();
  const money = useMoney();
  const today = useToday();
  const scenario = useActiveScenario();
  const [granularity, setGranularity] = useState<Granularity>('month');
  const [dialog, setDialog] = useState<{ kind: 'edit'; actual: Actual | null } | { kind: 'delete'; actual: Actual } | { kind: 'csv' } | null>(null);
  const [showAll, setShowAll] = useState(false);
  const { settings, items, actuals, categories } = data;
  const [through, setThrough] = useState(settings.actualsThrough);
  const throughError = through !== '' && !isPlanDate(through) ? t('error.date') : undefined;

  const comparison = useMemo(() => compareActuals({ settings, items, actuals, scenario }, granularity), [settings, items, actuals, scenario, granularity]);
  const chart = useMemo(() => {
    if (!comparison) return null;
    const planned = plannedFlows(items, scenario, comparison);
    const actual = actualFlows(actuals, comparison);
    return { planned: dailyOf(planned, settings.openingBalance), actual: dailyOf(actual, settings.openingBalance) };
  }, [comparison, items, actuals, scenario, settings.openingBalance]);

  const sorted = useMemo(() => [...actuals].sort((a, b) => b.date.localeCompare(a.date) || a.name.localeCompare(b.name, language)), [actuals, language]);
  const listed = showAll ? sorted : sorted.slice(0, LISTED);
  const categoryName = (id: string | null) => (id === null ? t('common.noCategory') : (categories.find((c) => c.id === id)?.name ?? t('common.noCategory')));
  const horizon = horizonOf(settings);

  const saveThrough = (value: string) => {
    store.updateSettings((s) => ({ ...s, actualsThrough: value }));
    toast(t('settings.saved'));
  };

  return (
    <div className="page">
      <div className="page-head">
        <h1>{t('actuals.title')}</h1>
        <div className="toolbar">
          {canEdit && (
            <>
              <button type="button" className="button button-primary" onClick={() => setDialog({ kind: 'edit', actual: null })}>
                <Plus size={16} aria-hidden /> {t('actuals.add')}
              </button>
              <button type="button" className="button" onClick={() => setDialog({ kind: 'csv' })}>
                <FileInput size={16} aria-hidden /> {t('common.importCsv')}
              </button>
            </>
          )}
          <button
            type="button"
            className="button"
            disabled={actuals.length === 0}
            onClick={() => download(exportActualsCsv(actuals, categories, language), `actual-payments-${localIsoDate()}.csv`, 'text/csv;charset=utf-8')}
          >
            <Download size={16} aria-hidden /> {t('common.exportCsv')}
          </button>
        </div>
      </div>
      <p className="muted intro">{t('actuals.intro')}</p>

      <section className="card">
        <form
          className="through-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!throughError && canEdit) saveThrough(through);
          }}
        >
          <Field label={t('actuals.through')} hint={t('actuals.throughHint')} error={throughError}>
            {(p) => <input {...p} type="date" value={through} min={horizon.start} max={horizon.end} onChange={(e) => setThrough(e.target.value)} readOnly={!canEdit} />}
          </Field>
          <div className="button-row" hidden={!canEdit}>
            <button type="submit" className="button button-primary" disabled={through === settings.actualsThrough}>
              {t('common.save')}
            </button>
            {settings.actualsThrough === '' && (
              <button type="button" className="button" onClick={() => (setThrough(addDays(today, -1)), saveThrough(addDays(today, -1)))}>
                {t('actuals.throughSet', { date: formatDate(addDays(today, -1), language) })}
              </button>
            )}
            {settings.actualsThrough !== '' && (
              <button type="button" className="button" onClick={() => (setThrough(''), saveThrough(''))}>
                {t('actuals.throughClear')}
              </button>
            )}
          </div>
        </form>
      </section>

      <ReceivedPaymentsSection />

      <section>
        <div className="section-head">
          <h2>{t('actuals.comparison')}</h2>
          <div className="toolbar">
            <ScenarioSelect />
            <GranularityToggle value={granularity} onChange={setGranularity} />
          </div>
        </div>
        {!comparison || !chart ? (
          <p className="empty-note">{t('actuals.noComparison')}</p>
        ) : (
          <>
            <p className="muted">
              {t('actuals.comparisonHint', { from: formatDate(comparison.start, language), to: formatDate(comparison.end, language), scenario: scenario.name })}
            </p>
            <section className="card">
              <BalanceChart
                title={t('actuals.chart')}
                series={[
                  { id: 'planned', name: t('actuals.planned'), color: 0, opening: settings.openingBalance, daily: chart.planned },
                  { id: 'actual', name: t('actuals.actual'), color: 1, opening: settings.openingBalance, daily: chart.actual },
                ]}
                periods={comparison.periods}
                granularity={granularity}
                currency={settings.currency}
                start={comparison.start}
                end={comparison.end}
              />
            </section>
            <div className="table-wrap" role="group" aria-label={t('actuals.comparison')} tabIndex={0}>
              <table className="data-table">
                <caption className="visually-hidden">{t('actuals.comparison')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('common.period')}</th>
                    <th scope="col" className="num">
                      {t('actuals.plannedIn')}
                    </th>
                    <th scope="col" className="num">
                      {t('actuals.actualIn')}
                    </th>
                    <th scope="col" className="num">
                      {t('actuals.plannedOut')}
                    </th>
                    <th scope="col" className="num">
                      {t('actuals.actualOut')}
                    </th>
                    <th scope="col" className="num">
                      {t('actuals.variance')}
                      <span className="cell-note">{t('actuals.varianceHint')}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.periods.map((p) => (
                    <tr key={p.key}>
                      <th scope="row">
                        {periodLabel(p, granularity, language)}
                        {p.partial && <span className="cell-note">{t('actuals.partial', { date: formatDate(p.end, language) })}</span>}
                      </th>
                      <td className="num">{money(p.plannedIn)}</td>
                      <td className="num">{money(p.actualIn)}</td>
                      <td className="num">{money(p.plannedOut)}</td>
                      <td className="num">{money(p.actualOut)}</td>
                      <td className={`num ${p.variance < 0 ? 'negative' : p.variance > 0 ? 'positive' : ''}`}>{money(p.variance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <h3>{t('actuals.byCategory')}</h3>
            <div className="table-wrap" role="group" aria-label={t('actuals.byCategory')} tabIndex={0}>
              <table className="data-table">
                <thead>
                  <tr>
                    <th scope="col">{t('common.category')}</th>
                    <th scope="col">{t('common.direction')}</th>
                    <th scope="col" className="num">
                      {t('actuals.planned')}
                    </th>
                    <th scope="col" className="num">
                      {t('actuals.actual')}
                    </th>
                    <th scope="col" className="num">
                      {t('actuals.variance')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {comparison.categories.map((c) => (
                    <tr key={`${c.direction}:${c.categoryId}`}>
                      <th scope="row">{categoryName(c.categoryId)}</th>
                      <td>{c.direction === 'in' ? t('common.incomes') : t('common.payments')}</td>
                      <td className="num">{money(c.planned)}</td>
                      <td className="num">{money(c.actual)}</td>
                      <td className={`num ${c.variance < 0 ? 'negative' : c.variance > 0 ? 'positive' : ''}`}>{money(c.variance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>

      <section>
        <h2>{t('actuals.list')}</h2>
        {actuals.length === 0 ? (
          <p className="empty-note">{t('actuals.empty')}</p>
        ) : (
          <div className="table-wrap">
            <table className="data-table responsive">
              <caption className="visually-hidden">{t('actuals.list')}</caption>
              <thead>
                <tr>
                  <th scope="col">{t('common.date')}</th>
                  <th scope="col">{t('common.name')}</th>
                  <th scope="col" className="num">
                    {t('common.amount')}
                  </th>
                  <th scope="col">{t('common.category')}</th>
                  {canEdit && (
                    <th scope="col">
                      <span className="visually-hidden">{t('common.actions')}</span>
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {listed.map((a) => (
                  <tr key={a.id}>
                    <td data-label={t('common.date')}>{formatDate(a.date, language)}</td>
                    <th scope="row" data-label={t('common.name')}>
                      {a.name}
                      {a.payment && <span className="tag">{appName(a.payment.app, language, a.payment.app)}</span>}
                      {a.notes && <span className="row-note">{a.notes}</span>}
                    </th>
                    <td className={`num ${a.direction === 'in' ? 'positive' : 'negative'}`} data-label={t('common.amount')}>
                      {money(a.direction === 'in' ? a.amount : -a.amount)}
                    </td>
                    <td data-label={t('common.category')}>{a.categoryId ? categoryName(a.categoryId) : ''}</td>
                    {canEdit && (
                      <td className="actions">
                        <button type="button" className="icon-button" aria-label={`${t('common.edit')}: ${a.name}`} onClick={() => setDialog({ kind: 'edit', actual: a })}>
                          <Pencil size={16} aria-hidden />
                        </button>
                        <button type="button" className="icon-button danger" aria-label={`${t('common.delete')}: ${a.name}`} onClick={() => setDialog({ kind: 'delete', actual: a })}>
                          <Trash2 size={16} aria-hidden />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {!showAll && sorted.length > LISTED && (
          <button type="button" className="button" onClick={() => setShowAll(true)}>
            {t('actuals.showAll', { count: sorted.length })}
          </button>
        )}
      </section>

      {dialog?.kind === 'edit' && <ActualDialog actual={dialog.actual} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'delete' && (
        <Confirm
          title={t('actuals.deleteTitle')}
          message={t('actuals.deleteText', { name: dialog.actual.name, date: formatDate(dialog.actual.date, language) })}
          confirmLabel={t('common.delete')}
          danger
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            store.deleteActual(dialog.actual.id);
            toast(t('actuals.deleted'));
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === 'csv' && <CsvImportDialog kind="actuals" onClose={() => setDialog(null)} />}
      <Disclaimer />
    </div>
  );
}
