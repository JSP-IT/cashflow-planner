// Storage on the server, in server mode. It has the methods of the browser database (db.ts), so the application state
// works the same on top of either. The plan is shared by the organisation; the personal settings (the language, the
// scenario in use and the periods of the forecast) stay in this browser.
//
// Every record has a version. A change sends the versions its records were based on, and the server refuses the whole
// change (409) when someone else has changed one of them in between, or when the change would break the plan (for
// example a payment in a category someone else has deleted). The application then loads the plan again.

import { BASE_SCENARIO_ID, GRANULARITIES, LANGUAGES, type AppData, type Granularity, type Language, type PersonalSettings, type Settings } from '../domain/types';
import { personalSettings, sharedSettings } from '../domain/defaults';
import { createBackup } from '../io/backup';
import { RECORD_KINDS, type Change, type DataStorage } from './db';

/** Header every state-changing request carries; the server refuses writes without it (CSRF protection). */
const CSRF = { 'X-Requested-With': 'cashflow-planner' };

/** The personal settings of server mode in this browser. */
export const PREFS_KEY = 'cashflow-planner.prefs';

/** The key of the plan settings in the versions the server checks. */
const SETTINGS_KEY = 'settings:default';

/** A request that the server refused or that did not reach it (status 0). */
export class RemoteError extends Error {
  readonly status: number;
  readonly code: string;
  readonly body: Record<string, unknown>;

  constructor(status: number, code: string, message: string, body: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.body = body;
  }

  /** Worth trying again later: the server could not be reached or had a temporary problem. */
  get retryable(): boolean {
    return this.status === 0 || this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

/** Someone else has changed the plan in between: the change was not stored. */
export class ConflictError extends RemoteError {
  constructor(body: Record<string, unknown> = {}) {
    super(409, 'conflict', 'Someone else has changed the plan', body);
  }
}

/** What the server returns for GET /api/data: the shared plan; every record carries its stored version. */
type SharedPlan = Omit<AppData, 'settings' | 'links'> & { settings: Omit<Settings, keyof PersonalSettings>; links?: AppData['links'] };

/** A JSON request to the app's own server. */
export async function api<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json', ...CSRF };
  let text: string | undefined;
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    text = typeof body === 'string' ? body : JSON.stringify(body);
  }
  let res: Response;
  try {
    // keepalive lets a small change finish when the page is being closed.
    res = await fetch(path, { method, headers, body: text, credentials: 'same-origin', cache: 'no-store', keepalive: (text?.length ?? 0) < 60_000 });
  } catch {
    throw new RemoteError(0, 'network', 'The server cannot be reached');
  }
  if (res.status === 204) return undefined as T;
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    const code = typeof data.error === 'string' ? data.error : 'error';
    if (res.status === 409 && code === 'conflict') throw new ConflictError(data);
    throw new RemoteError(res.status, code, typeof data.message === 'string' ? data.message : res.statusText, data);
  }
  return data as T;
}

/** JSON with the keys of every object sorted, to compare values whatever order their keys were written in. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v,
  );

/** The shared settings without their version and time of change, to see whether a change touches them at all. */
const sharedContent = (settings: Settings): string => {
  const { version: _version, updatedAt: _updatedAt, ...rest } = sharedSettings(settings);
  return canonical(rest);
};

function savedPrefs(): Partial<PersonalSettings> {
  try {
    const value = JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as Record<string, unknown>;
    const prefs: Partial<PersonalSettings> = {};
    if (LANGUAGES.includes(value.language as Language)) prefs.language = value.language as Language;
    if (typeof value.activeScenarioId === 'string') prefs.activeScenarioId = value.activeScenarioId;
    if (GRANULARITIES.includes(value.granularity as Granularity)) prefs.granularity = value.granularity as Granularity;
    return prefs;
  } catch {
    return {};
  }
}

/** The language the person has chosen in this browser, or null. */
export const savedLanguage = (): Language | null => savedPrefs().language ?? null;

/** Saves the person's language in this browser; the other personal settings stay. */
export const saveLanguage = (language: Language): void => savePrefs({ ...savedPrefs(), language });

function savePrefs(prefs: Partial<PersonalSettings>): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Storage may be unavailable (private browsing); the settings then last until the page is closed.
  }
}

export class RemoteDatabase implements DataStorage {
  readonly shared = true;
  /** The stored version of every record, by "kind:id", as the server last told. */
  private versions = new Map<string, number>();
  /** The shared settings as last stored on the server, to tell a personal change from a shared one. */
  private storedSettings = '';
  private prefs: PersonalSettings;

  /** `language` is used until the person chooses one in this browser. */
  constructor(language: Language) {
    this.prefs = { language, activeScenarioId: BASE_SCENARIO_ID, granularity: 'month', ...savedPrefs() };
  }

  private receive(plan: SharedPlan): AppData {
    this.versions = new Map([[SETTINGS_KEY, plan.settings.version]]);
    // A server before 0.5.0 has no links.
    const links = plan.links ?? [];
    const lists = { ...plan, links };
    for (const kind of RECORD_KINDS) for (const r of lists[kind]) this.versions.set(`${kind}:${r.id}`, r.version);
    // The scenario in use may have been deleted by someone else.
    if (!plan.scenarios.some((s) => s.id === this.prefs.activeScenarioId)) this.prefs = { ...this.prefs, activeScenarioId: BASE_SCENARIO_ID };
    const settings: Settings = { ...plan.settings, ...this.prefs };
    this.storedSettings = sharedContent(settings);
    return { settings, categories: plan.categories, scenarios: plan.scenarios, items: plan.items, actuals: plan.actuals, links };
  }

  /** The server always has a plan: it creates a new one for the first person. */
  async load(): Promise<AppData> {
    return this.receive(await api<SharedPlan>('GET', '/api/data'));
  }

  /**
   * Sends a change to the server, in one transaction. The personal settings are kept in this browser, and the shared
   * settings go to the server only when they have changed.
   */
  async apply(change: Change): Promise<void> {
    const body: { put?: Record<string, unknown[]>; remove?: Record<string, string[]>; settings?: object; base: Record<string, number> } = { base: {} };
    if (change.settings) {
      this.prefs = personalSettings(change.settings);
      savePrefs(this.prefs);
      if (sharedContent(change.settings) !== this.storedSettings) {
        body.settings = sharedSettings(change.settings);
        body.base[SETTINGS_KEY] = this.versions.get(SETTINGS_KEY) ?? 0;
      }
    }
    for (const kind of RECORD_KINDS) {
      const put = change.put?.[kind] ?? [];
      const remove = change.remove?.[kind] ?? [];
      if (put.length) {
        (body.put ??= {})[kind] = put;
        for (const r of put) {
          const version = this.versions.get(`${kind}:${r.id}`);
          if (version !== undefined) body.base[`${kind}:${r.id}`] = version;
        }
      }
      if (remove.length) (body.remove ??= {})[kind] = remove;
    }
    if (!body.put && !body.remove && !body.settings) return;

    const { versions } = await api<{ versions: Record<string, number> }>('POST', '/api/changes', body);
    for (const kind of RECORD_KINDS) for (const id of change.remove?.[kind] ?? []) this.versions.delete(`${kind}:${id}`);
    for (const [key, version] of Object.entries(versions)) this.versions.set(key, version);
    if (body.settings && change.settings) this.storedSettings = sharedContent(change.settings);
  }

  /** Replaces the whole plan on the server (administrators), in one transaction, and returns what it stored. */
  async replaceAll(data: AppData): Promise<AppData> {
    // The language stays the person's own, whatever the backup file says.
    this.prefs = { ...personalSettings(data.settings), language: this.prefs.language };
    savePrefs(this.prefs);
    return this.receive(await api<SharedPlan>('POST', '/api/backup', JSON.stringify(createBackup(data))));
  }
}
