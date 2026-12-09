import { useMemo, useState, type FormEvent } from 'react';
import { isPlanDate, ymd } from '../domain/dates';
import { newPlannedItem } from '../domain/defaults';
import { formatMoney, formatMoneyInput, parseDecimal, parseMoney } from '../domain/money';
import { BASE_SCENARIO_ID, FREQUENCIES, LIMITS, WEEKEND_RULES, type Direction, type Frequency, type PlannedItem, type WeekendRule } from '../domain/types';
import { horizonOf } from '../forecast/forecast';
import { occurrences } from '../forecast/recurrence';
import { useToday } from '../hooks';
import { useI18n } from '../i18n';
import { formatDate } from '../i18n/format';
import { useStore, useStoreState } from '../storage/context';
import { LimitError } from '../storage/store';
import { Field } from './ui';
import { Modal } from './Modal';
import { useToast } from './Toasts';

type Ends = 'never' | 'until' | 'count';

interface Props {
  /** The item to edit, or a new item's direction. */
  item: PlannedItem | null;
  direction?: Direction;
  /** A new item copies these fields (duplicate). */
  template?: PlannedItem;
  onClose: () => void;
}

export function ItemDialog({ item, direction = 'out', template, onClose }: Props) {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const toast = useToast();
  const source = item ?? template;
  const settings = data.settings;
  const [name, setName] = useState(template ? t('common.copyOf', { name: template.name }).slice(0, LIMITS.name) : (source?.name ?? ''));
  const [dir, setDir] = useState<Direction>(source?.direction ?? direction);
  const [amount, setAmount] = useState(source ? formatMoneyInput(source.amount, language) : '');
  const today = useToday();
  // A new payment starts today, or on the opening date when the plan starts later.
  const [date, setDate] = useState(source?.date ?? (today > settings.openingDate && today <= horizonOf(settings).end ? today : settings.openingDate));
  const [frequency, setFrequency] = useState<Frequency>(source?.recurrence.frequency ?? 'once');
  const [interval, setInterval] = useState(String(source?.recurrence.interval ?? 1));
  const [ends, setEnds] = useState<Ends>(source?.recurrence.until ? 'until' : source?.recurrence.count ? 'count' : 'never');
  const [until, setUntil] = useState(source?.recurrence.until ?? '');
  const [count, setCount] = useState(source?.recurrence.count ? String(source.recurrence.count) : '12');
  const [weekend, setWeekend] = useState<WeekendRule>(source?.recurrence.weekend ?? 'none');
  const [categoryId, setCategoryId] = useState(source?.categoryId ?? '');
  const [scenarioId, setScenarioId] = useState(source?.scenarioId ?? '');
  const [notes, setNotes] = useState(source?.notes ?? '');
  const [submitted, setSubmitted] = useState(false);

  const cents = parseMoney(amount);
  const every = parseDecimal(interval, 0);
  const times = parseDecimal(count, 0);
  const errors = {
    name: name.trim() === '' ? t('error.required') : name.length > LIMITS.name ? t('error.tooLong', { max: LIMITS.name }) : undefined,
    amount: amount.trim() === '' ? t('error.required') : cents === null ? t('error.amount') : undefined,
    date: isPlanDate(date) ? undefined : t('error.date'),
    interval: frequency !== 'once' && (every === null || every < 1 || every > LIMITS.interval) ? t('error.interval') : undefined,
    until:
      frequency !== 'once' && ends === 'until'
        ? !isPlanDate(until)
          ? t('error.date')
          : isPlanDate(date) && until < date
            ? t('error.untilBeforeDate')
            : undefined
        : undefined,
    count: frequency !== 'once' && ends === 'count' && (times === null || times < 1 || times > LIMITS.count) ? t('error.count') : undefined,
    notes: notes.length > LIMITS.notes ? t('error.tooLong', { max: LIMITS.notes }) : undefined,
  };
  const valid = Object.values(errors).every((e) => e === undefined);
  const show = (e: string | undefined) => (submitted ? e : undefined);

  const recurrence = useMemo(
    () => ({
      frequency,
      interval: frequency === 'once' ? 1 : (every ?? 1),
      until: frequency !== 'once' && ends === 'until' ? until : '',
      count: frequency !== 'once' && ends === 'count' ? (times ?? 0) : 0,
      weekend,
    }),
    [frequency, every, ends, until, times, weekend],
  );

  const horizon = horizonOf(settings);
  const preview = useMemo(
    () => (isPlanDate(date) && (frequency === 'once' || (every !== null && every >= 1 && every <= LIMITS.interval)) ? occurrences(date, recurrence, horizon.start, horizon.end) : []),
    [date, recurrence, horizon.start, horizon.end, frequency, every],
  );

  const categories = data.categories.filter((c) => c.direction === dir).sort((a, b) => a.name.localeCompare(b.name, language));
  const scenarios = data.scenarios.filter((s) => s.id !== BASE_SCENARIO_ID);

  const save = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (!valid || cents === null) return;
    const fields = {
      name: name.trim(),
      direction: dir,
      amount: cents,
      date,
      recurrence,
      categoryId: categories.some((c) => c.id === categoryId) ? categoryId : null,
      scenarioId: scenarios.some((s) => s.id === scenarioId) ? scenarioId : null,
      notes,
    };
    try {
      store.saveItem(item ? { ...item, ...fields } : newPlannedItem({ ...fields, source: 'manual' }));
      toast(t('plan.saved'));
      onClose();
    } catch (error) {
      if (error instanceof LimitError) toast(t('plan.limit'), 'error');
      else throw error;
    }
  };

  const title = item ? t('item.edit') : dir === 'in' ? t('item.newIncome') : t('item.newPayment');
  const day = isPlanDate(date) ? ymd(date).day : 1;

  return (
    <Modal
      title={title}
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="button" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" form="item-form" className="button button-primary">
            {t('common.save')}
          </button>
        </>
      }
    >
      <form id="item-form" className="form-grid" onSubmit={save} noValidate>
        {submitted && !valid && (
          <p className="form-error span-2" role="alert">
            {t('common.fixErrors')}
          </p>
        )}
        <fieldset className="span-2 radio-row">
          <legend>{t('item.direction')}</legend>
          {(['in', 'out'] as const).map((d) => (
            <label key={d} className="radio">
              <input type="radio" name="direction" value={d} checked={dir === d} onChange={() => setDir(d)} />
              {d === 'in' ? t('common.income') : t('common.payment')}
            </label>
          ))}
        </fieldset>
        <Field label={t('item.name')} error={show(errors.name)} className="span-2">
          {(p) => <input {...p} type="text" value={name} maxLength={LIMITS.name + 10} onChange={(e) => setName(e.target.value)} data-autofocus autoComplete="off" />}
        </Field>
        <Field label={t('item.amount', { currency: settings.currency })} error={show(errors.amount)} hint={t('item.amountHint')}>
          {(p) => <input {...p} type="text" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoComplete="off" />}
        </Field>
        <Field label={frequency === 'once' ? t('item.date') : t('item.firstDate')} error={show(errors.date)}>
          {(p) => <input {...p} type="date" value={date} min={LIMITS.minDate} max={LIMITS.maxDate} onChange={(e) => setDate(e.target.value)} />}
        </Field>
        <Field label={t('item.repeat')}>
          {(p) => (
            <select {...p} value={frequency} onChange={(e) => setFrequency(e.target.value as Frequency)}>
              {FREQUENCIES.map((f) => (
                <option key={f} value={f}>
                  {t(`item.repeat.${f}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
        {frequency !== 'once' && (
          <Field label={`${t('item.every')} (${t(`item.unit.${frequency}`)})`} error={show(errors.interval)}>
            {(p) => <input {...p} type="text" inputMode="numeric" value={interval} onChange={(e) => setInterval(e.target.value)} />}
          </Field>
        )}
        {frequency !== 'once' && (
          <fieldset className="span-2 radio-row">
            <legend>{t('item.ends')}</legend>
            {(['never', 'until', 'count'] as const).map((v) => (
              <label key={v} className="radio">
                <input type="radio" name="ends" value={v} checked={ends === v} onChange={() => setEnds(v)} />
                {t(`item.ends.${v}`)}
              </label>
            ))}
          </fieldset>
        )}
        {frequency !== 'once' && ends === 'until' && (
          <Field label={t('item.until')} error={show(errors.until)}>
            {(p) => <input {...p} type="date" value={until} min={LIMITS.minDate} max={LIMITS.maxDate} onChange={(e) => setUntil(e.target.value)} />}
          </Field>
        )}
        {frequency !== 'once' && ends === 'count' && (
          <Field label={t('item.count')} error={show(errors.count)}>
            {(p) => <input {...p} type="text" inputMode="numeric" value={count} onChange={(e) => setCount(e.target.value)} />}
          </Field>
        )}
        <Field label={t('item.weekend')}>
          {(p) => (
            <select {...p} value={weekend} onChange={(e) => setWeekend(e.target.value as WeekendRule)}>
              {WEEKEND_RULES.map((w) => (
                <option key={w} value={w}>
                  {t(`item.weekend.${w}`)}
                </option>
              ))}
            </select>
          )}
        </Field>
        <Field label={t('common.category')}>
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
        <Field label={t('item.scenario')} hint={scenarios.length > 0 ? t('item.scenarioHint') : undefined}>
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
        <Field label={t('common.notes')} error={show(errors.notes)} className="span-2">
          {(p) => <textarea {...p} rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />}
        </Field>
        <div className="span-2 preview-box" aria-live="polite">
          <h3>{t('item.preview')}</h3>
          {preview.length === 0 ? (
            <p className="muted">{t('item.previewNone', { from: formatDate(horizon.start, language), to: formatDate(horizon.end, language) })}</p>
          ) : (
            <p>
              {preview
                .slice(0, 6)
                .map((d) => formatDate(d, language))
                .join(', ')}
              {preview.length > 6 && ` ${t('item.previewMore', { count: preview.length - 6 })}`}
              {cents !== null && ` · ${formatMoney(cents, settings.currency, language)}`}
            </p>
          )}
          {frequency === 'monthly' && day > 28 && <p className="hint">{t('item.monthEnd', { day })}</p>}
          {item && item.source !== 'manual' && <p className="hint">{t(`item.source.${item.source}`, { ref: item.sourceRef })}</p>}
        </div>
      </form>
    </Modal>
  );
}
