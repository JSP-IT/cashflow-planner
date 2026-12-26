import { useRef, useState, type FormEvent } from 'react';
import { Download, Pencil, Plus, Sparkles, Trash2, Upload } from 'lucide-react';
import { initialData } from '../domain/defaults';
import { isPlanDate, localIsoDate } from '../domain/dates';
import { newId, nowIso } from '../domain/ids';
import { formatMoneyInput, parseMoney, parseSignedMoney } from '../domain/money';
import { sampleData } from '../domain/samples';
import { CURRENCIES, LIMITS, type AppData, type Category, type CurrencyCode, type Direction } from '../domain/types';
import { Confirm, Modal } from '../components/Modal';
import { useToast } from '../components/Toasts';
import { Disclaimer, Field } from '../components/ui';
import { useToday } from '../hooks';
import { useI18n } from '../i18n';
import { formatDate } from '../i18n/format';
import { BackupError, backupFileName, createBackup, parseBackup } from '../io/backup';
import { download, readText, stripBom } from '../io/files';
import { useAccess } from '../session';
import { useStore, useStoreState } from '../storage/context';
import { LimitError } from '../storage/store';

function PlanSettings() {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const { canEdit } = useAccess();
  const toast = useToast();
  const s = data.settings;
  const [companyName, setCompanyName] = useState(s.companyName);
  const [currency, setCurrency] = useState<CurrencyCode>(s.currency);
  // The amounts are in the page's language until the person writes something (null: not touched).
  const [openingInput, setOpening] = useState<string | null>(null);
  const opening = openingInput ?? formatMoneyInput(s.openingBalance, language);
  const [openingDate, setOpeningDate] = useState(s.openingDate);
  const [horizon, setHorizon] = useState(String(s.horizonMonths));
  const [minimumInput, setMinimum] = useState<string | null>(null);
  const minimum = minimumInput ?? formatMoneyInput(s.minimumBalance, language);
  const [submitted, setSubmitted] = useState(false);

  const openingCents = parseSignedMoney(opening);
  const minimumCents = minimum.trim() === '' ? 0 : parseMoney(minimum);
  const months = /^\d{1,2}$/.test(horizon.trim()) ? Number(horizon) : NaN;
  const errors = {
    companyName: companyName.length > LIMITS.companyName ? t('error.tooLong', { max: LIMITS.companyName }) : undefined,
    opening: opening.trim() === '' ? t('error.required') : openingCents === null ? t('error.signedAmount') : undefined,
    openingDate: isPlanDate(openingDate) ? undefined : t('error.date'),
    horizon: months >= LIMITS.minHorizon && months <= LIMITS.maxHorizon ? undefined : t('error.horizon'),
    minimum: minimumCents === null ? t('error.minimum') : undefined,
  };
  const valid = Object.values(errors).every((e) => e === undefined);
  const show = (e: string | undefined) => (submitted ? e : undefined);

  const save = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (!valid || openingCents === null || minimumCents === null) return;
    store.updateSettings((x) => ({
      ...x,
      companyName: companyName.trim(),
      currency,
      openingBalance: openingCents,
      openingDate,
      horizonMonths: months,
      minimumBalance: minimumCents,
      // Actuals before the new opening date no longer count; keep the cutoff only while it is inside the plan.
      actualsThrough: x.actualsThrough !== '' && x.actualsThrough < openingDate ? '' : x.actualsThrough,
    }));
    setOpening(null);
    setMinimum(null);
    setSubmitted(false);
    toast(t('settings.saved'));
  };

  return (
    <section className="card">
      <h2>{t('settings.plan')}</h2>
      {/* Viewers of server mode see the shared settings but cannot change them. */}
      <form className="form-grid" onSubmit={save} noValidate>
        <fieldset className="contents" disabled={!canEdit}>
        {submitted && !valid && (
          <p className="form-error span-2" role="alert">
            {t('common.fixErrors')}
          </p>
        )}
        <Field label={t('settings.companyName')} error={show(errors.companyName)}>
          {(p) => <input {...p} type="text" value={companyName} onChange={(e) => setCompanyName(e.target.value)} autoComplete="organization" />}
        </Field>
        <Field label={t('settings.currency')}>
          {(p) => (
            <select {...p} value={currency} onChange={(e) => setCurrency(e.target.value as CurrencyCode)}>
              {CURRENCIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t('settings.openingBalance', { currency })} hint={t('settings.openingBalanceHint')} error={show(errors.opening)}>
          {(p) => <input {...p} type="text" inputMode="decimal" value={opening} onChange={(e) => setOpening(e.target.value)} autoComplete="off" />}
        </Field>
        <Field label={t('settings.openingDate')} error={show(errors.openingDate)}>
          {(p) => <input {...p} type="date" value={openingDate} min="2000-01-01" max="2099-12-31" onChange={(e) => setOpeningDate(e.target.value)} />}
        </Field>
        <Field label={t('settings.horizon')} hint={t('settings.horizonHint')} error={show(errors.horizon)}>
          {(p) => <input {...p} type="number" min={1} max={36} step={1} value={horizon} onChange={(e) => setHorizon(e.target.value)} />}
        </Field>
        <Field label={t('settings.minimum', { currency })} hint={t('settings.minimumHint')} error={show(errors.minimum)}>
          {(p) => <input {...p} type="text" inputMode="decimal" value={minimum} onChange={(e) => setMinimum(e.target.value)} autoComplete="off" />}
        </Field>
        {canEdit && (
          <div className="button-row span-2">
            <button type="submit" className="button button-primary">
              {t('common.save')}
            </button>
          </div>
        )}
        </fieldset>
      </form>
    </section>
  );
}

function CategoryDialog({ category, onClose }: { category: Category | null; onClose: () => void }) {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const toast = useToast();
  const [name, setName] = useState(category?.name ?? '');
  const [direction, setDirection] = useState<Direction>(category?.direction ?? 'out');
  const [submitted, setSubmitted] = useState(false);
  const trimmed = name.trim();
  const duplicate = data.categories.some((c) => c.id !== category?.id && c.direction === direction && c.name.toLocaleLowerCase(language) === trimmed.toLocaleLowerCase(language));
  const error = trimmed === '' ? t('error.required') : trimmed.length > LIMITS.name ? t('error.tooLong', { max: LIMITS.name }) : duplicate ? t('settings.categoryExists') : undefined;

  const save = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (error) return;
    const now = nowIso();
    try {
      store.saveCategory(category ? { ...category, name: trimmed, direction } : { id: newId(), version: 1, createdAt: now, updatedAt: now, name: trimmed, direction });
      toast(t('settings.saved'));
      onClose();
    } catch (err) {
      if (err instanceof LimitError) toast(t('settings.categoryLimit'), 'error');
      else throw err;
    }
  };

  return (
    <Modal
      title={category ? t('common.edit') : t('settings.addCategory')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" form="category-form" className="button button-primary">
            {t('common.save')}
          </button>
        </>
      }
    >
      <form id="category-form" className="form-grid" onSubmit={save} noValidate>
        <Field label={t('settings.categoryName')} error={submitted ? error : undefined} className="span-2">
          {(p) => <input {...p} type="text" value={name} onChange={(e) => setName(e.target.value)} data-autofocus autoComplete="off" />}
        </Field>
        <fieldset className="span-2 radio-row">
          <legend>{t('settings.categoryDirection')}</legend>
          {(['in', 'out'] as const).map((d) => (
            <label key={d}>
              <input type="radio" name="category-direction" value={d} checked={direction === d} onChange={() => setDirection(d)} />
              {d === 'in' ? t('common.incomes') : t('common.payments')}
            </label>
          ))}
        </fieldset>
      </form>
    </Modal>
  );
}

function Categories() {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const { canEdit } = useAccess();
  const toast = useToast();
  const [editing, setEditing] = useState<{ category: Category | null } | null>(null);
  const [deleting, setDeleting] = useState<Category | null>(null);
  const used = (id: string) => data.items.filter((i) => i.categoryId === id).length + data.actuals.filter((a) => a.categoryId === id).length;

  return (
    <section className="card">
      <div className="section-head">
        <h2>{t('settings.categories')}</h2>
        {canEdit && (
          <button type="button" className="button" onClick={() => setEditing({ category: null })}>
            <Plus size={16} aria-hidden /> {t('settings.addCategory')}
          </button>
        )}
      </div>
      <p className="muted">{t('settings.categoriesHint')}</p>
      <div className="grid-2">
        {(['in', 'out'] as const).map((direction) => (
          <div key={direction}>
            <h3>{direction === 'in' ? t('common.incomes') : t('common.payments')}</h3>
            <ul className="category-list">
              {data.categories
                .filter((c) => c.direction === direction)
                .sort((a, b) => a.name.localeCompare(b.name, language))
                .map((c) => (
                  <li key={c.id}>
                    <span>{c.name}</span>
                    {canEdit && (
                      <span className="actions">
                        <button type="button" className="icon-button" aria-label={`${t('common.edit')}: ${c.name}`} onClick={() => setEditing({ category: c })}>
                          <Pencil size={16} aria-hidden />
                        </button>
                        <button type="button" className="icon-button danger" aria-label={`${t('common.delete')}: ${c.name}`} onClick={() => setDeleting(c)}>
                          <Trash2 size={16} aria-hidden />
                        </button>
                      </span>
                    )}
                  </li>
                ))}
            </ul>
          </div>
        ))}
      </div>
      {editing && <CategoryDialog category={editing.category} onClose={() => setEditing(null)} />}
      {deleting && (
        <Confirm
          title={t('settings.deleteCategoryTitle')}
          message={t('settings.deleteCategoryText', { name: deleting.name, count: used(deleting.id) })}
          confirmLabel={t('common.delete')}
          danger
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            store.deleteCategory(deleting.id);
            setDeleting(null);
            toast(t('settings.saved'));
          }}
        />
      )}
    </section>
  );
}

type Pending = { kind: 'restore'; data: AppData; date: string } | { kind: 'sample' } | { kind: 'deleteAll' } | null;

function DataSection() {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const { mode, canAdmin } = useAccess();
  const server = mode === 'server';
  const toast = useToast();
  const today = useToday();
  const file = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Pending>(null);
  const [error, setError] = useState('');

  const choose = async (f: File | undefined) => {
    if (file.current) file.current.value = '';
    if (!f) return;
    setError('');
    try {
      const text = await readText(f);
      const restored = parseBackup(text);
      const raw = JSON.parse(stripBom(text)) as { exportedAt?: unknown };
      const date = typeof raw.exportedAt === 'string' && isPlanDate(raw.exportedAt.slice(0, 10)) ? raw.exportedAt.slice(0, 10) : restored.settings.updatedAt.slice(0, 10);
      setPending({ kind: 'restore', data: restored, date });
    } catch (e) {
      if (e instanceof BackupError) setError(t(`backup.${e.code}`, { path: e.path }));
      else setError(t('backup.notJson'));
    }
  };

  const replace = async (next: AppData, message: string) => {
    setPending(null);
    try {
      await store.replaceAll(next);
    } catch {
      // The store tells why (server mode) or that saving failed.
      return;
    }
    toast(message);
  };

  return (
    <section className="card">
      <h2>{t('settings.data')}</h2>
      <p>{server ? t('settings.dataTextServer') : t('settings.dataText')}</p>
      <p className="muted">{server ? (canAdmin ? t('settings.moveToServer') : t('settings.adminOnly')) : t('settings.offline')}</p>
      <div className="button-row">
        <button
          type="button"
          className="button button-primary"
          onClick={() => {
            download(`${JSON.stringify(createBackup(data), null, 2)}\n`, backupFileName(localIsoDate()), 'application/json');
            toast(t('settings.exported'));
          }}
        >
          <Download size={16} aria-hidden /> {t('settings.export')}
        </button>
        {canAdmin && (
          <>
            <button type="button" className="button" onClick={() => file.current?.click()}>
              <Upload size={16} aria-hidden /> {t('settings.restore')}
            </button>
            <input ref={file} type="file" accept=".json,application/json" className="visually-hidden" tabIndex={-1} aria-hidden onChange={(e) => void choose(e.target.files?.[0])} />
            <button type="button" className="button" onClick={() => setPending({ kind: 'sample' })}>
              <Sparkles size={16} aria-hidden /> {t('settings.loadSample')}
            </button>
            <button type="button" className="button button-danger" onClick={() => setPending({ kind: 'deleteAll' })}>
              <Trash2 size={16} aria-hidden /> {t('settings.deleteAll')}
            </button>
          </>
        )}
      </div>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      {pending?.kind === 'restore' && (
        <Confirm
          title={t('settings.restoreTitle')}
          message={t(server ? 'settings.restoreTextServer' : 'settings.restoreText', {
            date: formatDate(pending.date, language),
            items: pending.data.items.length,
            actuals: pending.data.actuals.length,
            scenarios: pending.data.scenarios.length,
          })}
          confirmLabel={t('settings.restore')}
          danger
          onCancel={() => setPending(null)}
          onConfirm={() => void replace(pending.data, t('settings.restored'))}
        />
      )}
      {pending?.kind === 'sample' && (
        <Confirm
          title={t('settings.loadSampleTitle')}
          message={t(server ? 'settings.loadSampleTextServer' : 'settings.loadSampleText')}
          confirmLabel={t('settings.loadSample')}
          danger
          onCancel={() => setPending(null)}
          onConfirm={() => void replace(sampleData(language, today), t('settings.sampleLoaded'))}
        />
      )}
      {pending?.kind === 'deleteAll' && (
        <Confirm
          title={t('settings.deleteAllTitle')}
          message={t(server ? 'settings.deleteAllTextServer' : 'settings.deleteAllText')}
          confirmLabel={t('settings.deleteAll')}
          danger
          onCancel={() => setPending(null)}
          onConfirm={() => void replace(initialData(language, today), t('settings.deletedAll'))}
        />
      )}
    </section>
  );
}

export function SettingsPage() {
  const { t } = useI18n();
  const { settings: s } = useStoreState().data;
  const planKey = JSON.stringify([s.companyName, s.currency, s.openingBalance, s.openingDate, s.horizonMonths, s.minimumBalance]);
  return (
    <div className="page">
      <div className="page-head">
        <h1>{t('settings.title')}</h1>
      </div>
      {/* The key makes the form start over with the saved values after a restore or a reset, but not when the language
          changes: what the person has typed stays. */}
      <PlanSettings key={planKey} />
      <Categories />
      <DataSection />
      <section className="card">
        <h2>{t('settings.integrations')}</h2>
        <p>{t('settings.integrationsText')}</p>
      </section>
      <Disclaimer />
    </div>
  );
}
