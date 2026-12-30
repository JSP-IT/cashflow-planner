// Expected payments from other Business Suite apps (server mode): the section of the Plan page where the
// person sees them by app and record, leaves records out and sets the win probability of sent quotations, and the
// name of such a line in the forecast's lists, linked back to the record in its app.
import { useId, useMemo, useState, type ReactNode } from 'react';
import { CircleAlert, ExternalLink, LoaderCircle, RefreshCw } from 'lucide-react';
import type { Language } from '../domain/types';
import { formatDate, formatDateTime } from '../i18n/format';
import { useI18n, type Translate } from '../i18n';
import { useMoney } from '../hooks';
import { appLabel, useLinked, useLinkedLines } from '../linked';
import { isLinkedId, linkOf, needsProbability, type CoveredBy, type LinkedLine, type LinkedSource } from '../forecast/linked';
import { signInUrl, useAccess } from '../session';
import { useStore, useStoreState } from '../storage/context';
import { LimitError } from '../storage/store';
import { useToast } from './Toasts';

/** A link to a record in another app, opening in a new tab. */
function RecordLink({ url, children }: { url: string | null; children: ReactNode }) {
  const { t } = useI18n();
  if (!url) return <>{children}</>;
  return (
    <a href={url} target="_blank" rel="noopener noreferrer">
      {children} <ExternalLink size={12} aria-hidden />
      <span className="visually-hidden"> {t('suiteBar.newTab')}</span>
    </a>
  );
}

/** The name of a forecast line: for a line from another app, linked to its record and tagged with its share. */
export function FlowName({ sourceId, name }: { sourceId: string; name: string }) {
  const { t } = useI18n();
  const { lines } = useLinkedLines();
  if (!isLinkedId(sourceId)) return <>{name}</>;
  const line = lines.find((l) => l.planned?.id === sourceId);
  if (!line) return <>{name}</>;
  return (
    <>
      <RecordLink url={line.item.url}>{name}</RecordLink>
      {line.share.included && line.share.probability < 100 && <span className="tag">{t('linked.share', { probability: formatPercent(line.share.probability) })}</span>}
      {line.rest < line.item.amount && <span className="tag">{t('linked.restTag')}</span>}
      {line.source.stale && <span className="tag">{t('linked.lastKnownTag')}</span>}
    </>
  );
}

const formatPercent = (p: number) => String(Math.round(p * 100) / 100);

/** A record of another app with its payments in the range. */
interface RecordGroup {
  source: LinkedSource;
  app: string;
  record: string;
  lines: LinkedLine[];
}

function groupsOf(lines: LinkedLine[]): RecordGroup[] {
  const groups = new Map<string, RecordGroup>();
  for (const line of lines) {
    const key = `${line.app}\n${line.item.source}`;
    const group = groups.get(key) ?? { source: line.source, app: line.app, record: line.item.source, lines: [] };
    group.lines.push(line);
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** What an app's state means for the person, or null when there is nothing to say. */
function stateNote(source: LinkedSource, t: Translate, language: Language): string | null {
  const app = appLabel(source, language);
  const time = source.fetchedAt ? formatDateTime(source.fetchedAt, language) : '';
  switch (source.state) {
    case 'ok':
      return null;
    case 'currency':
      return t('linked.state.currency', { app, currency: source.currency ?? '' });
    case 'forbidden':
      return t('linked.state.forbidden', { app });
    case 'unsupported':
      return t('linked.state.unsupported', { app });
    case 'sign_in':
      return source.stale ? t('linked.state.signInStale', { app, time }) : t('linked.state.signIn', { app });
    case 'unavailable':
      return source.stale ? t('linked.state.unavailableStale', { app, time }) : t('linked.state.unavailable', { app });
  }
}

/** The win probability of a sent quotation, set for its record: a whole percentage, empty for none. */
function ProbabilityField({ group, disabled }: { group: RecordGroup; disabled: boolean }) {
  const { t } = useI18n();
  const store = useStore();
  const { data } = useStoreState();
  const toast = useToast();
  const id = useId();
  const stored = linkOf(data.links, group.app, group.record)?.probability ?? null;
  const [value, setValue] = useState(stored === null ? '' : String(stored));
  const [error, setError] = useState(false);
  const [seen, setSeen] = useState(stored);
  // Someone else's change (or a refresh of the plan) shows here unless the person is typing something else.
  if (stored !== seen) {
    setSeen(stored);
    setValue(stored === null ? '' : String(stored));
    setError(false);
  }
  const save = () => {
    const text = value.trim().replace(/\s*%$/, '');
    if (text === '') {
      setError(false);
      if (stored !== null) store.setLink(group.app, group.record, { probability: null });
      return;
    }
    if (!/^\d{1,3}$/.test(text) || Number(text) > 100) {
      setError(true);
      return;
    }
    setError(false);
    const probability = Number(text);
    if (probability === stored) return;
    try {
      store.setLink(group.app, group.record, { probability });
    } catch (e) {
      if (e instanceof LimitError) toast(t('linked.limit'), 'error');
      else throw e;
    }
  };
  return (
    <div className="linked-probability">
      <label htmlFor={id}>{t('linked.probability')}</label>
      <span className="input-suffix">
        <input
          id={id}
          type="text"
          inputMode="numeric"
          size={4}
          value={value}
          disabled={disabled}
          aria-invalid={error || undefined}
          aria-describedby={error ? `${id}-error` : `${id}-hint`}
          onChange={(e) => setValue(e.target.value)}
          onBlur={save}
          onKeyDown={(e) => e.key === 'Enter' && save()}
        />
        <span aria-hidden>%</span>
      </span>
      {error ? (
        <span id={`${id}-error`} className="error-text">
          {t('linked.probabilityError')}
        </span>
      ) : (
        <span id={`${id}-hint`} className="hint">
          {stored === null ? t('linked.probabilityNone') : t('linked.probabilityHint')}
        </span>
      )}
    </div>
  );
}

/** The invoices of a record's payments, each once with its whole share. */
function invoicesOf(lines: LinkedLine[]): CoveredBy[] {
  const invoices = new Map<string, CoveredBy>();
  for (const c of lines.flatMap((l) => l.covered)) {
    const key = `${c.source.app}\n${c.by}`;
    invoices.set(key, { ...c, amount: c.amount + (invoices.get(key)?.amount ?? 0) });
  }
  return [...invoices.values()];
}

/** What of the record is counted elsewhere: its invoices, or the contract made from the quotation. */
function CountedElsewhere({ group }: { group: RecordGroup }) {
  const { t, language } = useI18n();
  const money = useMoney();
  const replaced = group.lines[0]!.replacedBy;
  if (replaced) {
    return (
      <span className="row-note">
        <RecordLink url={replaced.url}>{t('linked.replaced', { record: replaced.title, app: appLabel(replaced.source, language) })}</RecordLink>
      </span>
    );
  }
  return invoicesOf(group.lines).map((c) => (
    <span key={`${c.source.app}\n${c.by}`} className="row-note">
      <RecordLink url={c.url}>{t('linked.covered', { amount: money(c.amount), invoice: c.title ?? c.by.replace(/^invoice:/, ''), app: appLabel(c.source, language) })}</RecordLink>
    </span>
  ));
}

function RecordRow({ group }: { group: RecordGroup }) {
  const { t, language } = useI18n();
  const money = useMoney();
  const store = useStore();
  const { data } = useStoreState();
  const { canEdit } = useAccess();
  const toast = useToast();
  const id = useId();
  const first = group.lines[0]!.item;
  const link = linkOf(data.links, group.app, group.record);
  const excluded = link?.excluded === true;
  const counted = group.lines.filter((l) => l.planned).reduce((sum, l) => sum + l.planned!.amount, 0);
  const total = group.lines.reduce((sum, l) => sum + l.item.amount, 0);
  const sign = first.direction === 'in' ? 1 : -1;
  const sent = group.lines.some((l) => needsProbability(l.item));
  const full = link?.countInFull === true;
  const elsewhere = first.direction === 'in' && group.lines.some((l) => l.replacedBy !== null || l.covered.length > 0);
  const choose = (change: { excluded?: boolean; countInFull?: boolean }) => {
    try {
      store.setLink(group.app, group.record, change);
    } catch (e) {
      if (e instanceof LimitError) toast(t('linked.limit'), 'error');
      else throw e;
    }
  };
  const dates = group.lines.map((l) => l.item.date);
  const when =
    dates.length === 1
      ? formatDate(dates[0]!, language)
      : t('linked.dates', { count: dates.length, first: formatDate(dates[0]!, language), last: formatDate(dates[dates.length - 1]!, language) });
  return (
    <tr className={excluded ? 'linked-excluded' : undefined}>
      <th scope="row" data-label={t('linked.record')}>
        <RecordLink url={first.url}>{first.title}</RecordLink>
        {first.counterparty && <span className="row-note">{first.counterparty}</span>}
        {elsewhere && <CountedElsewhere group={group} />}
      </th>
      <td data-label={t('linked.status')}>
        <StatusText status={first.status} />
      </td>
      <td data-label={t('linked.when')}>{when}</td>
      <td className={`num ${sign > 0 ? 'positive' : 'negative'}`} data-label={t('common.amount')}>
        <span className="visually-hidden">{first.direction === 'in' ? t('common.income') : t('common.payment')}: </span>
        {money(sign * total)}
        {!excluded && counted !== total && (
          <span className="cell-note">{counted === 0 ? t('linked.notCounted') : t('linked.counted', { amount: money(sign * counted) })}</span>
        )}
      </td>
      <td data-label={t('linked.inForecast')}>
        <div className="linked-controls">
          <span className="checkbox-row">
            <input id={id} type="checkbox" checked={!excluded} disabled={!canEdit} onChange={(e) => choose({ excluded: !e.target.checked })} />
            <label htmlFor={id}>
              {t('linked.include')}
              <span className="visually-hidden">: {first.title}</span>
            </label>
          </span>
          {elsewhere && !excluded && (
            <span>
              <span className="checkbox-row">
                <input id={`${id}-full`} type="checkbox" checked={full} disabled={!canEdit} aria-describedby={`${id}-full-hint`} onChange={(e) => choose({ countInFull: e.target.checked })} />
                <label htmlFor={`${id}-full`}>
                  {t('linked.countInFull')}
                  <span className="visually-hidden">: {first.title}</span>
                </label>
              </span>
              <span id={`${id}-full-hint`} className="hint">
                {full ? t('linked.countInFullOn') : t('linked.countInFullHint')}
              </span>
            </span>
          )}
          {sent && !excluded && <ProbabilityField group={group} disabled={!canEdit} />}
        </div>
      </td>
    </tr>
  );
}

/** The contract's statuses, Contract Reminder's own "ended" (payments of a contract that has ended) and those of invoices. */
const KNOWN_STATUSES = ['draft', 'sent', 'accepted', 'active', 'ending', 'ended', 'issued', 'partially_paid', 'overdue'] as const;

/** A status in words; an app's own status as it gave it. */
function StatusText({ status }: { status: string }) {
  const { t } = useI18n();
  const known = KNOWN_STATUSES.find((s) => s === status);
  return <>{known ? t(`linked.status.${known}`) : status}</>;
}

/** Payments of a source app in the forecast. */
function SourceBlock({ source, lines }: { source: LinkedSource; lines: LinkedLine[] }) {
  const { t, language } = useI18n();
  const app = appLabel(source, language);
  const groups = useMemo(() => groupsOf(lines), [lines]);
  const note = stateNote(source, t, language);
  const headingId = useId();
  return (
    <section className="linked-source" aria-labelledby={headingId}>
      <h3 id={headingId}>{app}</h3>
      {note && (
        <p className={`notice ${source.state === 'ok' ? 'notice-info' : 'notice-warning'}`}>
          <CircleAlert size={16} aria-hidden /> <span>{note}</span>
        </p>
      )}
      {groups.length === 0 ? (
        source.state === 'ok' && <p className="muted">{t('linked.none', { app })}</p>
      ) : (
        <div className="table-wrap">
          <table className="data-table responsive linked-table">
            <caption className="visually-hidden">{t('linked.caption', { app })}</caption>
            <thead>
              <tr>
                <th scope="col">{t('linked.record')}</th>
                <th scope="col">{t('linked.status')}</th>
                <th scope="col">{t('linked.when')}</th>
                <th scope="col" className="num">
                  {t('common.amount')}
                </th>
                <th scope="col">{t('linked.inForecast')}</th>
              </tr>
            </thead>
            <tbody>
              {groups.map((g) => (
                <RecordRow key={`${g.app}\n${g.record}`} group={g} />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** The Plan page's section of payments from other apps; nothing outside server mode with other apps configured. */
export function LinkedPaymentsSection() {
  const { t, language } = useI18n();
  const linked = useLinked();
  const { lines } = useLinkedLines();
  if (!linked.enabled) return null;
  const answer = linked.answer;
  const sources = answer?.sources ?? [];
  // When the apps that answered were last asked (the apps that did not say when their items are from).
  const times = sources
    .filter((s) => !s.stale && s.fetchedAt !== null)
    .map((s) => s.fetchedAt!)
    .sort();
  const newest = times.length ? times[times.length - 1]! : null;
  return (
    <section className="card linked-payments" aria-labelledby="linked-title" aria-busy={linked.loading || undefined}>
      <div className="section-head">
        <h2 id="linked-title">{t('linked.title')}</h2>
        <button type="button" className="button button-small" onClick={() => linked.refresh(true)} disabled={linked.loading}>
          {linked.loading ? <LoaderCircle size={14} className="spin" aria-hidden /> : <RefreshCw size={14} aria-hidden />} {t('linked.refresh')}
        </button>
      </div>
      <p className="muted">{t('linked.intro')}</p>
      {answer?.range && (
        <p className="muted">
          {t('linked.range', { from: formatDate(answer.range.from, language), to: formatDate(answer.range.to, language) })}
          {newest && ` ${t('linked.checked', { time: formatDateTime(newest, language) })}`}
        </p>
      )}
      <div aria-live="polite">
        {linked.failed && (
          <p className="notice notice-warning">
            <CircleAlert size={16} aria-hidden /> <span>{answer ? t('linked.failedKept') : t('linked.failed')}</span>
          </p>
        )}
        {answer?.signIn && (
          <p className="notice notice-warning">
            <CircleAlert size={16} aria-hidden /> <span>{t('linked.signIn')}</span>{' '}
            <a className="button button-small" href={signInUrl()}>
              {t('sync.signIn')}
            </a>
          </p>
        )}
      </div>
      {!answer && !linked.failed && <p className="muted">{t('linked.loading')}</p>}
      {answer && !answer.range && <p className="muted">{t('linked.noRange')}</p>}
      {sources.map((source, i) => (
        <SourceBlock key={source.app ?? `pending-${i}`} source={source} lines={lines.filter((l) => l.source === source)} />
      ))}
    </section>
  );
}
