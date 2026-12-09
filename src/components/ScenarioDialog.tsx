import { useState, type FormEvent } from 'react';
import { formatPercentInput, parseDecimal, parsePercent } from '../domain/money';
import { BASE_SCENARIO_ID, LIMITS, type Scenario } from '../domain/types';
import { useI18n } from '../i18n';
import { useStore, useStoreState } from '../storage/context';
import { LimitError } from '../storage/store';
import { Modal } from './Modal';
import { useToast } from './Toasts';
import { Field } from './ui';

/** Edits a scenario; `isNew` when it has not been saved yet. */
export function ScenarioDialog({ scenario, isNew, onClose }: { scenario: Scenario; isNew: boolean; onClose: () => void }) {
  const { t, language } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const toast = useToast();
  const base = scenario.id === BASE_SCENARIO_ID;
  const [name, setName] = useState(scenario.name);
  const [description, setDescription] = useState(scenario.description);
  const [incomeChange, setIncomeChange] = useState(formatPercentInput(scenario.incomeChange, language));
  const [expenseChange, setExpenseChange] = useState(formatPercentInput(scenario.expenseChange, language));
  const [incomeDelay, setIncomeDelay] = useState(String(scenario.incomeDelayDays));
  const [expenseDelay, setExpenseDelay] = useState(String(scenario.expenseDelayDays));
  const [excluded, setExcluded] = useState(new Set(scenario.excludedItemIds));
  const [submitted, setSubmitted] = useState(false);

  const inChange = parsePercent(incomeChange);
  const outChange = parsePercent(expenseChange);
  const inDelay = parseDecimal(incomeDelay, 0);
  const outDelay = parseDecimal(expenseDelay, 0);
  const days = (v: number | null) => v === null || v < 0 || v > LIMITS.maxDelayDays;
  const errors = {
    name: name.trim() === '' ? t('error.required') : name.length > LIMITS.name ? t('error.tooLong', { max: LIMITS.name }) : undefined,
    description: description.length > LIMITS.description ? t('error.tooLong', { max: LIMITS.description }) : undefined,
    incomeChange: !base && inChange === null ? t('error.percent') : undefined,
    expenseChange: !base && outChange === null ? t('error.percent') : undefined,
    incomeDelay: !base && days(inDelay) ? t('error.days') : undefined,
    expenseDelay: !base && days(outDelay) ? t('error.days') : undefined,
  };
  const valid = Object.values(errors).every((e) => e === undefined);
  const show = (e: string | undefined) => (submitted ? e : undefined);
  const shared = data.items.filter((i) => i.scenarioId === null).sort((a, b) => a.name.localeCompare(b.name, language));

  const save = (e: FormEvent) => {
    e.preventDefault();
    setSubmitted(true);
    if (!valid) return;
    try {
      store.saveScenario({
        ...scenario,
        name: name.trim(),
        description,
        incomeChange: inChange ?? 0,
        expenseChange: outChange ?? 0,
        incomeDelayDays: inDelay ?? 0,
        expenseDelayDays: outDelay ?? 0,
        excludedItemIds: shared.filter((i) => excluded.has(i.id)).map((i) => i.id),
      });
      toast(t('scenarios.saved'));
      onClose();
    } catch (error) {
      if (error instanceof LimitError) toast(t('scenarios.limit'), 'error');
      else throw error;
    }
  };

  return (
    <Modal
      title={isNew ? t('scenario.create') : t('scenario.edit')}
      onClose={onClose}
      wide
      footer={
        <>
          <button type="button" className="button" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" form="scenario-form" className="button button-primary">
            {t('common.save')}
          </button>
        </>
      }
    >
      <form id="scenario-form" className="form-grid" onSubmit={save} noValidate>
        {submitted && !valid && (
          <p className="form-error span-2" role="alert">
            {t('common.fixErrors')}
          </p>
        )}
        <Field label={t('scenario.name')} error={show(errors.name)} className="span-2">
          {(p) => <input {...p} type="text" value={name} onChange={(e) => setName(e.target.value)} data-autofocus autoComplete="off" />}
        </Field>
        <Field label={t('scenario.description')} error={show(errors.description)} className="span-2">
          {(p) => <textarea {...p} rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />}
        </Field>
        {base ? (
          <p className="span-2 muted">{t('scenario.baseNote')}</p>
        ) : (
          <>
            <Field label={t('scenario.incomeChange')} error={show(errors.incomeChange)} hint={t('scenario.changeHint')}>
              {(p) => <input {...p} type="text" inputMode="decimal" value={incomeChange} onChange={(e) => setIncomeChange(e.target.value)} />}
            </Field>
            <Field label={t('scenario.expenseChange')} error={show(errors.expenseChange)}>
              {(p) => <input {...p} type="text" inputMode="decimal" value={expenseChange} onChange={(e) => setExpenseChange(e.target.value)} />}
            </Field>
            <Field label={t('scenario.incomeDelay')} error={show(errors.incomeDelay)} hint={t('scenario.delayHint')}>
              {(p) => <input {...p} type="text" inputMode="numeric" value={incomeDelay} onChange={(e) => setIncomeDelay(e.target.value)} />}
            </Field>
            <Field label={t('scenario.expenseDelay')} error={show(errors.expenseDelay)}>
              {(p) => <input {...p} type="text" inputMode="numeric" value={expenseDelay} onChange={(e) => setExpenseDelay(e.target.value)} />}
            </Field>
            {shared.length > 0 && (
              <fieldset className="span-2 checklist">
                <legend>{t('scenario.items')}</legend>
                <p className="hint">{t('scenario.itemsHint')}</p>
                <div className="checklist-items">
                  {shared.map((item) => (
                    <label key={item.id} className="checkbox">
                      <input
                        type="checkbox"
                        checked={!excluded.has(item.id)}
                        onChange={(e) => {
                          const next = new Set(excluded);
                          if (e.target.checked) next.delete(item.id);
                          else next.add(item.id);
                          setExcluded(next);
                        }}
                      />
                      {item.name}
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <p className="span-2 hint">{t('scenario.ownItems')}</p>
          </>
        )}
      </form>
    </Modal>
  );
}
