// Expected payments from other Business Suite apps in the forecast (server mode with SUITE_CASHFLOW_URLS). The
// page asks this app's own server (/api/linked-payments), which asks the other apps with the person's own access
// token; the token never reaches the browser. The server keeps the answers for five minutes per person, so the page
// asks whenever the plan is opened or shown again, and the person can refresh on demand.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { appName } from './domain/app-names';
import { APP_ID_PATTERN, SUITE_ID_PATTERN } from './domain/ids';
import { isIsoDate } from './domain/dates';
import type { Language, PlannedItem } from './domain/types';
import { linkedLines, type LinkedAnswer, type LinkedCover, type LinkedItem, type LinkedLine, type LinkedSource, type LinkedState, type RecordRef } from './forecast/linked';
import { useI18n } from './i18n';
import { useStore, useStoreState } from './storage/context';

/** The page waits at most this long for the answer (each app has 5 seconds, asked in parallel). */
export const LINKED_TIMEOUT_MS = 15_000;

export const STATES: readonly LinkedState[] = ['ok', 'sign_in', 'forbidden', 'unsupported', 'unavailable', 'currency'];

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;

export function isHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string' || value.length > 2000) return false;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

const cents = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;

function checkItem(v: unknown): LinkedItem | null {
  if (!isRecord(v)) return null;
  const { id, source, direction, date, amount, vat, title, counterparty, status, probability, url } = v;
  if (!text(id, 80) || !SUITE_ID_PATTERN.test(id) || !text(source, 80) || !SUITE_ID_PATTERN.test(source)) return null;
  if ((direction !== 'in' && direction !== 'out') || !text(date, 10) || !isIsoDate(date) || !cents(amount) || amount === 0) return null;
  if (vat !== null && !cents(vat)) return null;
  if (!text(title, 160) || !title.trim() || !text(counterparty, 160) || !text(status, 40) || !status) return null;
  if (probability !== null && (typeof probability !== 'number' || !Number.isFinite(probability) || probability < 0 || probability > 100)) return null;
  const origin = checkRecord(v.origin);
  return { id, source, direction, date, amount, vat, title, counterparty, status, probability, url: isHttpUrl(url) ? url : null, ...(origin ? { origin } : {}) };
}

function checkRecord(v: unknown): RecordRef | null {
  if (!isRecord(v) || !text(v.app, 40) || !APP_ID_PATTERN.test(v.app) || !text(v.source, 80) || !SUITE_ID_PATTERN.test(v.source)) return null;
  return { app: v.app, source: v.source };
}

function checkCover(v: unknown): LinkedCover | null {
  const record = checkRecord(v);
  if (!record || !isRecord(v)) return null;
  const { by, item, amount, date, title, url } = v;
  if (!text(by, 80) || !SUITE_ID_PATTERN.test(by) || !cents(amount) || amount === 0) return null;
  if (item !== null && (!text(item, 80) || !SUITE_ID_PATTERN.test(item))) return null;
  return {
    by,
    ...record,
    item,
    amount,
    date: text(date, 10) && isIsoDate(date) ? date : null,
    title: text(title, 160) && title.trim() ? title : null,
    url: isHttpUrl(url) ? url : null,
  };
}

function checkSource(v: unknown): LinkedSource | null {
  if (!isRecord(v)) return null;
  const { app, name, state, currency, fetchedAt, stale, items } = v;
  if (app !== null && (!text(app, 40) || !APP_ID_PATTERN.test(app))) return null;
  if (!text(name, 100) || !STATES.includes(state as LinkedState) || !Array.isArray(items)) return null;
  if (currency !== null && (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency))) return null;
  if (fetchedAt !== null && (!text(fetchedAt, 40) || Number.isNaN(Date.parse(fetchedAt)))) return null;
  const checked: LinkedItem[] = [];
  for (const item of items.slice(0, 2000)) {
    const c = checkItem(item);
    if (c) checked.push(c);
  }
  // Missing when the app does not give covers, or this app's server is older.
  const covers = Array.isArray(v.covers) ? { covers: v.covers.slice(0, 2000).flatMap((c) => checkCover(c) ?? []) } : {};
  return { app, name, state: state as LinkedState, currency, fetchedAt, stale: stale === true, items: checked, ...covers };
}

/** The server's answer, checked once more; null when it is not usable. */
export function checkLinkedAnswer(body: unknown): LinkedAnswer | null {
  if (!isRecord(body) || !Array.isArray(body.sources)) return null;
  const r = body.range;
  const range = isRecord(r) && text(r.from, 10) && text(r.to, 10) && isIsoDate(r.from) && isIsoDate(r.to) ? { from: r.from, to: r.to } : null;
  const sources: LinkedSource[] = [];
  for (const s of body.sources.slice(0, 20)) {
    const c = checkSource(s);
    if (c) sources.push(c);
  }
  return { range, signIn: body.signIn === true, sources };
}

/** Asks this app's server for the other apps' payments; `refresh` asks the apps now. Null on anything but a usable 200. */
export async function loadLinked(language: Language, refresh = false): Promise<LinkedAnswer | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LINKED_TIMEOUT_MS);
  try {
    const res = await fetch(`/api/linked-payments${refresh ? '?refresh=1' : ''}`, {
      headers: { Accept: 'application/json', 'Accept-Language': language },
      credentials: 'same-origin',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (res.status !== 200) return null;
    return checkLinkedAnswer(await res.json());
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export interface LinkedPayments {
  /** Server mode with SUITE_CASHFLOW_URLS and single sign-on: the lines and their controls are shown. */
  enabled: boolean;
  answer: LinkedAnswer | null;
  /** Asking the server right now. */
  loading: boolean;
  /** The last request to this app's own server failed; the last answer, if any, is still shown. */
  failed: boolean;
  /** Asks again; `force` makes the server ask the other apps now instead of using its answer of the last minutes. */
  refresh: (force?: boolean) => void;
}

const LinkedContext = createContext<LinkedPayments>({ enabled: false, answer: null, loading: false, failed: false, refresh: () => undefined });

/**
 * Asks for the other apps' payments while `enabled`: when the plan is opened, when the plan's dates change (the days
 * asked come from the opening date, the forecast length and the actuals), when the language changes, when the window
 * is shown again, and on demand.
 */
export function LinkedProvider({ enabled, language, rangeKey, children }: { enabled: boolean; language: Language; rangeKey: string; children: ReactNode }) {
  const [answer, setAnswer] = useState<LinkedAnswer | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const latest = useRef(0);
  const store = useStore();

  const ask = useCallback(
    (force: boolean) => {
      if (!enabled) return;
      const n = ++latest.current;
      setLoading(true);
      // The server takes the days to ask from the stored plan: a change of its dates is stored first.
      void store
        .flush()
        .then(() => loadLinked(language, force))
        .then((next) => {
          if (n !== latest.current) return;
          setLoading(false);
          setFailed(next === null);
          if (next) setAnswer(next);
        });
    },
    [enabled, language, store],
  );

  useEffect(() => {
    if (!enabled) return undefined;
    ask(false);
    const onVisibility = () => document.visibilityState === 'visible' && ask(false);
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [enabled, ask, rangeKey]);

  const value = useMemo<LinkedPayments>(
    () => ({ enabled, answer: enabled ? answer : null, loading: enabled && loading, failed: enabled && failed, refresh: (force = false) => ask(force) }),
    [enabled, answer, loading, failed, ask],
  );
  return <LinkedContext.Provider value={value}>{children}</LinkedContext.Provider>;
}

export function useLinked(): LinkedPayments {
  return useContext(LinkedContext);
}

/** The name of an app in the interface language: a JSP-IT app's own name, else the name its answer gave. */
export function appLabel(source: Pick<LinkedSource, 'app' | 'name'>, language: Language): string {
  return source.app === null ? source.name : appName(source.app, language, source.name);
}

/** The forecast lines of the other apps with the plan's choices, and the planned payments they add to the forecast. */
export function useLinkedLines(): { lines: LinkedLine[]; planned: PlannedItem[] } {
  const { answer } = useLinked();
  const { data } = useStoreState();
  const { t, language } = useI18n();
  return useMemo(() => {
    const lines = linkedLines(answer, data.links, (source, item) => t('linked.line', { app: appLabel(source, language), title: item.title }));
    return { lines, planned: lines.flatMap((l) => (l.planned ? [l.planned] : [])) };
  }, [answer, data.links, t, language]);
}
