// Calls from this app's server to the JSP-IT Business Suite dashboard, with the signed-in person's own access token
// (integration contract version 1, "Calls between apps"). The dashboard accepts the token because the provider puts
// every client the person has a role in into its audience. No service accounts and no secrets shared between apps.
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
/** Answers larger than this are not read. */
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
  async call(url: string, opts: { method: 'GET' | 'POST'; accessToken: string; lang: Language; timeoutMs: number }, log?: Logger): Promise<CallResult> {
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
      if (length > MAX_ANSWER_BYTES) return drain(res, { state: 'unavailable', status });
      const text = await res.text();
      if (text.length > MAX_ANSWER_BYTES) return { state: 'unavailable', status };
      return { state: 'ok', status, body: JSON.parse(text) as unknown };
    } catch {
      log?.warn({ url, status }, 'JSP-IT Business Suite dashboard sent an answer that is not JSON');
      return { state: 'unavailable', status };
    }
  }
}
