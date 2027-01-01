// Payments that have been recorded in Invoicing (SUITE_RECORDED_PAYMENTS_URL), for the plan's actual payments: this
// server asks its recorded payments endpoint (GET /api/suite/recorded-payments, integration contract version 1) with the
// signed-in person's own access token, so the app gives only what the person may see there.
//
// Nothing is written to the plan here. The plan is shared, but the app is asked with one person's rights, and a bank
// statement or a person may already have brought the same money: a person who may change the plan decides on the Actuals
// page what becomes of each payment. The answer is kept in memory for a while and never used when it is older: whether a
// payment has been removed can be told only from a fresh one.
import {
  addDays,
  APP_ID_PATTERN,
  appName,
  isIsoDate,
  LIMITS,
  localIsoDate,
  SUITE_ID_PATTERN,
  type Language,
  type ReceivedAnswer,
  type ReceivedPayment,
  type SharedSettings,
} from '../shared.ts';
import { appOrigins, itemLink, nameForUrl, type Logger, type SuiteCalls } from './suite-calls.ts';
import { amountCents, CASHFLOW_FORCE_MIN_MS, CASHFLOW_REFRESH_MS, CASHFLOW_TIMEOUT_MS, cleanText, MAX_RANGE_DAYS } from './suite-cashflow.ts';

/** At most this many payments in one answer (the contract's limit). */
export const MAX_RECORDED_PAYMENTS = 2000;
/** The largest answer that is read: 2000 payments with long texts. */
const MAX_ANSWER_BYTES = 4_000_000;
/** Remembered answers are pruned when there are more than this many. */
const MAX_REMEMBERED = 1000;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * The days asked: from the plan's opening date, since the opening balance has the money before it, to today. At most the
 * last 731 days (the contract's limit). Null when the plan opens later than today.
 */
export function receivedRange(openingDate: string, today: string): { from: string; to: string } | null {
  if (openingDate > today) return null;
  const earliest = addDays(today, -MAX_RANGE_DAYS);
  return { from: openingDate > earliest ? openingDate : earliest, to: today };
}

/**
 * Checks an answer. Null when it is not a contract 1 answer of recorded payments. A payment that is not valid is left out,
 * and the answer then tells `partial`, because a payment missing from it may still be there.
 */
export function readRecordedPayments(
  body: unknown,
  range: { from: string; to: string },
  link: (app: string, url: unknown) => string | null,
): { app: string; name: string; currency: string; partial: boolean; payments: ReceivedPayment[] } | null {
  if (!isRecord(body) || body.contract !== 1 || typeof body.app !== 'string' || !APP_ID_PATTERN.test(body.app)) return null;
  if (typeof body.currency !== 'string' || !/^[A-Z]{3}$/.test(body.currency) || typeof body.more !== 'boolean' || !Array.isArray(body.items)) return null;
  const payments: ReceivedPayment[] = [];
  const seen = new Set<string>();
  let partial = body.more || body.items.length > MAX_RECORDED_PAYMENTS;
  for (const raw of body.items.slice(0, MAX_RECORDED_PAYMENTS)) {
    const payment = readPayment(raw, range, (url) => link(body.app as string, url));
    if (!payment || seen.has(payment.id)) {
      partial = true;
      continue;
    }
    seen.add(payment.id);
    payments.push(payment);
  }
  payments.sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : a.id.localeCompare(b.id)));
  return { app: body.app, name: cleanText(body.name, 80) || body.app, currency: body.currency, partial, payments };
}

function readPayment(raw: unknown, range: { from: string; to: string }, link: (url: unknown) => string | null): ReceivedPayment | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || !SUITE_ID_PATTERN.test(raw.id) || typeof raw.source !== 'string' || !SUITE_ID_PATTERN.test(raw.source)) return null;
  if (raw.direction !== 'in' && raw.direction !== 'out') return null;
  if (typeof raw.date !== 'string' || !isIsoDate(raw.date) || raw.date < range.from || raw.date > range.to) return null;
  const amount = amountCents(raw.amount);
  if (amount === null || amount <= 0 || amount > LIMITS.maxAmount) return null;
  const title = cleanText(raw.title, 160);
  const counterparty = raw.counterparty === null || raw.counterparty === undefined ? '' : cleanText(raw.counterparty, 160);
  if (!title || counterparty === null) return null;
  return { id: raw.id, source: raw.source, direction: raw.direction, date: raw.date, amount, title, counterparty, url: link(raw.url) };
}

export class ReceivedPayments {
  private readonly calls: SuiteCalls;
  private readonly url: string;
  private readonly publicUrl: string | null;
  private readonly now: () => Date;
  /** The last answer per person, for the same days. */
  private readonly remembered = new Map<number, { at: number; key: string; answer: ReceivedAnswer }>();

  constructor(deps: { calls: SuiteCalls; url: string; publicUrl: string | null; now: () => Date }) {
    this.calls = deps.calls;
    this.url = deps.url;
    this.publicUrl = deps.publicUrl;
    this.now = deps.now;
  }

  /** The payments for the person: kept for 5 minutes, or on `refresh` asked again (at most every 10 seconds). Never throws for the other app. */
  async get(userId: number, sessionToken: string, lang: Language, settings: Pick<SharedSettings, 'openingDate' | 'currency'>, refresh: boolean, log?: Logger): Promise<ReceivedAnswer> {
    const range = receivedRange(settings.openingDate, localIsoDate(this.now()));
    const none = (state: ReceivedAnswer['state'], app: string | null = null): ReceivedAnswer => ({
      state,
      app,
      name: app ? appName(app, lang, app) : nameForUrl(this.url, lang),
      currency: null,
      range,
      partial: false,
      payments: [],
    });
    if (!range) return none('ok');
    const key = `${lang}:${range.from}:${range.to}:${settings.currency}`;
    const at = this.now().getTime();
    const last = this.remembered.get(userId);
    if (last && last.key === key && at >= last.at && at - last.at < (refresh ? CASHFLOW_FORCE_MIN_MS : CASHFLOW_REFRESH_MS)) return last.answer;

    const accessToken = await this.calls.accessToken(sessionToken, log);
    // Not remembered, so that the app is asked as soon as there is a token.
    if (!accessToken) return none('sign_in');
    const res = await this.calls.call(
      `${this.url}/api/suite/recorded-payments?${new URLSearchParams(range).toString()}`,
      { method: 'GET', accessToken, lang, timeoutMs: CASHFLOW_TIMEOUT_MS, maxBytes: MAX_ANSWER_BYTES },
      log,
    );
    if (res.state === 'sign_in') return none('sign_in');
    let answer = none(res.state);
    if (res.state === 'ok') {
      const read = readRecordedPayments(res.body, range, (app, url) => itemLink(url, appOrigins(this.url, app, this.publicUrl)));
      if (!read) {
        log?.warn({ url: this.url }, 'Business Suite app sent an answer of recorded payments of the wrong shape');
        answer = none('unavailable');
      } else {
        const name = appName(read.app, lang, read.name);
        answer = read.currency === settings.currency ? { state: 'ok', range, ...read, name } : { ...none('currency', read.app), name, currency: read.currency };
      }
    }
    // A failure is asked again at the next request: the page asks seldom.
    if (answer.state !== 'unavailable') this.remember(userId, { at: this.now().getTime(), key, answer });
    else this.remembered.delete(userId);
    return answer;
  }

  private remember(userId: number, value: { at: number; key: string; answer: ReceivedAnswer }): void {
    if (this.remembered.size >= MAX_REMEMBERED) this.remembered.clear();
    this.remembered.set(userId, value);
  }
}
