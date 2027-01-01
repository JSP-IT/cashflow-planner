// Payments recorded in Invoicing for the actual payments (server mode with SUITE_RECORDED_PAYMENTS_URL). The page asks
// this app's own server (/api/received-payments), which asks Invoicing with the person's own access token. Only for
// those who may change the plan: the others could do nothing with the answer.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isIsoDate } from './domain/dates';
import { APP_ID_PATTERN, SUITE_ID_PATTERN } from './domain/ids';
import type { Language } from './domain/types';
import { reviewReceived, type ReceivedAnswer, type ReceivedOverview, type ReceivedPayment } from './forecast/received';
import { isHttpUrl, LINKED_TIMEOUT_MS, STATES } from './linked';
import { useStore, useStoreState } from './storage/context';

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): v is string => typeof v === 'string' && v.length <= max;
const day = (v: unknown): v is string => text(v, 10) && isIsoDate(v);

function checkPayment(v: unknown): ReceivedPayment | null {
  if (!isRecord(v)) return null;
  const { id, source, direction, date, amount, title, counterparty, url } = v;
  if (!text(id, 80) || !SUITE_ID_PATTERN.test(id) || !text(source, 80) || !SUITE_ID_PATTERN.test(source) || !day(date)) return null;
  if ((direction !== 'in' && direction !== 'out') || typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) return null;
  if (!text(title, 160) || !title.trim() || !text(counterparty, 160)) return null;
  return { id, source, direction, date, amount, title, counterparty, url: isHttpUrl(url) ? url : null };
}

/** The server's answer, checked once more; null when it is not usable. */
export function checkReceivedAnswer(body: unknown): ReceivedAnswer | null {
  if (!isRecord(body) || !STATES.some((s) => s === body.state) || !text(body.name, 100) || !Array.isArray(body.payments)) return null;
  const { app, currency, range } = body;
  if (app !== null && (!text(app, 40) || !APP_ID_PATTERN.test(app))) return null;
  const payments = body.payments.slice(0, 2000).flatMap((p) => checkPayment(p) ?? []);
  return {
    state: body.state as ReceivedAnswer['state'],
    app,
    name: body.name,
    currency: text(currency, 3) ? currency : null,
    range: isRecord(range) && day(range.from) && day(range.to) ? { from: range.from, to: range.to } : null,
    partial: body.partial !== false || payments.length !== body.payments.length,
    payments,
  };
}

/** Asks this app's server; `refresh` makes it ask Invoicing now. Null on anything but a usable 200. */
export async function loadReceived(language: Language, refresh = false): Promise<ReceivedAnswer | null> {
  try {
    const res = await fetch(`/api/received-payments${refresh ? '?refresh=1' : ''}`, {
      headers: { Accept: 'application/json', 'Accept-Language': language },
      credentials: 'same-origin',
      cache: 'no-store',
      signal: AbortSignal.timeout(LINKED_TIMEOUT_MS),
    });
    return res.status === 200 ? checkReceivedAnswer(await res.json()) : null;
  } catch {
    return null;
  }
}

export interface Received {
  enabled: boolean;
  /** The last usable answer; null before the first one, and after a request that failed. */
  answer: ReceivedAnswer | null;
  loading: boolean;
  /** This app's own server could not be asked. */
  failed: boolean;
  refresh: () => void;
}

const ReceivedContext = createContext<Received>({ enabled: false, answer: null, loading: false, failed: false, refresh: () => undefined });

/** Asks for the payments while `enabled`: when the plan is opened, its opening date or language changes, or the window is shown again. */
export function ReceivedProvider({ enabled, language, openingDate, children }: { enabled: boolean; language: Language; openingDate: string; children: ReactNode }) {
  const [answer, setAnswer] = useState<ReceivedAnswer | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const latest = useRef(0);
  const store = useStore();

  const ask = useCallback(
    (force: boolean) => {
      if (!enabled) return;
      const n = ++latest.current;
      setLoading(true);
      // The server takes the opening date from the stored plan: a change of it is stored first.
      void store
        .flush()
        .then(() => loadReceived(language, force))
        .then((next) => {
          if (n !== latest.current) return;
          setLoading(false);
          setFailed(next === null);
          setAnswer(next);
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
  }, [enabled, ask, openingDate]);

  const value = useMemo<Received>(
    () => ({ enabled, answer: enabled ? answer : null, loading: enabled && loading, failed: enabled && failed, refresh: () => ask(true) }),
    [enabled, answer, loading, failed, ask],
  );
  return <ReceivedContext.Provider value={value}>{children}</ReceivedContext.Provider>;
}

export function useReceived(): Received {
  return useContext(ReceivedContext);
}

/** What the payments mean for the plan as it is now. */
export function useReceivedOverview(): ReceivedOverview {
  const { answer } = useReceived();
  const { data } = useStoreState();
  return useMemo(() => reviewReceived(answer, data.actuals, data.links), [answer, data.actuals, data.links]);
}
