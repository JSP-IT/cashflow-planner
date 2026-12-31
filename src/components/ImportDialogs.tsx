import { useState, type ReactNode } from 'react';
import { formatMoney, formatRate, parseDecimal } from '../domain/money';
import { BASE_SCENARIO_ID, LIMITS, type Actual, type PlannedItem } from '../domain/types';
import {
  CsvFormatError,
  MAX_CSV_BYTES,
  createImportedCategories,
  importActualsCsv,
  importItemsCsv,
  withCategoryIds,
  type ImportResult,
  type RowProblem,
} from '../io/csv';
import { importExpenseCalculatorCsv, type ExpenseImportResult, type ExpenseRow } from '../io/expense-calculator';
import { readText } from '../io/files';
import { QuotationFileError, parseQuotationExport, quotationItems, type Quotation } from '../io/quotation-calculator';
import { useI18n, type Translate } from '../i18n';
import { formatDate } from '../i18n/format';
import { useStore, useStoreState } from '../storage/context';
import { LimitError } from '../storage/store';
import { Modal } from './Modal';
import { useToast } from './Toasts';
import { Field } from './ui';

const MAX_LISTED = 20;

function FileField({
  label,
  accept,
  onText,
  maxBytes,
  onTooLarge,
}: {
  label: string;
  accept: string;
  onText: (text: string, name: string) => void;
  /** A larger file is refused without reading it. */
  maxBytes?: number;
  onTooLarge?: () => void;
}) {
  return (
    <Field label={label}>
      {(p) => (
        <input
          {...p}
          type="file"
          accept={accept}
          data-autofocus
          onChange={async (e) => {
            const file = e.target.files?.[0];
            if (!file) return;
            if (maxBytes !== undefined && file.size > maxBytes) onTooLarge?.();
            else onText(await readText(file), file.name);
          }}
        />
      )}
    </Field>
  );
}

function problemText(p: RowProblem, t: Translate): string {
  return t('csv.problem', { line: p.line, column: p.column, message: t(`csv.code.${p.code}`, { value: p.value }) });
}

function ProblemList({ problems, t }: { problems: RowProblem[]; t: Translate }) {
  if (problems.length === 0) return null;
  const lines = new Set(problems.map((p) => p.line));
  return (
    <div className="import-problems">
      <p>{t('csv.problems', { count: lines.size })}</p>
      <ul>
        {problems.slice(0, MAX_LISTED).map((p, i) => (
          <li key={i}>{problemText(p, t)}</li>
        ))}
      </ul>
      {problems.length > MAX_LISTED && <p>{t('csv.moreProblems', { count: problems.length - MAX_LISTED })}</p>}
    </div>
  );
}

function csvError(e: unknown, t: Translate): string {
  if (e instanceof CsvFormatError) return t(`csv.error.${e.code}`, { column: e.column });
  throw e;
}

function ImportFooter({ onClose, onImport, label, disabled }: { onClose: () => void; onImport: () => void; label: string; disabled: boolean }) {
  const { t } = useI18n();
  return (
    <>
      <button type="button" className="button" onClick={onClose}>
        {t('common.cancel')}
      </button>
      <button type="button" className="button button-primary" onClick={onImport} disabled={disabled}>
        {label}
      </button>
    </>
  );
}

function Preview({ children }: { children: ReactNode }) {
  return (
    <div className="import-preview" aria-live="polite">
      {children}
    </div>
  );
}

/** Planned or actual payments from the application's own CSV, any spreadsheet, or a bank statement. */
export function CsvImportDialog({ kind, onClose }: { kind: 'items' | 'actuals'; onClose: () => void }) {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const toast = useToast();
  const [result, setResult] = useState<ImportResult<PlannedItem> | ImportResult<Actual> | null>(null);
  const [error, setError] = useState('');
  const [replace, setReplace] = useState(false);
  const existing = kind === 'items' ? data.items.length : data.actuals.length;

  const read = (text: string) => {
    setError('');
    setResult(null);
    try {
      setResult(kind === 'items' ? importItemsCsv(text, data, language) : importActualsCsv(text, data, language));
    } catch (e) {
      setError(csvError(e, t));
    }
  };

  const run = () => {
    if (!result || result.rows.length === 0) return;
    try {
      const { categories, ids } = createImportedCategories(result.newCategories);
      store.addCategories(categories);
      if (kind === 'items') store.importItems(withCategoryIds(result.rows as PlannedItem[], ids), replace);
      else store.importActuals(withCategoryIds(result.rows as Actual[], ids), replace);
      toast(t('csv.imported', { count: result.rows.length }));
      onClose();
    } catch (e) {
      if (e instanceof LimitError) toast(t(kind === 'items' ? 'plan.limit' : 'actuals.limit'), 'error');
      else throw e;
    }
  };

  return (
    <Modal
      title={t(kind === 'items' ? 'csv.titleItems' : 'csv.titleActuals')}
      onClose={onClose}
      wide
      footer={<ImportFooter onClose={onClose} onImport={run} label={t('csv.importButton', { count: result?.rows.length ?? 0 })} disabled={!result || result.rows.length === 0} />}
    >
      <p className="muted">{t(kind === 'items' ? 'csv.itemsHelp' : 'csv.actualsHelp')}</p>
      <FileField label={t('csv.chooseFile')} accept=".csv,.txt,text/csv" onText={read} />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <Preview>
          <p>
            <strong>{t('csv.summary', { ok: result.rows.length, total: result.total })}</strong>
          </p>
          {result.newCategories.length > 0 && <p>{t('csv.newCategories', { names: result.newCategories.map((c) => c.name).join(', ') })}</p>}
          <ProblemList problems={result.problems} t={t} />
          {existing > 0 && result.rows.length > 0 && (
            <fieldset className="radio-column">
              <legend>{t('csv.mode', { what: t(kind === 'items' ? 'csv.whatItems' : 'csv.whatActuals', { count: existing }) })}</legend>
              <label className="radio">
                <input type="radio" name="csv-mode" checked={!replace} onChange={() => setReplace(false)} />
                {t('csv.add')}
              </label>
              <label className="radio">
                <input type="radio" name="csv-mode" checked={replace} onChange={() => setReplace(true)} />
                {t('csv.replace')}
              </label>
            </fieldset>
          )}
        </Preview>
      )}
    </Modal>
  );
}

/**
 * Fixed expenses of Expense Calculator's CSV as recurring payments. A file imported again updates the payments that
 * earlier imports created; payments entered by hand are never changed.
 */
export function ExpenseImportDialog({ onClose }: { onClose: () => void }) {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const toast = useToast();
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [day, setDay] = useState('1');
  const [addVat, setAddVat] = useState(true);
  const [remove, setRemove] = useState(false);
  const dayOfMonth = parseDecimal(day, 0);
  const dayError = dayOfMonth === null || dayOfMonth < 1 || dayOfMonth > 31 ? t('error.day') : undefined;

  let result: ExpenseImportResult | null = null;
  let parseError = error;
  if (text !== null && !dayError) {
    try {
      result = importExpenseCalculatorCsv(
        text,
        { openingDate: data.settings.openingDate, dayOfMonth: dayOfMonth!, addVat, categories: data.categories, items: data.items },
        language,
      );
    } catch (e) {
      if (e instanceof CsvFormatError && e.code === 'missingColumn') parseError = t('expense.error.missingColumn', { column: e.column });
      else parseError = csvError(e, t);
    }
  }
  const rows = result?.rows ?? [];
  const created = rows.filter((r) => r.action === 'create');
  const updated = rows.filter((r) => r.action === 'update');
  const unchanged = rows.filter((r) => r.action === 'unchanged');
  const cut = rows.filter((r) => r.notesCut).length;
  const removing = remove && result ? result.stale : [];
  const changes = created.length + updated.length + removing.length;

  const run = () => {
    if (!result || changes === 0) return;
    // Checked before anything is saved, so that no categories are created for payments that cannot be added.
    if (data.items.length - removing.length + created.length > LIMITS.items) {
      toast(t('plan.limit'), 'error');
      return;
    }
    try {
      const { categories, ids } = createImportedCategories(result.newCategories);
      store.addCategories(categories);
      const item = (r: ExpenseRow) => r.item;
      store.mergeItems(withCategoryIds(created.map(item), ids), withCategoryIds(updated.map(item), ids), removing.map((s) => s.item.id));
      toast(t('expense.imported', { created: created.length, updated: updated.length, removed: removing.length }));
      onClose();
    } catch (e) {
      if (e instanceof LimitError) toast(t('plan.limit'), 'error');
      else throw e;
    }
  };

  const money = (v: number) => formatMoney(v, data.settings.currency, language);
  const categoryText = (r: ExpenseRow) => {
    if (r.newCategory) return t('expense.newCategory', { name: r.categoryName });
    return data.categories.find((c) => c.id === r.item.categoryId)?.name ?? t('expense.noCategory');
  };
  const vatText = (r: ExpenseRow) => {
    const rate = formatRate(r.vatRate, language);
    if (r.vat === 'added') return t('expense.vatAdded', { rate, amount: money(r.fileAmount) });
    if (r.vat === 'included') return t('expense.vatIncluded', { rate });
    if (r.vat === 'asWritten') return t('expense.vatAsWritten', { rate });
    return t('expense.vatNone');
  };
  const resultText = (r: ExpenseRow) => {
    if (r.action === 'update') return t('expense.action.update', { changes: r.changes.map((c) => t(`expense.change.${c}`)).join(', ') });
    return t(`expense.action.${r.action}`);
  };
  return (
    <Modal
      title={t('expense.title')}
      onClose={onClose}
      wide
      footer={<ImportFooter onClose={onClose} onImport={run} label={t('expense.importButton', { count: changes })} disabled={changes === 0} />}
    >
      <p className="muted">{t('expense.help', { date: formatDate(data.settings.openingDate, language) })}</p>
      <FileField
        label={t('csv.chooseFile')}
        accept=".csv,.txt,text/csv"
        maxBytes={MAX_CSV_BYTES}
        onTooLarge={() => {
          setText(null);
          setError(t('csv.error.tooLarge'));
        }}
        onText={(value) => {
          setError('');
          setRemove(false);
          setText(value);
        }}
      />
      <div className="form-grid">
        <Field label={t('expense.day')} error={dayError}>
          {(p) => <input {...p} type="text" inputMode="numeric" value={day} onChange={(e) => setDay(e.target.value)} />}
        </Field>
        <fieldset className="radio-column">
          <legend>{t('expense.vat')}</legend>
          <label className="radio">
            <input type="radio" name="expense-vat" checked={addVat} onChange={() => setAddVat(true)} />
            {t('expense.addVat')}
          </label>
          <label className="radio">
            <input type="radio" name="expense-vat" checked={!addVat} onChange={() => setAddVat(false)} />
            {t('expense.keepVat')}
          </label>
        </fieldset>
      </div>
      {parseError && (
        <p className="form-error" role="alert">
          {parseError}
        </p>
      )}
      {result && (
        <div className="import-preview">
          <p role="status">
            <strong>{t('expense.recognised', { format: t(`expense.format.${result.format}`) })}</strong>{' '}
            {t('expense.summary', { total: result.total, create: created.length, update: updated.length, unchanged: unchanged.length, skipped: result.skipped.length })}
          </p>
          {rows.length > 0 && (
            // The table scrolls on its own; the region can be focused to scroll it with the keyboard.
            <div className="table-wrap import-table" role="region" aria-label={t('expense.table')} tabIndex={0}>
              <table className="data-table">
                <caption className="visually-hidden">{t('expense.table')}</caption>
                <thead>
                  <tr>
                    <th scope="col">{t('expense.col.expense')}</th>
                    <th scope="col" className="num">
                      {t('expense.col.amount')}
                    </th>
                    <th scope="col">{t('expense.col.frequency')}</th>
                    <th scope="col">{t('expense.col.first')}</th>
                    <th scope="col">{t('common.category')}</th>
                    <th scope="col">{t('expense.col.vat')}</th>
                    <th scope="col">{t('expense.col.result')}</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.line}>
                      <th scope="row">
                        {r.item.name}
                        <span className="row-note">{t('expense.line', { line: r.line })}</span>
                        {r.notesCut && <span className="row-note">{t('expense.notesCut')}</span>}
                      </th>
                      <td className="num">
                        {money(r.item.amount)}
                        {r.existing && r.changes.includes('amount') && <span className="row-note">{t('expense.was', { value: money(r.existing.amount) })}</span>}
                      </td>
                      <td>{t(`expense.period.${r.period}`)}</td>
                      <td>
                        {formatDate(r.item.date, language)}
                        {r.existing && r.changes.includes('schedule') && <span className="row-note">{t('expense.was', { value: formatDate(r.existing.date, language) })}</span>}
                      </td>
                      <td>{categoryText(r)}</td>
                      <td>{vatText(r)}</td>
                      <td>
                        <span className="badge">{resultText(r)}</span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {cut > 0 && <p>{t('expense.notesCutSummary', { count: cut })}</p>}
          {result.newCategories.length > 0 && <p>{t('csv.newCategories', { names: result.newCategories.map((c) => c.name).join(', ') })}</p>}
          {result.skipped.length > 0 && (
            <>
              <p>{t('expense.skipped', { count: result.skipped.length })}</p>
              <ul>
                {result.skipped.slice(0, MAX_LISTED).map((s) => (
                  <li key={s.line}>{t(`expense.reason.${s.reason}`, { name: s.name, line: s.line })}</li>
                ))}
              </ul>
              {result.skipped.length > MAX_LISTED && <p>{t('csv.moreProblems', { count: result.skipped.length - MAX_LISTED })}</p>}
            </>
          )}
          {result.stale.length > 0 && (
            <div className="import-stale">
              <p>{t('expense.stale', { count: result.stale.length })}</p>
              <ul>
                {result.stale.map((s) => (
                  <li key={s.item.id}>{t(`expense.staleReason.${s.reason}`, { name: s.item.name })}</li>
                ))}
              </ul>
              <label className="checkbox">
                <input type="checkbox" checked={remove} onChange={(e) => setRemove(e.target.checked)} />
                {t('expense.remove', { count: result.stale.length })}
              </label>
            </div>
          )}
          <ProblemList problems={result.problems} t={t} />
        </div>
      )}
    </Modal>
  );
}

/** Accepted (and optionally sent) quotations of Quotation Calculator's export document as expected income. */
export function QuotationImportDialog({ onClose }: { onClose: () => void }) {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const toast = useToast();
  const [quotations, setQuotations] = useState<Quotation[] | null>(null);
  const [error, setError] = useState('');
  const [accepted, setAccepted] = useState(true);
  const [sent, setSent] = useState(false);
  const [term, setTerm] = useState('14');
  const [scenarioId, setScenarioId] = useState('');
  const termDays = parseDecimal(term, 0);
  const termError = termDays === null || termDays > 365 ? t('error.term') : undefined;
  const scenarios = data.scenarios.filter((s) => s.id !== BASE_SCENARIO_ID);

  const read = (text: string) => {
    setError('');
    setQuotations(null);
    try {
      setQuotations(parseQuotationExport(text));
    } catch (e) {
      if (e instanceof QuotationFileError) setError(t(`quotation.error.${e.code}`, { path: e.path }));
      else throw e;
    }
  };

  const statuses = [...(accepted ? (['accepted'] as const) : []), ...(sent ? (['sent'] as const) : [])];
  const result =
    quotations && !termError
      ? quotationItems(quotations, {
          statuses,
          paymentTermDays: termDays!,
          currency: data.settings.currency,
          openingDate: data.settings.openingDate,
          scenarioId: scenarios.some((s) => s.id === scenarioId) ? scenarioId : null,
          categoryId: data.categories.find((c) => c.id === 'sales' && c.direction === 'in')?.id ?? null,
          imported: new Set(data.items.filter((i) => i.source === 'quotation-calculator').map((i) => i.sourceRef)),
          language,
        })
      : null;

  const run = () => {
    if (!result || result.rows.length === 0) return;
    try {
      store.importItems(result.rows);
      toast(t('quotation.imported', { count: result.rows.length }));
      onClose();
    } catch (e) {
      if (e instanceof LimitError) toast(t('plan.limit'), 'error');
      else throw e;
    }
  };

  const money = (v: number) => formatMoney(v, data.settings.currency, language);
  const statusOf = (number: string) => quotations?.find((q) => q.number === number)?.status ?? 'draft';
  return (
    <Modal
      title={t('quotation.title')}
      onClose={onClose}
      wide
      footer={<ImportFooter onClose={onClose} onImport={run} label={t('quotation.importButton', { count: result?.rows.length ?? 0 })} disabled={!result || result.rows.length === 0} />}
    >
      <p className="muted">{t('quotation.help')}</p>
      <FileField label={t('quotation.file')} accept=".json,application/json" onText={read} />
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <div className="form-grid">
        <fieldset className="radio-column span-2">
          <legend>{t('quotation.include')}</legend>
          <label className="checkbox">
            <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
            {t('quotation.accepted')}
          </label>
          <label className="checkbox">
            <input type="checkbox" checked={sent} onChange={(e) => setSent(e.target.checked)} />
            {t('quotation.sent')}
          </label>
        </fieldset>
        <Field label={t('quotation.term')} error={termError}>
          {(p) => <input {...p} type="text" inputMode="numeric" value={term} onChange={(e) => setTerm(e.target.value)} />}
        </Field>
        <Field label={t('quotation.scenario')}>
          {(p) => (
            <select {...p} value={scenarioId} onChange={(e) => setScenarioId(e.target.value)}>
              <option value="">{t('scenario.all')}</option>
              {scenarios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      {quotations && result && (
        <Preview>
          <p>{t('quotation.found', { count: quotations.length })}</p>
          {result.rows.length > 0 && (
            <>
              <p>
                <strong>{t('quotation.preview')}</strong>
              </p>
              <ul className="import-list">
                {result.rows.map((r) => (
                  <li key={r.id}>
                    {r.name}: {money(r.amount)}, {formatDate(r.date, language)}
                  </li>
                ))}
              </ul>
            </>
          )}
          {result.skipped.length > 0 && (
            <>
              <p>{t('quotation.skipped')}</p>
              <ul>
                {result.skipped.slice(0, MAX_LISTED).map((s) => (
                  <li key={s.number}>
                    {t(`quotation.reason.${s.reason}`, { number: s.number, title: s.title, status: t(`quotation.status.${statusOf(s.number)}`) })}
                  </li>
                ))}
              </ul>
            </>
          )}
        </Preview>
      )}
    </Modal>
  );
}
