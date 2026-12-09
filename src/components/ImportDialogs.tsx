import { useState, type ReactNode } from 'react';
import { formatMoney, parseDecimal } from '../domain/money';
import { BASE_SCENARIO_ID, type Actual, type PlannedItem } from '../domain/types';
import {
  CsvFormatError,
  createImportedCategories,
  importActualsCsv,
  importItemsCsv,
  withCategoryIds,
  type ImportResult,
  type RowProblem,
} from '../io/csv';
import { importExpenseCalculatorCsv, type ExpenseImportResult } from '../io/expense-calculator';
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

function FileField({ label, accept, onText }: { label: string; accept: string; onText: (text: string, name: string) => void }) {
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
            if (file) onText(await readText(file), file.name);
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

/** Fixed expenses of Expense Calculator's CSV as recurring payments. */
export function ExpenseImportDialog({ onClose }: { onClose: () => void }) {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const toast = useToast();
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [day, setDay] = useState('1');
  const [addVat, setAddVat] = useState(true);
  const [replace, setReplace] = useState(false);
  const earlier = data.items.filter((i) => i.source === 'expense-calculator');
  const dayOfMonth = parseDecimal(day, 0);
  const dayError = dayOfMonth === null || dayOfMonth < 1 || dayOfMonth > 31 ? t('error.day') : undefined;

  let result: ExpenseImportResult | null = null;
  let parseError = error;
  if (text !== null && !dayError) {
    try {
      result = importExpenseCalculatorCsv(text, { openingDate: data.settings.openingDate, dayOfMonth: dayOfMonth!, addVat, categories: data.categories }, language);
    } catch (e) {
      parseError = csvError(e, t);
    }
  }

  const run = () => {
    if (!result || result.rows.length === 0) return;
    try {
      const { categories, ids } = createImportedCategories(result.newCategories);
      store.addCategories(categories);
      const rows = withCategoryIds(result.rows, ids);
      if (replace) for (const item of earlier) store.deleteItem(item.id);
      store.importItems(rows);
      toast(t('expense.imported', { count: rows.length }));
      onClose();
    } catch (e) {
      if (e instanceof LimitError) toast(t('plan.limit'), 'error');
      else throw e;
    }
  };

  const money = (v: number) => formatMoney(v, data.settings.currency, language);
  return (
    <Modal
      title={t('expense.title')}
      onClose={onClose}
      wide
      footer={<ImportFooter onClose={onClose} onImport={run} label={t('expense.importButton', { count: result?.rows.length ?? 0 })} disabled={!result || result.rows.length === 0} />}
    >
      <p className="muted">{t('expense.help', { date: formatDate(data.settings.openingDate, language) })}</p>
      <FileField
        label={t('csv.chooseFile')}
        accept=".csv,.txt,text/csv"
        onText={(value) => {
          setError('');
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
        {earlier.length > 0 && (
          <label className="checkbox span-2">
            <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
            {t('expense.replace', { count: earlier.length })}
          </label>
        )}
      </div>
      {parseError && (
        <p className="form-error" role="alert">
          {parseError}
        </p>
      )}
      {result && (
        <Preview>
          <p>
            <strong>{t('csv.summary', { ok: result.rows.length, total: result.total })}</strong>
          </p>
          {result.rows.length > 0 && (
            <ul className="import-list">
              {result.rows.slice(0, MAX_LISTED).map((r) => (
                <li key={r.id}>
                  {r.name}: {money(r.amount)}, {formatDate(r.date, language)}
                </li>
              ))}
            </ul>
          )}
          {result.skipped.length > 0 && (
            <>
              <p>{t('expense.skipped', { count: result.skipped.length })}</p>
              <ul>
                {result.skipped.map((s) => (
                  <li key={s.line}>{t(`expense.reason.${s.reason}`, { name: s.name, line: s.line })}</li>
                ))}
              </ul>
            </>
          )}
          <ProblemList problems={result.problems} t={t} />
        </Preview>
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
