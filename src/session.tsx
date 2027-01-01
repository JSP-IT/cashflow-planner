// Who is using the application and what they may do. In local mode there is no sign-in and the person may do
// everything. In server mode people sign in through single sign-on, and their role decides: viewers read the plan,
// editors also change it, and administrators also replace all of it (restoring a backup, the example company or
// deleting everything).

import { createContext, useContext } from 'react';
import { api, RemoteError } from './storage/remote';

export type Role = 'viewer' | 'editor' | 'admin';

export interface User {
  name: string;
  email: string;
  role: Role;
}

/** The server's answer to GET /api/auth/status. */
export interface AuthStatus {
  user: User | null;
  sso: { providerName: string | null };
  suiteUrl: string | null;
  /** The suite bar (notification bell and messages) may be shown: ask /api/suite-bar. Missing from older servers. */
  suiteBar?: boolean;
  /** Other apps' expected payments may be shown (SUITE_CASHFLOW_URLS): ask /api/linked-payments. Missing from older servers. */
  linkedPayments?: boolean;
  /** Payments recorded in Invoicing may be offered (SUITE_RECORDED_PAYMENTS_URL): ask /api/received-payments. Missing from older servers. */
  receivedPayments?: boolean;
  /** Go to single sign-on without asking: not right after sign-out, and at most once a minute (loop guard). */
  ssoAuto: boolean;
  signedOut: boolean;
  /** The language chosen in the suite, once after a sign-in that named it. */
  language?: string;
}

/** The answer to GET /api/config in server mode. */
export interface ServerConfig {
  mode: 'server';
  providerName?: string;
  suiteUrl?: string;
}

export interface Access {
  mode: 'local' | 'server';
  user: User | null;
  /** Add, change and delete payments, scenarios and categories, import them, and change the plan settings. */
  canEdit: boolean;
  /** Replace the whole plan: restore a backup, load the example company, delete everything. */
  canAdmin: boolean;
  suiteUrl: string | null;
  /** Ask the server for the suite bar (server mode with SUITE_URL). */
  suiteBar: boolean;
  /** Show the other apps' expected payments in the forecast (server mode with SUITE_CASHFLOW_URLS). */
  linkedPayments: boolean;
  /** Offer the payments recorded in Invoicing as actual payments (server mode, and the person may change the plan). */
  receivedPayments: boolean;
}

export const LOCAL_ACCESS: Access = { mode: 'local', user: null, canEdit: true, canAdmin: true, suiteUrl: null, suiteBar: false, linkedPayments: false, receivedPayments: false };

export function serverAccess(status: AuthStatus): Access {
  const role = status.user?.role;
  return {
    mode: 'server',
    user: status.user,
    canEdit: role === 'editor' || role === 'admin',
    canAdmin: role === 'admin',
    suiteUrl: status.suiteUrl,
    suiteBar: Boolean(status.suiteUrl && status.suiteBar && status.user),
    linkedPayments: Boolean(status.linkedPayments && status.user),
    receivedPayments: Boolean(status.receivedPayments && (role === 'editor' || role === 'admin')),
  };
}

const AccessContext = createContext<Access>(LOCAL_ACCESS);
export const AccessProvider = AccessContext.Provider;

export function useAccess(): Access {
  return useContext(AccessContext);
}

/** Remembered in this browser once the app has found its server, so that a lost connection is not taken for local mode. */
export const SERVER_MODE_KEY = 'cashflow-planner.server';

function remembered(): boolean {
  try {
    return localStorage.getItem(SERVER_MODE_KEY) === '1';
  } catch {
    return false;
  }
}

function remember(server: boolean): void {
  try {
    if (server) localStorage.setItem(SERVER_MODE_KEY, '1');
    else localStorage.removeItem(SERVER_MODE_KEY);
  } catch {
    // Storage may be unavailable (private browsing).
  }
}

/**
 * Where the page asks for its mode, relative to the page. The server answers it in both modes. The build has a file
 * of its own there that says local mode, so a plain static host answers too, also from a sub-folder, and the browser
 * logs no failed request.
 */
export const CONFIG_URL = './api/config';

/**
 * Asks the app's own server whether it runs in server mode. A static web server answers with the build's file, 404 or
 * an HTML page: local mode (null). When the request does not reach any server, the page runs offline from the browser's cache: that is
 * local mode too, unless this browser has used the app in server mode, when the server is just not reachable (the
 * application must not start an empty plan in the browser then), which throws a RemoteError.
 */
export async function detectServerMode(): Promise<ServerConfig | null> {
  let res: Response;
  try {
    res = await fetch(CONFIG_URL, { headers: { Accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store' });
  } catch {
    if (remembered()) throw new RemoteError(0, 'network', 'The server cannot be reached');
    return null;
  }
  if (res.status >= 500 && remembered()) throw new RemoteError(res.status, 'unavailable', 'The server is not available');
  let body: unknown = null;
  if (res.ok) body = await res.json().catch(() => null);
  const server = body && typeof body === 'object' && (body as { mode?: unknown }).mode === 'server' ? (body as ServerConfig) : null;
  remember(server !== null);
  return server;
}

export function authStatus(): Promise<AuthStatus> {
  return api<AuthStatus>('GET', '/api/auth/status');
}

/** The address that signs in and comes back to the page the person is on. */
export function signInUrl(): string {
  const { pathname, search, hash } = window.location;
  return `/auth/oidc/login?next=${encodeURIComponent(`${pathname}${search}${hash}` || '/')}`;
}

/** Ends the session. Returns the provider's sign-out address, where the browser goes next, if there is one. */
export async function signOut(): Promise<string | null> {
  const res = await api<{ ok: boolean; logoutUrl?: string }>('POST', '/api/auth/logout').catch(() => null);
  return res?.logoutUrl ?? null;
}

/** Full-page navigation, e.g. to the single sign-on provider. An object of its own so that tests can replace it. */
export const browser = {
  assign(url: string): void {
    window.location.assign(url);
  },
};
