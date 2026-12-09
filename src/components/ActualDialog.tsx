import { useState, type FormEvent } from 'react';
import { isPlanDate } from '../domain/dates';
import { newId, nowIso } from '../domain/ids';
import { formatMoneyInput, parseMoney } from '../domain/money';
import { LIMITS, type Actual, type Direction } from '../domain/types';
import { useToday } from '../hooks';
import { useI18n } from '../i18n';
import { useStore, useStoreState } from '../storage/context';
import { LimitError } from '../storage/store';
import { Modal } from './Modal';
import { useToast } from './Toasts';
import { Field } from './ui';

export function ActualDialog({ actual, onClose }: { actual: Actual | null; onClose: () => void }) {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const toast = useToast();
  const today = useToday();
  const [date, setDate] = useState(actual?.date ?? today);
  const [name, setName] = useState(actual?.name ?? '');
  const [direction, setDirection] = useState<Direction>(actual?.direction ?? 'in');
  const [amount, setAmount] = useState(actual ? formatMoneyInput(actual.amount, language) : '');
  const [categoryId, setCategoryId] = useState(actual?.categoryId ?? '');
  const [notes, setNotes] = useState(actual?.notes ?? '');
  const [submitted, setSubmitted] = useState(false);

  const cents = parseMoney(amount);
  const errors = {
    date: isPlanDate(date) ? undefined : t('error.date'),
    name: name.trim() === '' ? t('error.required') : name.length > LIMITS.name ? t('error.tooLong', { max: LIMITS.name }) : undefined,
    amount: amount.trim() === '' ? t('error.required') : cents === null ? t('error.amount') : undefined,
    notes: notes.length > LIMITS.notes ? t('error.tooLong', { max: LIMITS.notes }) : undefined,
  };
  const valid = Object.values(errors).every((e) => e === undefined);
  const show = (e: string | undefined) => (submitted ? e : undefined);
  const categories = data.categories.filter((c) => c.direction === direction).sort((a, b) => a.name.localeCompare(b.name, language));

  const save = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (!valid || cents === null) return;
    const now = nowIso();
    const fields = { date, name: name.trim(), direction, amount: cents, categoryId: categories.some((c) => c.id === categoryId) ? categoryId : null, notes };
    try {
      store.saveActual(actual ? { ...actual, ...fields } : { id: newId(), version: 1, createdAt: now, updatedAt: now, source: 'manual', sourceRef: '', ...fields });
      toast(t('actuals.saved'));
      onClose();
    } catch (error) {
      if (error instanceof LimitError) toast(t('actuals.limit'), 'error');
      else throw error;
    }
  };

  return (
    <Modal
      title={actual ? t('actuals.editTitle') : t('actuals.new')}
      onClose={onClose}
      footer={
        <>
          <button type="button" className="button" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" form="actual-form" className="button button-primary">
            {t('common.save')}
          </button>
        </>
      }
    >
      <form id="actual-form" className="form-grid" onSubmit={save} noValidate>
        {submitted && !valid && (
          <p className="form-error span-2" role="alert">
            {t('common.fixErrors')}
          </p>
        )}
        <Field label={t('common.name')} error={show(errors.name)} className="span-2">
          {(p) => <input {...p} type="text" value={name} onChange={(e) => setName(e.target.value)} data-autofocus autoComplete="off" />}
        </Field>
        <fieldset className="span-2 radio-row">
          <legend>{t('item.direction')}</legend>
          {(['in', 'out'] as const).map((d) => (
            <label key={d} className="radio">
              <input type="radio" name="actual-direction" value={d} checked={direction === d} onChange={() => setDirection(d)} />
              {d === 'in' ? t('common.income') : t('common.payment')}
            </label>
          ))}
        </fieldset>
        <Field label={t('item.amount', { currency: data.settings.currency })} error={show(errors.amount)}>
          {(p) => <input {...p} type="text" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" />}
        </Field>
        <Field label={t('common.date')} error={show(errors.date)}>
          {(p) => <input {...p} type="date" value={date} min={LIMITS.minDate} max={LIMITS.maxDate} onChange={(e) => setDate(e.target.value)} />}
        </Field>
        <Field label={t('common.category')} className="span-2">
          {(p) => (
            <select {...p} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">{t('common.noCategory')}</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t('common.notes')} error={show(errors.notes)} className="span-2">
          {(p) => <textarea {...p} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />}
        </Field>
      </form>
    </Modal>
  );
}
