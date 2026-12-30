import { useMemo, useState } from 'react';
import { Copy, Download, FileInput, Pencil, Plus, Trash2 } from 'lucide-react';
import { localIsoDate } from '../domain/dates';
import { BASE_SCENARIO_ID, type Direction, type PlannedItem } from '../domain/types';
import { ItemDialog } from '../components/ItemDialog';
import { CsvImportDialog, ExpenseImportDialog, QuotationImportDialog } from '../components/ImportDialogs';
import { LinkedPaymentsSection } from '../components/LinkedPayments';
import { Confirm } from '../components/Modal';
import { useToast } from '../components/Toasts';
import { describeSchedule } from '../components/ui';
import { horizonOf } from '../forecast/forecast';
import { occurrences } from '../forecast/recurrence';
import { useMoney, useToday } from '../hooks';
import { useI18n } from '../i18n';
import { formatDate } from '../i18n/format';
import { exportItemsCsv } from '../io/csv';
import { exportExpenseCalculatorCsv } from '../io/expense-calculator';
import { download } from '../io/files';
import { useAccess } from '../session';
import { useStore, useStoreState } from '../storage/context';

type Dialog =
  | { kind: 'item'; item: PlannedItem | null; direction?: Direction; template?: PlannedItem }
  | { kind: 'delete'; item: PlannedItem }
  | { kind: 'csv' }
  | { kind: 'expense' }
  | { kind: 'quotation' }
  | null;

export function PlanPage() {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const { canEdit } = useAccess();
  const toast = useToast();
  const money = useMoney();
  const [dialog, setDialog] = useState<Dialog>(null);
  const [query, setQuery] = useState('');
  const [direction, setDirection] = useState<'all' | Direction>('all');
  const [scenarioFilter, setScenarioFilter] = useState('all');
  const horizon = horizonOf(data.settings);
  const today = useToday();
  // The next payment from today on, within the forecast.
  const from = today > horizon.start ? today : horizon.start;

  const rows = useMemo(() => {
    const q = query.trim().toLocaleLowerCase();
    return data.items
      .filter((i) => direction === 'all' || i.direction === direction)
      .filter((i) => scenarioFilter === 'all' || (scenarioFilter === BASE_SCENARIO_ID ? i.scenarioId === null : i.scenarioId === scenarioFilter))
      .filter((i) => q === '' || i.name.toLocaleLowerCase().includes(q) || i.notes.toLocaleLowerCase().includes(q))
      .map((item) => ({ item, next: occurrences(item.date, item.recurrence, from, horizon.end)[0] ?? null }))
      .sort((a, b) => (a.next ?? '9999').localeCompare(b.next ?? '9999') || a.item.name.localeCompare(b.item.name, language));
  }, [data.items, direction, scenarioFilter, query, from, horizon.end, language]);

  const categoryName = (id: string | null) => data.categories.find((c) => c.id === id)?.name ?? '';
  const scenarioName = (id: string | null) => (id === null ? t('scenario.all') : (data.scenarios.find((s) => s.id === id)?.name ?? ''));
  const stamp = localIsoDate();

  return (
    <div className="page">
      <div className="page-head">
        <h1>{t('plan.title')}</h1>
        {canEdit && (
          <div className="toolbar">
            <button type="button" className="button button-primary" onClick={() => setDialog({ kind: 'item', item: null, direction: 'in' })}>
              <Plus size={16} aria-hidden /> {t('plan.addIncome')}
            </button>
            <button type="button" className="button button-primary" onClick={() => setDialog({ kind: 'item', item: null, direction: 'out' })}>
              <Plus size={16} aria-hidden /> {t('plan.addPayment')}
            </button>
          </div>
        )}
      </div>
      <p className="muted intro">{t('plan.intro')}</p>
      <div className="toolbar secondary" role="group" aria-label={t('plan.importMenu')}>
        {canEdit && (
          <button type="button" className="button" onClick={() => setDialog({ kind: 'csv' })}>
            <FileInput size={16} aria-hidden /> {t('common.importCsv')}
          </button>
        )}
        <button
          type="button"
          className="button"
          disabled={data.items.length === 0}
          onClick={() => download(exportItemsCsv(data.items, data.categories, data.scenarios, language), `planned-payments-${stamp}.csv`, 'text/csv;charset=utf-8')}
        >
          <Download size={16} aria-hidden /> {t('common.exportCsv')}
        </button>
        {canEdit && (
          <>
            <button type="button" className="button" onClick={() => setDialog({ kind: 'quotation' })}>
              <FileInput size={16} aria-hidden /> {t('plan.fromQuotation')}
            </button>
            <button type="button" className="button" onClick={() => setDialog({ kind: 'expense' })}>
              <FileInput size={16} aria-hidden /> {t('plan.fromExpense')}
            </button>
          </>
        )}
        <button
          type="button"
          className="button"
          disabled={!data.items.some((i) => i.direction === 'out')}
          onClick={() => {
            const { csv, exported, left } = exportExpenseCalculatorCsv(data.items, data.categories, language, today);
            download(csv, `expense-calculator-${stamp}.csv`, 'text/csv;charset=utf-8');
            toast(t('plan.exported', { exported, left }));
          }}
        >
          <Download size={16} aria-hidden /> {t('plan.toExpense')}
        </button>
      </div>

      <div className="filters">
        <div className="inline-field">
          <label htmlFor="plan-search">{t('common.search')}</label>
          <input id="plan-search" type="search" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div className="inline-field">
          <label htmlFor="plan-direction">{t('plan.filterDirection')}</label>
          <select id="plan-direction" value={direction} onChange={(e) => setDirection(e.target.value as 'all' | Direction)}>
            <option value="all">{t('common.all')}</option>
            <option value="in">{t('common.incomes')}</option>
            <option value="out">{t('common.payments')}</option>
          </select>
        </div>
        {data.scenarios.length > 1 && (
          <div className="inline-field">
            <label htmlFor="plan-scenario">{t('plan.filterScenario')}</label>
            <select id="plan-scenario" value={scenarioFilter} onChange={(e) => setScenarioFilter(e.target.value)}>
              <option value="all">{t('common.all')}</option>
              {data.scenarios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.id === BASE_SCENARIO_ID ? t('scenario.all') : s.name}
                </option>
              ))}
            </select>
          </div>
        )}
        <span className="muted count" aria-live="polite">
          {t('plan.count', { count: rows.length })}
        </span>
      </div>

      {data.items.length === 0 ? (
        <p className="empty-note">{t('plan.empty')}</p>
      ) : rows.length === 0 ? (
        <p className="empty-note">{t('plan.noMatch')}</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table responsive">
            <caption className="visually-hidden">{t('plan.title')}</caption>
            <thead>
              <tr>
                <th scope="col">{t('common.name')}</th>
                <th scope="col" className="num">
                  {t('common.amount')}
                </th>
                <th scope="col">{t('plan.schedule')}</th>
                <th scope="col">{t('plan.next')}</th>
                <th scope="col">{t('common.category')}</th>
                {data.scenarios.length > 1 && <th scope="col">{t('common.scenario')}</th>}
                {canEdit && (
                  <th scope="col">
                    <span className="visually-hidden">{t('common.actions')}</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ item, next }) => (
                <tr key={item.id}>
                  <th scope="row" data-label={t('common.name')}>
                    {item.name}
                    {item.notes && <span className="row-note">{item.notes}</span>}
                  </th>
                  <td className={`num ${item.direction === 'in' ? 'positive' : 'negative'}`} data-label={t('common.amount')}>
                    <span className="visually-hidden">{item.direction === 'in' ? t('common.income') : t('common.payment')}: </span>
                    {money(item.direction === 'in' ? item.amount : -item.amount)}
                  </td>
                  <td data-label={t('plan.schedule')}>{describeSchedule(item, t, language)}</td>
                  <td data-label={t('plan.next')}>{next ? formatDate(next, language) : <span className="muted">{t('plan.noNext')}</span>}</td>
                  <td data-label={t('common.category')}>{categoryName(item.categoryId)}</td>
                  {data.scenarios.length > 1 && <td data-label={t('common.scenario')}>{scenarioName(item.scenarioId)}</td>}
                  {canEdit && (
                    <td className="actions">
                      <button type="button" className="icon-button" aria-label={`${t('common.edit')}: ${item.name}`} onClick={() => setDialog({ kind: 'item', item })}>
                        <Pencil size={16} aria-hidden />
                      </button>
                      <button type="button" className="icon-button" aria-label={`${t('common.duplicate')}: ${item.name}`} onClick={() => setDialog({ kind: 'item', item: null, template: item })}>
                        <Copy size={16} aria-hidden />
                      </button>
                      <button type="button" className="icon-button danger" aria-label={`${t('common.delete')}: ${item.name}`} onClick={() => setDialog({ kind: 'delete', item })}>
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

      <LinkedPaymentsSection />

      {dialog?.kind === 'item' && <ItemDialog item={dialog.item} direction={dialog.direction} template={dialog.template} onClose={() => setDialog(null)} />}
      {dialog?.kind === 'delete' && (
        <Confirm
          title={t('plan.deleteTitle')}
          message={t('plan.deleteText', { name: dialog.item.name })}
          confirmLabel={t('common.delete')}
          danger
          onCancel={() => setDialog(null)}
          onConfirm={() => {
            store.deleteItem(dialog.item.id);
            toast(t('plan.deleted'));
            setDialog(null);
          }}
        />
      )}
      {dialog?.kind === 'csv' && <CsvImportDialog kind="items" onClose={() => setDialog(null)} />}
      {dialog?.kind === 'expense' && <ExpenseImportDialog onClose={() => setDialog(null)} />}
      {dialog?.kind === 'quotation' && <QuotationImportDialog onClose={() => setDialog(null)} />}
    </div>
  );
}
