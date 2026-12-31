// Expected payments from the other Business Suite apps for the forecast (SUITE_CASHFLOW_URLS): this server asks
// their cashflow endpoints (GET /api/suite/cashflow, integration contract version 1) with the signed-in person's own
// access token, so each app gives only what the person may see there: sent and accepted quotations of Quotation
// Calculator (suite issue #36), the recurring payments of contracts in Contract Reminder (#37), and the like.
//
// The apps are asked in parallel, each for at most 5 seconds, and at most once in 5 minutes per person unless the
// person refreshes. One app failing never hides the others. What an app last gave a person is kept (per person,
// since each person may see different records) and shown with its time when the app cannot be reached; an app that
// says the person has no role there (403), or that has no cashflow endpoint (404, 405), shows nothing.
//
// Answers are untrusted: their shape, types and lengths are checked, text is cleaned of control characters (the web
// client shows it escaped, as all text), and a link is kept only when it is http(s) and points to the app's own address.
import type { Db } from '../db/database.ts';
import { APP_ID } from '../config.ts';
import {
  addDays,
  APP_ID_PATTERN,
  appName,
  horizonOf,
  inForecast,
  isIsoDate,
  LIMITS,
  localIsoDate,
  SUITE_ID_PATTERN,
  type Language,
  type LinkedAnswer,
  type LinkedCover,
  type LinkedItem,
  type LinkedSource,
  type LinkedState,
  type SharedSettings,
} from '../shared.ts';
import { appOrigins, itemLink, nameForUrl, type Logger, type SuiteCalls } from './suite-calls.ts';

/** Time limit of one call to an app. */
export const CASHFLOW_TIMEOUT_MS = 5_000;
/** An app is asked again for a person after this long; the person's refresh asks at once. */
export const CASHFLOW_REFRESH_MS = 5 * 60_000;
/** A refresh within this long of the last call uses that call's answer. */
export const CASHFLOW_FORCE_MIN_MS = 10_000;
/** At most this many items of one app (the contract's limit). */
export const MAX_CASHFLOW_ITEMS = 2000;
/** At most this many covers of one app (the contract's limit). */
export const MAX_COVERS = 2000;
/** `to` is at most this many days after `from` (the contract's limit, as the providers read it). */
export const MAX_RANGE_DAYS = 731;
/** The largest answer read from an app: 2000 items with long texts. */
const MAX_ANSWER_BYTES = 4_000_000;
/** Remembered calls are pruned when there are more than this many. */
const MAX_REMEMBERED = 10_000;

const AMOUNT = /^(0|[1-9][0-9]{0,8})\.[0-9]{2}$/;
const CURRENCY = /^[A-Z]{3}$/;

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Plain text: control characters and line separators become spaces, surrounding white space goes. Null when not text or too long. */
export function cleanText(value: unknown, max: number): string | null {
  if (typeof value !== 'string' || value.length > max * 2) return null;
  const clean = value.replace(/[\p{Cc}\p{Zl}\p{Zp}]+/gu, ' ').trim();
  return clean.length <= max ? clean : null;
}

/** A decimal string with two decimals as cents, or null. */
export function amountCents(value: unknown): number | null {
  if (typeof value !== 'string' || !AMOUNT.test(value)) return null;
  const [whole, fraction] = value.split('.') as [string, string];
  return Number(whole) * 100 + Number(fraction);
}

/**
 * The days the apps are asked about: from the plan's opening date (or the day after the actuals, which replace the
 * plan up to their date) to the end of the forecast, `to` at most 731 days after `from`. Null when actuals cover the
 * whole forecast. A forecast of 36 months is longer: its last weeks get no payments from the other apps.
 */
export function cashflowRange(settings: Pick<SharedSettings, 'openingDate' | 'horizonMonths' | 'actualsThrough'>): { from: string; to: string } | null {
  const horizon = horizonOf(settings);
  const from = settings.actualsThrough !== '' && settings.actualsThrough >= horizon.start ? addDays(settings.actualsThrough, 1) : horizon.start;
  if (from > horizon.end) return null;
  const last = addDays(from, MAX_RANGE_DAYS);
  return { from, to: last < horizon.end ? last : horizon.end };
}

/**
 * The days an app is asked for the forecast's `range`. When the actuals are recorded through today or later, the
 * question starts from yesterday all the same: an open invoice may be dated today (an overdue one always is, by the clock of
 * its app) and must not vanish. `inForecast` then leaves out everything else from before the range. When the days would be
 * too many for one question, the end comes earlier.
 */
export function askedRange(range: { from: string; to: string }, openingDate: string, today: string): { from: string; to: string } {
  const yesterday = addDays(today, -1);
  const from = yesterday > openingDate ? yesterday : openingDate;
  if (from >= range.from) return range;
  const last = addDays(from, MAX_RANGE_DAYS);
  if (last < range.from) return range;
  return { from, to: last < range.to ? last : range.to };
}

/** A checked cashflow answer: the app, its name, its currency and its valid items in the range. */
export interface CashflowAnswer {
  app: string;
  name: string;
  currency: string;
  items: LinkedItem[];
  /** Null when the app does not give covers. */
  covers: LinkedCover[] | null;
}

/** The record an item was made from, or null when the app does not tell one that can be used. */
function readOrigin(value: unknown): LinkedItem['origin'] | null {
  if (!isRecord(value) || typeof value.app !== 'string' || !APP_ID_PATTERN.test(value.app)) return null;
  return typeof value.source === 'string' && SUITE_ID_PATTERN.test(value.source) ? { app: value.app, source: value.source } : null;
}

/**
 * The covers of an answer: what the app's invoices have taken over from the records of other apps. Those that are not
 * valid, and a second one of the same invoice for the same record and payment, are left out one by one. The invoice's date,
 * name and link are extra: without a usable one the cover still counts.
 */
function readCovers(value: unknown, link: (url: unknown) => string | null): LinkedCover[] | null {
  if (!Array.isArray(value)) return null;
  const covers: LinkedCover[] = [];
  const seen = new Set<string>();
  for (const raw of value.slice(0, MAX_COVERS * 2)) {
    if (covers.length >= MAX_COVERS) break;
    if (!isRecord(raw) || typeof raw.by !== 'string' || !SUITE_ID_PATTERN.test(raw.by)) continue;
    const record = readOrigin(raw);
    const amount = amountCents(raw.amount);
    if (!record || amount === null || amount <= 0 || amount > LIMITS.maxAmount) continue;
    const item = raw.item === undefined || raw.item === null ? null : raw.item;
    if (item !== null && (typeof item !== 'string' || !SUITE_ID_PATTERN.test(item))) continue;
    const key = [raw.by, record.app, record.source, item ?? ''].join('\n');
    if (seen.has(key)) continue;
    seen.add(key);
    covers.push({
      by: raw.by,
      ...record,
      item,
      amount,
      date: typeof raw.date === 'string' && isIsoDate(raw.date) ? raw.date : null,
      title: cleanText(raw.title, 160) || null,
      url: link(raw.url),
    });
  }
  return covers;
}

/**
 * Checks an app's cashflow answer. Null when it is not a contract 1 cashflow answer at all (no app id, currency or
 * item list). Items that are not valid, repeat an id or fall outside the range are left out one by one; at most 2000
 * are kept, by date. `link` checks an item's URL.
 */
export function readCashflow(body: unknown, range: { from: string; to: string }, link: (app: string, url: unknown) => string | null): CashflowAnswer | null {
  if (!isRecord(body) || body.contract !== 1 || typeof body.app !== 'string' || !APP_ID_PATTERN.test(body.app)) return null;
  if (typeof body.currency !== 'string' || !CURRENCY.test(body.currency) || !Array.isArray(body.items)) return null;
  const app = body.app;
  const items: LinkedItem[] = [];
  const seen = new Set<string>();
  for (const raw of body.items.slice(0, MAX_CASHFLOW_ITEMS * 2)) {
    if (!isRecord(raw) || typeof raw.id !== 'string' || !SUITE_ID_PATTERN.test(raw.id) || seen.has(raw.id)) continue;
    if (typeof raw.source !== 'string' || !SUITE_ID_PATTERN.test(raw.source)) continue;
    if (raw.direction !== 'in' && raw.direction !== 'out') continue;
    if (typeof raw.date !== 'string' || !isIsoDate(raw.date) || raw.date < range.from || raw.date > range.to) continue;
    const amount = amountCents(raw.amount);
    if (amount === null || amount <= 0 || amount > LIMITS.maxAmount) continue;
    const vat = raw.vat === null || raw.vat === undefined ? null : amountCents(raw.vat);
    if (vat === null && raw.vat !== null && raw.vat !== undefined) continue;
    if (vat !== null && vat > amount) continue;
    const title = cleanText(raw.title, 160);
    const counterparty = raw.counterparty === null || raw.counterparty === undefined ? '' : cleanText(raw.counterparty, 160);
    const status = cleanText(raw.status, 40);
    if (!title || counterparty === null || !status) continue;
    const p = raw.probability;
    if (p !== null && p !== undefined && (typeof p !== 'number' || !Number.isFinite(p) || p < 0 || p > 100)) continue;
    const origin = readOrigin(raw.origin);
    seen.add(raw.id);
    items.push({
      id: raw.id,
      source: raw.source,
      direction: raw.direction,
      date: raw.date,
      amount,
      vat,
      title,
      counterparty,
      status,
      probability: typeof p === 'number' ? p : null,
      url: link(app, raw.url),
      ...(origin ? { origin } : {}),
    });
  }
  // The nearest ones, in date order.
  items.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.title.localeCompare(b.title) || a.id.localeCompare(b.id)));
  // A JSP-IT app is kept with its English name (people are shown the name in their own language), another app with the
  // name it gives (as the directory and task endpoints do) or its id.
  const name = appName(app, 'en', cleanText(body.name, 80) || app);
  return { app, name, currency: body.currency, items: items.slice(0, MAX_CASHFLOW_ITEMS), covers: readCovers(body.covers, (url) => link(app, url)) };
}

interface Stored {
  app: string;
  name: string;
  currency: string;
  items: LinkedItem[];
  covers: LinkedCover[] | null;
  fetchedAt: string;
}

/** The last call to an app for a person: when, its state, and for what days and language. */
interface Remembered {
  at: number;
  state: Exclude<LinkedState, 'currency'>;
  /** The app's id from this or an earlier answer. */
  app: string | null;
  key: string;
}

export class SuiteCashflow {
  private readonly db: Db;
  private readonly calls: SuiteCalls;
  readonly urls: string[];
  private readonly publicUrl: string | null;
  private readonly now: () => Date;
  private readonly remembered = new Map<string, Remembered>();
  /** Calls in progress per person, so that parallel requests (two tabs) share them. */
  private readonly pending = new Map<string, Promise<LinkedAnswer>>();

  constructor(deps: { db: Db; calls: SuiteCalls; urls: string[]; publicUrl: string | null; now: () => Date }) {
    this.db = deps.db;
    this.calls = deps.calls;
    this.urls = deps.urls;
    this.publicUrl = deps.publicUrl;
    this.now = deps.now;
    // What apps that are no longer configured gave is not needed.
    const placeholders = this.urls.map(() => '?').join(', ');
    this.db.prepare(`DELETE FROM linked_payments${this.urls.length ? ` WHERE base_url NOT IN (${placeholders})` : ''}`).run(...this.urls);
  }

  private stored(userId: number, base: string): Stored | null {
    const row = this.db.prepare('SELECT app, name, currency, items, covers, fetched_at FROM linked_payments WHERE user_id = ? AND base_url = ?').get(userId, base) as
      | { app: string; name: string; currency: string; items: string; covers: string | null; fetched_at: string }
      | undefined;
    if (!row) return null;
    return {
      app: row.app,
      name: row.name,
      currency: row.currency,
      items: JSON.parse(row.items) as LinkedItem[],
      covers: row.covers === null ? null : (JSON.parse(row.covers) as LinkedCover[]),
      fetchedAt: row.fetched_at,
    };
  }

  private store(userId: number, base: string, answer: CashflowAnswer, at: string): void {
    this.db
      .prepare(
        `INSERT INTO linked_payments (user_id, base_url, app, name, currency, items, covers, fetched_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (user_id, base_url) DO UPDATE SET app = excluded.app, name = excluded.name, currency = excluded.currency,
           items = excluded.items, covers = excluded.covers, fetched_at = excluded.fetched_at`,
      )
      .run(userId, base, answer.app, answer.name, answer.currency, JSON.stringify(answer.items), answer.covers && JSON.stringify(answer.covers), at);
  }

  private drop(userId: number, base: string): void {
    this.db.prepare('DELETE FROM linked_payments WHERE user_id = ? AND base_url = ?').run(userId, base);
  }

  private remember(key: string, value: Remembered): void {
    if (this.remembered.size >= MAX_REMEMBERED) {
      const at = this.now().getTime();
      for (const [k, v] of this.remembered) if (at - v.at >= CASHFLOW_REFRESH_MS || at < v.at) this.remembered.delete(k);
      if (this.remembered.size >= MAX_REMEMBERED) this.remembered.clear();
    }
    this.remembered.set(key, value);
  }

  /**
   * The expected payments of every configured app for the person `userId` (session `sessionToken`), for the days of
   * the plan `settings`. An app is asked when it has not been asked for the person in the last 5 minutes (for the same
   * days and language), or on `refresh` (at most every 10 seconds). Never throws for the other apps.
   */
  get(userId: number, sessionToken: string, lang: Language, settings: SharedSettings, refresh: boolean, log?: Logger): Promise<LinkedAnswer> {
    const running = this.pending.get(String(userId));
    if (running && !refresh) return running;
    const call = this.collect(userId, sessionToken, lang, settings, refresh, log).finally(() => {
      if (this.pending.get(String(userId)) === call) this.pending.delete(String(userId));
    });
    this.pending.set(String(userId), call);
    return call;
  }

  private async collect(userId: number, sessionToken: string, lang: Language, settings: SharedSettings, refresh: boolean, log?: Logger): Promise<LinkedAnswer> {
    const wanted = cashflowRange(settings);
    if (!wanted) return { range: null, signIn: false, sources: [] };
    const asked = askedRange(wanted, settings.openingDate, localIsoDate(this.now()));
    const range = { from: wanted.from, to: asked.to };
    const key = `${lang}:${asked.from}:${asked.to}`;
    const at = this.now().getTime();
    const due = this.urls.filter((base) => {
      const last = this.remembered.get(`${userId}\n${base}`);
      if (!last || last.key !== key || at < last.at) return true;
      return at - last.at >= (refresh ? CASHFLOW_FORCE_MIN_MS : CASHFLOW_REFRESH_MS);
    });
    let signIn = false;
    if (due.length > 0) {
      const accessToken = await this.calls.accessToken(sessionToken, log);
      if (!accessToken) {
        // A session from before the app kept tokens, or a failed refresh: the person signs in again. Not remembered,
        // so that the apps are asked as soon as there is a token.
        signIn = true;
        for (const base of due) {
          const last = this.remembered.get(`${userId}\n${base}`);
          this.remembered.set(`${userId}\n${base}`, { at: 0, state: 'sign_in', app: last?.app ?? null, key: '' });
        }
      } else {
        await Promise.all(due.map((base) => this.ask(userId, base, asked, key, accessToken, lang, log)));
      }
    }

    const seen = new Set<string>();
    const sources: LinkedSource[] = [];
    for (const base of this.urls) {
      const last = this.remembered.get(`${userId}\n${base}`);
      const state = last?.state ?? 'unavailable';
      if (state === 'sign_in') signIn = true;
      const kept = state === 'forbidden' || state === 'unsupported' ? null : this.stored(userId, base);
      const app = kept?.app ?? last?.app ?? null;
      // This app's own answer, or a second address of an app already listed, is not listed.
      if (app === APP_ID || (app !== null && seen.has(app))) continue;
      if (app !== null) seen.add(app);
      const name = app ? appName(app, lang, kept?.name ?? app) : nameForUrl(base, lang);
      const items = kept ? kept.items.flatMap((i) => inForecast(i, range) ?? []) : [];
      const stale = state !== 'ok' && kept !== null;
      if (kept && kept.currency !== settings.currency) {
        sources.push({ app, name, state: 'currency', currency: kept.currency, fetchedAt: kept.fetchedAt, stale, items: [] });
        continue;
      }
      sources.push({ app, name, state, currency: kept?.currency ?? null, fetchedAt: kept?.fetchedAt ?? null, stale, items, ...(kept?.covers ? { covers: kept.covers } : {}) });
    }
    return { range, signIn, sources };
  }

  /** Asks one app and remembers how it answered; keeps a good answer, forgets the kept one on 403, 404 and 405. */
  private async ask(userId: number, base: string, range: { from: string; to: string }, key: string, accessToken: string, lang: Language, log?: Logger): Promise<void> {
    const query = new URLSearchParams(range);
    const res = await this.calls.call(
      `${base}/api/suite/cashflow?${query.toString()}`,
      { method: 'GET', accessToken, lang, timeoutMs: CASHFLOW_TIMEOUT_MS, maxBytes: MAX_ANSWER_BYTES },
      log,
    );
    const id = `${userId}\n${base}`;
    const before = this.remembered.get(id)?.app ?? null;
    const at = this.now();
    if (res.state === 'ok') {
      const parsed = readCashflow(res.body, range, (app, url) => itemLink(url, appOrigins(base, app, this.publicUrl)));
      if (!parsed) {
        log?.warn({ url: base }, 'Business Suite app sent a cashflow answer of the wrong shape');
        this.remember(id, { at: at.getTime(), state: 'unavailable', app: before, key });
        return;
      }
      if (parsed.app !== APP_ID) this.store(userId, base, parsed, at.toISOString());
      this.remember(id, { at: at.getTime(), state: 'ok', app: parsed.app, key });
      return;
    }
    if (res.state === 'forbidden' || res.state === 'unsupported') this.drop(userId, base);
    // After "sign in again" the app is asked at the next request, which may come with a new session.
    this.remember(id, { at: res.state === 'sign_in' ? 0 : at.getTime(), state: res.state, app: before, key });
  }
}
