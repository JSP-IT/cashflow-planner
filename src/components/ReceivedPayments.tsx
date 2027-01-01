// The Actuals page's section of the payments recorded in Invoicing, and the notice about them on the other pages. Each
// payment waits until a person has decided: a new actual payment, the same money as an entry that is already there (from
// a bank statement or by hand), or not in the plan at all. One can also be left to wait while the others are saved.
import { useState } from 'react';
import { CircleAlert, ExternalLink, LoaderCircle, RefreshCw } from 'lucide-react';
import { newId, nowIso } from '../domain/ids';
import { LIMITS, type Actual, type PaymentRef } from '../domain/types';
import type { ReceivedPayment, WaitingPayment } from '../forecast/received';
import { useMoney } from '../hooks';
import { useI18n } from '../i18n';
import { formatDate } from '../i18n/format';
import { appLabel, useLinked } from '../linked';
import { useReceived, useReceivedOverview } from '../received';
import { href } from '../router';
import { signInUrl } from '../session';
import { useStore, useStoreState } from '../storage/context';
import { LimitError } from '../storage/store';
import { useToast } from './Toasts';

const ADD = 'add';
const LEAVE = 'leave';
const LATER = 'later';
/** At most this many payments are listed and recorded at a time. */
const LISTED = 50;

const refOf = (app: string, p: ReceivedPayment): PaymentRef => ({ app, id: p.id, source: p.source, date: p.date });

/** The name of a new entry: the invoice and the customer. */
function nameOf(p: ReceivedPayment): string {
  const name = p.counterparty ? `${p.title}, ${p.counterparty}` : p.title;
  return name.length <= LIMITS.name ? name : `${name.slice(0, LIMITS.name - 1).trimEnd()}…`;
}

function PaymentName({ payment }: { payment: ReceivedPayment }) {
  return (
    <>
      {payment.url ? (
        <a href={payment.url} target="_blank" rel="noopener noreferrer">
          {payment.title} <ExternalLink size={13} aria-hidden />
        </a>
      ) : (
        payment.title
      )}
      {payment.counterparty && <span className="row-note">{payment.counterparty}</span>}
    </>
  );
}

/** How many recorded payments wait, on the pages whose figures lack them. */
export function ReceivedNotice() {
  const { t, language } = useI18n();
  const { answer } = useReceived();
  const { waiting, removed } = useReceivedOverview();
  if (!answer || waiting.length + removed.length === 0) return null;
  const app = appLabel(answer, language);
  return (
    <p className="notice notice-warning received-notice">
      <CircleAlert size={16} aria-hidden />{' '}
      <span>
        {waiting.length > 0 && t(waiting.length === 1 ? 'received.noticeOne' : 'received.notice', { count: waiting.length, app })}
        {waiting.length > 0 && removed.length > 0 && ' '}
        {removed.length > 0 && t(removed.length === 1 ? 'received.noticeRemovedOne' : 'received.noticeRemoved', { count: removed.length, app })}
      </span>{' '}
      <a className="button button-small" href={href('actuals')}>
        {t('received.open')}
      </a>
    </p>
  );
}

function WaitingTable({ app, waiting }: { app: string; waiting: WaitingPayment[] }) {
  const { t, language } = useI18n();
  const store = useStore();
  const linked = useLinked();
  const toast = useToast();
  const money = useMoney();
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const listed = waiting.slice(0, LISTED);

  // An entry that someone has changed or deleted in between is no longer there to be chosen.
  const choice = (w: WaitingPayment): string => {
    const own = chosen[w.payment.id];
    if (own === ADD || own === LEAVE || own === LATER || w.similar.some((a) => a.id === own)) return own!;
    return w.suggested && !listed.some((x) => x !== w && chosen[x.payment.id] === w.suggested!.id) ? w.suggested.id : ADD;
  };
  const choices = new Map(listed.map((w) => [w.payment.id, choice(w)]));
  const taken = (id: string, by: WaitingPayment) => listed.some((w) => w !== by && choices.get(w.payment.id) === id);

  const save = async () => {
    const now = nowIso();
    const added: Actual[] = [];
    const same: { id: string; payment: PaymentRef }[] = [];
    const leftOut: string[] = [];
    for (const { payment } of listed) {
      const to = choices.get(payment.id)!;
      if (to === LATER) continue;
      const ref = refOf(app, payment);
      if (to === LEAVE) leftOut.push(payment.id);
      else if (to !== ADD) same.push({ id: to, payment: ref });
      else {
        const { date, direction, amount } = payment;
        added.push({ id: newId(), version: 1, createdAt: now, updatedAt: now, date, name: nameOf(payment), direction, amount, categoryId: null, notes: '', source: 'suite', sourceRef: payment.source, payment: ref });
      }
    }
    const { conflicts } = store.getState();
    try {
      store.recordPayments(app, added, same, leftOut);
    } catch (error) {
      if (!(error instanceof LimitError)) throw error;
      toast(t(error.what === 'links' ? 'linked.limit' : 'actuals.limit'), 'error');
      return;
    }
    setSaving(true);
    await store.flush();
    setSaving(false);
    // What was left to wait stays so until the person chooses something else or leaves the page.
    setChosen((c) => Object.fromEntries(Object.entries(c).filter(([, to]) => to === LATER)));
    const after = store.getState();
    // A conflict and a failed save are told where they always are: someone else may just have recorded the same ones.
    if (after.conflicts !== conflicts || after.status !== 'saved') return;
    toast(t('received.saved'));
    // The invoices that were paid are no longer expected.
    linked.refresh(true);
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="table-wrap">
        <table className="data-table responsive received-table">
          <caption className="visually-hidden">{t('received.waiting')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('common.date')}</th>
              <th scope="col">{t('received.invoice')}</th>
              <th scope="col" className="num">
                {t('common.amount')}
              </th>
              <th scope="col">{t('received.what')}</th>
            </tr>
          </thead>
          <tbody>
            {listed.map((w) => {
              const { payment } = w;
              return (
                <tr key={payment.id} data-payment={payment.id}>
                  <td data-label={t('common.date')}>{formatDate(payment.date, language)}</td>
                  <th scope="row" data-label={t('received.invoice')}>
                    <PaymentName payment={payment} />
                  </th>
                  <td className={`num ${payment.direction === 'in' ? 'positive' : 'negative'}`} data-label={t('common.amount')}>
                    {money(payment.direction === 'in' ? payment.amount : -payment.amount)}
                  </td>
                  <td data-label={t('received.what')}>
                    <select
                      aria-label={t('received.whatOf', { name: payment.title })}
                      value={choices.get(payment.id)}
                      disabled={saving}
                      onChange={(e) => setChosen((c) => ({ ...c, [payment.id]: e.target.value }))}
                    >
                      <option value={ADD}>{t('received.add')}</option>
                      {w.similar.map((a) => (
                        <option key={a.id} value={a.id} disabled={taken(a.id, w)}>
                          {t('received.same', { name: a.name, date: formatDate(a.date, language) })}
                        </option>
                      ))}
                      <option value={LEAVE}>{t('received.leave')}</option>
                      <option value={LATER}>{t('received.later')}</option>
                    </select>
                    {w.similar.length > 0 && <span className="row-note">{t('received.similar')}</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {waiting.length > LISTED && <p className="muted">{t('received.more', { count: LISTED, all: waiting.length })}</p>}
      <div className="button-row">
        <button type="submit" className="button button-primary" disabled={saving || [...choices.values()].every((to) => to === LATER)}>
          {t('received.save')}
        </button>
      </div>
    </form>
  );
}

function RemovedList({ name, removed }: { name: string; removed: Actual[] }) {
  const { t, language } = useI18n();
  const store = useStore();
  const toast = useToast();
  const money = useMoney();
  return (
    <div className="received-removed">
      <h3>{t('received.removed')}</h3>
      <p className="muted">{t('received.removedText', { app: name })}</p>
      <ul className="flow-list">
        {removed.map((a) => (
          <li key={a.id} data-removed={a.payment!.id}>
            <span className="flow-date">{formatDate(a.date, language)}</span>
            <span className="flow-name">{a.name}</span>
            <span className={`flow-amount ${a.direction === 'in' ? 'positive' : 'negative'}`}>{money(a.direction === 'in' ? a.amount : -a.amount)}</span>
            <span className="button-row">
              <button
                type="button"
                className="button button-small"
                aria-label={`${t('received.delete')}: ${a.name}`}
                onClick={() => {
                  store.deleteActual(a.id);
                  toast(t('actuals.deleted'));
                }}
              >
                {t('received.delete')}
              </button>
              <button
                type="button"
                className="button button-small"
                aria-label={`${t('received.keep')}: ${a.name}`}
                onClick={() => {
                  const { payment: _removed, ...own } = a;
                  store.saveActual({ ...own, source: own.source === 'suite' ? 'manual' : own.source });
                  toast(t('actuals.saved'));
                }}
              >
                {t('received.keep')}
              </button>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Nothing outside server mode with Invoicing configured, and nothing for a person who may not change the plan. */
export function ReceivedPaymentsSection() {
  const { t, language } = useI18n();
  const received = useReceived();
  const { waiting, leftOut, removed } = useReceivedOverview();
  const store = useStore();
  const { data } = useStoreState();
  const money = useMoney();
  if (!received.enabled) return null;
  const { answer } = received;
  const name = answer ? appLabel(answer, language) : '';
  const problem =
    received.failed
      ? t('received.failed')
      : !answer || answer.state === 'ok'
        ? null
        : answer.state === 'currency'
          ? t('received.state.currency', { app: name, currency: answer.currency ?? '' })
          : answer.state === 'sign_in'
            ? t('received.state.signIn', { app: name })
            : t(`received.state.${answer.state}`, { app: name });
  return (
    <section className="card received-payments" aria-labelledby="received-title" aria-busy={received.loading || undefined}>
      <div className="section-head">
        <h2 id="received-title">{t('received.title')}</h2>
        <button type="button" className="button button-small" onClick={received.refresh} disabled={received.loading}>
          {received.loading ? <LoaderCircle size={14} className="spin" aria-hidden /> : <RefreshCw size={14} aria-hidden />} {t('linked.refresh')}
        </button>
      </div>
      <p className="muted">{t('received.intro')}</p>
      <div aria-live="polite">
        {problem && (
          <p className="notice notice-warning">
            <CircleAlert size={16} aria-hidden /> <span>{problem}</span>{' '}
            {answer?.state === 'sign_in' && (
              <a className="button button-small" href={signInUrl()}>
                {t('sync.signIn')}
              </a>
            )}
          </p>
        )}
        {answer?.state === 'ok' && answer.partial && <p className="muted">{t('received.partial', { app: name })}</p>}
      </div>
      {!answer && !received.failed && <p className="muted">{t('received.loading')}</p>}
      {answer?.state === 'ok' && !answer.range && <p className="muted">{t('received.notOpen', { date: formatDate(data.settings.openingDate, language) })}</p>}
      {answer?.state === 'ok' && answer.range && waiting.length === 0 && <p className="muted">{t('received.none', { from: formatDate(answer.range.from, language) })}</p>}
      {answer?.app && waiting.length > 0 && <WaitingTable app={answer.app} waiting={waiting} />}
      {removed.length > 0 && <RemovedList name={name} removed={removed} />}
      {answer?.app && leftOut.length > 0 && (
        <details>
          <summary>{t('received.leftOut', { count: leftOut.length })}</summary>
          <ul className="flow-list">
            {leftOut.map((p) => (
              <li key={p.id} data-left-out={p.id}>
                <span className="flow-date">{formatDate(p.date, language)}</span>
                <span className="flow-name">
                  <PaymentName payment={p} />
                </span>
                <span className={`flow-amount ${p.direction === 'in' ? 'positive' : 'negative'}`}>{money(p.direction === 'in' ? p.amount : -p.amount)}</span>
                <button type="button" className="button button-small" aria-label={`${t('received.takeBack')}: ${p.title}`} onClick={() => store.setLink(answer.app!, p.id, { excluded: false })}>
                  {t('received.takeBack')}
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
