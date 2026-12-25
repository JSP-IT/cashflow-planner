// Calls from this app's server to the JSP-IT Business Suite dashboard and to the other apps of the suite, with the
// signed-in person's own access token (integration contract version 1, "Calls between apps"). They accept the token
// because the provider puts every client the person has a role in into its audience. No service accounts and no
// secrets shared between apps.
import * as client from 'openid-client';
import type { Db } from '../db/database.ts';
import { OidcUnavailableError, type OidcClient } from '../auth/oidc.ts';
import { sessionProviderTokens, setSessionProviderTokens } from '../auth/sessions.ts';
import type { Language } from '../shared.ts';

/**
 * How the dashboard answered: `ok`; `sign_in` for 401; `forbidden` for 403; `unsupported` for 404 or 405 (that
 * version does not have the endpoint); `unavailable` for anything else, a network error, a timeout or an answer that
 * is not JSON.
 */
export type CallState = 'ok' | 'sign_in' | 'forbidden' | 'unsupported' | 'unavailable';

export interface CallResult {
  state: CallState;
  /** HTTP status of the answer, 0 without one. */
  status: number;
  /** The parsed JSON body of a 2xx answer other than 204. */
  body?: unknown;
}

/** Refresh the access token when it expires within this many milliseconds. */
export const REFRESH_MARGIN_MS = 30_000;
/** Answers larger than this are not read, unless the call allows more. */
const MAX_ANSWER_BYTES = 1_000_000;

export interface Logger {
  info(obj: object, msg: string): void;
  warn(obj: object, msg: string): void;
}

/** True for an absolute http(s) URL; other values from the dashboard are never linked or followed. */
export function isHttpUrl(value: unknown, max = 2000): value is string {
  if (typeof value !== 'string' || value.length > max) return false;
  try {
    const u = new URL(value);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

/** The display names of the JSP-IT apps, by id. */
export const SUITE_APP_NAMES: Record<string, string> = {
  'business-checklists': 'Business Checklists',
  'meeting-minutes': 'Meeting Minutes',
  'office-booking': 'Office Booking',
  'contract-reminder': 'Contract Reminder',
  'document-expiry-tracker': 'Document Expiry Tracker',
  'employee-onboarding': 'Employee Onboarding',
  'quotation-calculator': 'Quotation Calculator',
  'price-list-builder': 'Price List Builder',
  'business-calendar': 'Business Calendar',
  'equipment-checkout': 'Equipment Checkout',
  'handover-log': 'Handover Log',
  'cashflow-planner': 'Cashflow Planner',
  'staff-manager': 'JSP-StaffManager',
  timesheet: 'JSP-Timesheet',
};

/**
 * The host name of each app in the suite (integration contract, "Host names"): `contracts.SUITE_DOMAIN` in the browser,
 * and `contracts` inside the Compose network.
 */
export const SUITE_HOSTS: Record<string, string> = {
  'quotation-calculator': 'quotes',
  'business-checklists': 'checklists',
  'meeting-minutes': 'meetings',
  'office-booking': 'booking',
  'contract-reminder': 'contracts',
  'document-expiry-tracker': 'documents',
  'employee-onboarding': 'onboarding',
  'business-calendar': 'calendar',
  'price-list-builder': 'pricelists',
  'equipment-checkout': 'equipment',
  'handover-log': 'handovers',
  'cashflow-planner': 'cashflow',
  'staff-manager': 'staff',
  timesheet: 'timesheet',
};

/** The name shown for an app id: the JSP-IT app's name, else the id itself. */
export function appName(app: string): string {
  return SUITE_APP_NAMES[app] ?? app;
}

/**
 * A name for a configured app before (or without) its answer: the JSP-IT app its host name names (the app's id, or its
 * host name in the suite such as `contracts`), else the host.
 */
export function nameForUrl(baseUrl: string): string {
  const host = new URL(baseUrl).hostname;
  const id =
    Object.keys(SUITE_APP_NAMES).find((k) => host === k || host.startsWith(`${k}.`) || host.startsWith(`${k}-`)) ??
    Object.keys(SUITE_HOSTS).find((k) => host === SUITE_HOSTS[k] || host.startsWith(`${SUITE_HOSTS[k]}.`));
  return id ? SUITE_APP_NAMES[id]! : host;
}

/**
 * The addresses an app's links may point to: its internal address and, for a JSP-IT app, its host name in the suite
 * next to this app's public address (contracts.example.com next to cashflow.example.com).
 */
export function appOrigins(base: string, app: string, publicUrl: string | null): string[] {
  const origins = [new URL(base).origin];
  const host = SUITE_HOSTS[app];
  if (host && publicUrl) {
    const own = new URL(publicUrl);
    const dot = own.hostname.indexOf('.');
    if (dot > 0) origins.push(new URL(`${own.protocol}//${host}.${own.hostname.slice(dot + 1)}${own.port ? `:${own.port}` : ''}`).origin);
  }
  return origins;
}

/** An http(s) link under one of `origins`, without a user name, or null. */
export function itemLink(value: unknown, origins: string[], max = 2000): string | null {
  if (!isHttpUrl(value, max)) return null;
  const url = new URL(value);
  if (url.username || url.password || !origins.includes(url.origin) || url.href.length > max) return null;
  return url.href;
}

/** Discards the body of an answer that is not used, so the connection can be reused. */
async function drain(res: Response, result: CallResult): Promise<CallResult> {
  await res.body?.cancel().catch(() => undefined);
  return result;
}

export class SuiteCalls {
  private readonly db: Db;
  private readonly oidc: OidcClient;
  private readonly now: () => Date;
  private readonly fetch: typeof fetch;
  /** Refreshes in progress per session, so that parallel calls never use one refresh token twice. */
  private readonly refreshing = new Map<string, Promise<string | null>>();

  constructor(deps: { db: Db; oidc: OidcClient; now: () => Date; fetch?: typeof fetch }) {
    this.db = deps.db;
    this.oidc = deps.oidc;
    this.now = deps.now;
    this.fetch = deps.fetch ?? globalThis.fetch;
  }

  /**
   * The person's access token for the session `sessionToken`, refreshed first when it expires within 30 seconds.
   * Null when there is none: the session has no tokens (a session from before the app kept them) or the refresh failed.
   */
  accessToken(sessionToken: string, log?: Logger): Promise<string | null> {
    // Everything up to registering the refresh runs synchronously, so a parallel call always finds it.
    const running = this.refreshing.get(sessionToken);
    if (running) return running;
    const tokens = sessionProviderTokens(this.db, sessionToken);
    if (!tokens) return Promise.resolve(null);
    if (tokens.expiresAt - this.now().getTime() > REFRESH_MARGIN_MS) return Promise.resolve(tokens.accessToken);
    const refresh = this.refresh(sessionToken, tokens.refreshToken, log).finally(() => this.refreshing.delete(sessionToken));
    this.refreshing.set(sessionToken, refresh);
    return refresh;
  }

  private async refresh(sessionToken: string, refreshToken: string, log?: Logger): Promise<string | null> {
    if (!refreshToken) {
      setSessionProviderTokens(this.db, sessionToken, null);
      return null;
    }
    try {
      const tokens = await this.oidc.refresh(refreshToken, this.now().getTime());
      setSessionProviderTokens(this.db, sessionToken, tokens);
      return tokens.accessToken;
    } catch (err) {
      // The provider refused the refresh token (expired, revoked or used): forget the tokens. Other failures (the
      // provider not reachable) keep them for the next try. Only the error's kind is logged, never a token.
      const refused = err instanceof client.ResponseBodyError;
      if (refused) setSessionProviderTokens(this.db, sessionToken, null);
      log?.info({ reason: refused ? err.error : err instanceof OidcUnavailableError ? 'provider_unreachable' : 'refresh_failed' }, 'single sign-on token refresh failed');
      return null;
    }
  }

  /** Calls the dashboard with the person's access token. Never throws; no redirects followed. */
  async call(
    url: string,
    opts: { method: 'GET' | 'POST'; accessToken: string; lang: Language; timeoutMs: number; maxBytes?: number },
    log?: Logger,
  ): Promise<CallResult> {
    const maxBytes = opts.maxBytes ?? MAX_ANSWER_BYTES;
    let res: Response;
    try {
      res = await this.fetch(url, {
        method: opts.method,
        headers: { Accept: 'application/json', 'Accept-Language': opts.lang, Authorization: `Bearer ${opts.accessToken}` },
        redirect: 'error',
        signal: AbortSignal.timeout(opts.timeoutMs),
      });
    } catch (err) {
      log?.warn({ url, reason: err instanceof Error ? err.name : 'error' }, 'JSP-IT Business Suite dashboard not reachable');
      return { state: 'unavailable', status: 0 };
    }
    const status = res.status;
    if (status === 401) return drain(res, { state: 'sign_in', status });
    if (status === 403) return drain(res, { state: 'forbidden', status });
    if (status === 404 || status === 405) return drain(res, { state: 'unsupported', status });
    if (status < 200 || status > 299) {
      log?.warn({ url, status }, 'JSP-IT Business Suite dashboard answered with an error');
      return drain(res, { state: 'unavailable', status });
    }
    // No content (a dismissal): fine, and nothing to read. Callers that need a body check its shape.
    if (status === 204) return drain(res, { state: 'ok', status });
    try {
      const length = Number(res.headers.get('content-length') ?? '0');
      if (length > maxBytes) return drain(res, { state: 'unavailable', status });
      const text = await res.text();
      if (text.length > maxBytes) return { state: 'unavailable', status };
      return { state: 'ok', status, body: JSON.parse(text) as unknown };
    } catch {
      log?.warn({ url, status }, 'JSP-IT Business Suite dashboard sent an answer that is not JSON');
      return { state: 'unavailable', status };
    }
  }
}
