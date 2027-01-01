// The organisation's cash flow plan in server mode: the records of the backup format (the shared plan settings,
// categories, scenarios, planned payments and actual payments) as JSON documents with a version each.
//
// The web client sends each change as it does to the browser's database: records to write and ids to remove, in one
// transaction, with the version each written record was based on. Every record is checked with the backup restore's
// own validation, and the plan as a whole must stay consistent (references between records, the base plan, the
// limits). A change based on an older version than the stored one is refused (409), so that two people cannot
// overwrite each other's changes unnoticed.
import type { Db } from '../db/database.ts';
import { transaction } from '../db/database.ts';
import { HttpError, roleRank } from '../http.ts';
import type { Role, SessionUser } from '../auth/sessions.ts';
import {
  BASE_SCENARIO_ID,
  BackupError,
  ID_PATTERN,
  LIMITS,
  RECORD_READERS,
  baseScenario,
  createBackup,
  defaultCategories,
  defaultSettings,
  isPlainBase,
  readSettings,
  sharedSettings,
  type Actual,
  type AppData,
  type Category,
  type Language,
  type PlannedItem,
  type Scenario,
  type SharedSettings,
  type SourceLink,
} from '../shared.ts';
import { localDate } from './dates.ts';

export const KINDS = ['categories', 'scenarios', 'items', 'actuals', 'links'] as const;
export type Kind = (typeof KINDS)[number];
export type StoredKind = Kind | 'settings';

/** The id of the single settings record. */
export const SETTINGS_ID = 'default';

/** Changes of the plan are for editors and administrators; replacing all of it is for administrators. */
export const WRITE_ROLE: Role = 'editor';

/** The organisation's plan as the client loads it: the shared settings and every record, each with its version. */
export interface SharedData {
  settings: SharedSettings;
  categories: Category[];
  scenarios: Scenario[];
  items: PlannedItem[];
  actuals: Actual[];
  links: SourceLink[];
}

/** A change of the plan, as the client sends it (validated by the route's schema, not yet by the backup rules). */
export interface ChangeRequest {
  put?: Partial<Record<Kind, unknown[]>>;
  remove?: Partial<Record<Kind, string[]>>;
  settings?: unknown;
  /** The stored version each written record is based on, by "kind:id" ("settings:default"); missing means new. */
  base?: Record<string, number>;
}

interface Row {
  kind: StoredKind;
  id: string;
  data: string;
  version: number;
}

const LIMIT_OF: Record<Kind, number> = { categories: LIMITS.categories, scenarios: LIMITS.scenarios, items: LIMITS.items, actuals: LIMITS.actuals, links: LIMITS.links };

/** A validation error of the shared validation as a 400 answer with the path of the field. */
export function invalid(err: unknown): never {
  if (err instanceof BackupError) {
    const message = err.code === 'tooLarge' ? 'The file is too large' : err.code === 'invalid' ? `Invalid value at ${err.path}` : 'Not a valid backup file';
    throw new HttpError(err.code === 'tooLarge' ? 413 : 400, message, err.code, err.path ? { path: err.path } : {});
  }
  throw err;
}

/** The personal settings stand-ins with which shared settings pass the backup validation. */
const PERSONAL_PLACEHOLDER = { language: 'en', activeScenarioId: BASE_SCENARIO_ID, granularity: 'month' } as const;

/** Validates shared settings as a backup's settings are validated, and drops the personal ones. */
export function readSharedSettings(value: unknown, path = 'settings'): SharedSettings {
  const object = value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  try {
    return sharedSettings(readSettings(object ? { ...object, ...PERSONAL_PLACEHOLDER } : value, path));
  } catch (err) {
    invalid(err);
  }
}

/** The plan in the order the client shows it: the base plan first, then by creation time and id. */
function byCreated<T extends { id: string; createdAt: string }>(a: T, b: T): number {
  return Number(b.id === BASE_SCENARIO_ID) - Number(a.id === BASE_SCENARIO_ID) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

export class RecordStore {
  private readonly db: Db;
  private readonly now: () => Date;

  constructor(db: Db, now: () => Date) {
    this.db = db;
    this.now = now;
  }

  private row(kind: StoredKind, id: string): Row | undefined {
    return this.db.prepare('SELECT kind, id, data, version FROM records WHERE kind = ? AND id = ?').get(kind, id) as Row | undefined;
  }

  private insert(kind: StoredKind, id: string, data: unknown, version: number, userId: number | null, created?: { at: string; by: number | null }): void {
    const ts = this.now().toISOString();
    this.db
      .prepare('INSERT INTO records (kind, id, data, version, created_at, created_by, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(kind, id, JSON.stringify(data), version, created?.at ?? ts, created?.by ?? userId, ts, userId);
  }

  /**
   * Creates the plan for the first person: default settings starting this month, the default categories and the base
   * plan, in that person's language, as a new plan in the browser starts.
   */
  ensureDefaults(language: Language): void {
    if (this.row('settings', SETTINGS_ID) && this.row('scenarios', BASE_SCENARIO_ID)) return;
    transaction(this.db, () => {
      const now = this.now().toISOString();
      if (!this.row('settings', SETTINGS_ID)) {
        this.insert('settings', SETTINGS_ID, sharedSettings(defaultSettings(language, localDate(this.now()), now)), 1, null);
        const anyCategory = this.db.prepare("SELECT 1 FROM records WHERE kind = 'categories' LIMIT 1").get();
        if (!anyCategory) for (const c of defaultCategories(language, now)) this.insert('categories', c.id, c, 1, null);
      }
      if (!this.row('scenarios', BASE_SCENARIO_ID)) this.insert('scenarios', BASE_SCENARIO_ID, baseScenario(language, now), 1, null);
    });
  }

  /** Everything, as the client loads it. */
  load(language: Language): SharedData {
    this.ensureDefaults(language);
    return transaction(this.db, () => readPlan(this.db));
  }

  /** The backup file of the plan. The personal settings are the person's language, the base plan and months. */
  backup(language: Language) {
    const { settings, ...rest } = this.load(language);
    const data: AppData = { settings: { ...settings, language, activeScenarioId: BASE_SCENARIO_ID, granularity: 'month' }, ...rest };
    return createBackup(data, this.now());
  }

  /**
   * Applies a change in one transaction and returns the new version of every written record. Throws 400 for invalid
   * data, 403 for a role that may not change the plan and 409 when someone else has changed a written record in
   * between or the change would break the plan's references (someone else's change, such as a deleted category).
   */
  apply(change: ChangeRequest, user: SessionUser, language: Language): { versions: Record<string, number> } {
    if (roleRank(user.role) < roleRank(WRITE_ROLE)) throw new HttpError(403, 'You do not have permission to do this', 'forbidden');

    // Everything is checked before anything is written.
    const settings = change.settings === undefined ? null : readSharedSettings(change.settings);
    const puts: { kind: Kind; record: Category | Scenario | PlannedItem | Actual | SourceLink }[] = [];
    for (const kind of KINDS) {
      (change.put?.[kind] ?? []).forEach((value, i) => {
        let record: Category | Scenario | PlannedItem | Actual | SourceLink;
        try {
          record = RECORD_READERS[kind](value, `${kind}[${i}]`);
        } catch (err) {
          invalid(err);
        }
        if (kind === 'scenarios' && record.id === BASE_SCENARIO_ID && !isPlainBase(record as Scenario)) {
          throw new HttpError(400, `Invalid value at ${kind}[${i}]`, 'invalid', { path: `${kind}[${i}]` });
        }
        puts.push({ kind, record });
      });
    }
    for (const kind of KINDS) {
      (change.remove?.[kind] ?? []).forEach((id, i) => {
        if (!ID_PATTERN.test(id)) throw new HttpError(400, `Invalid value at remove.${kind}[${i}]`, 'invalid', { path: `remove.${kind}[${i}]` });
        if (kind === 'scenarios' && id === BASE_SCENARIO_ID) throw new HttpError(400, 'The base plan cannot be deleted', 'invalid', { path: `remove.${kind}[${i}]` });
      });
    }
    const base = change.base ?? {};
    const ts = this.now().toISOString();
    this.ensureDefaults(language);

    return transaction(this.db, () => {
      const versions: Record<string, number> = {};
      // Every written record must still be the version the change was based on (none: a new record).
      const before = new Map<string, number>();
      const check = (kind: StoredKind, id: string) => {
        const key = `${kind}:${id}`;
        const stored = this.row(kind, id)?.version ?? 0;
        if (stored !== (base[key] ?? 0)) throw new HttpError(409, 'Someone else has changed this', 'conflict', { key });
        before.set(key, stored);
      };
      for (const { kind, record } of puts) check(kind, record.id);
      if (settings) check('settings', SETTINGS_ID);

      const remove = this.db.prepare('DELETE FROM records WHERE kind = ? AND id = ?');
      // Removals first: a change may remove records and write new ones in their place.
      for (const kind of KINDS) for (const id of change.remove?.[kind] ?? []) remove.run(kind, id);

      const write = (kind: StoredKind, id: string, record: object) => {
        const key = `${kind}:${id}`;
        const current = this.row(kind, id);
        const version = Math.max(current?.version ?? 0, before.get(key) ?? 0) + 1;
        const data = JSON.stringify({ ...record, version });
        if (current) {
          // Settings that the demo data filled in become the organisation's own once someone changes them; demo
          // records of the other kinds stay demo data.
          const own = kind === 'settings' ? ', demo = 0, demo_original = NULL' : '';
          this.db.prepare(`UPDATE records SET data = ?, version = ?, updated_at = ?, updated_by = ?${own} WHERE kind = ? AND id = ?`).run(data, version, ts, user.id, kind, id);
        } else {
          this.db
            .prepare('INSERT INTO records (kind, id, data, version, created_at, created_by, updated_at, updated_by) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
            .run(kind, id, data, version, ts, user.id, ts, user.id);
        }
        versions[key] = version;
      };
      for (const { kind, record } of puts) write(kind, record.id, record);
      if (settings) write('settings', SETTINGS_ID, settings);

      const touched = new Set<Kind>([...puts.map((p) => p.kind), ...KINDS.filter((k) => (change.remove?.[k]?.length ?? 0) > 0)]);
      checkPlan(this.db, touched);
      return { versions };
    });
  }

  /**
   * Replaces the whole plan with validated backup data, in one transaction (restoring a backup, the example company
   * or deleting everything). Records that existed before keep their creation time and get a higher version, so that a
   * stale copy in someone's browser cannot overwrite them. The suite's example data, if any, is replaced as well.
   */
  replaceAll(data: AppData, user: SessionUser): void {
    transaction(this.db, () => {
      const old = new Map(
        (this.db.prepare('SELECT kind, id, version, created_at, created_by FROM records').all() as {
          kind: StoredKind;
          id: string;
          version: number;
          created_at: string;
          created_by: number | null;
        }[]).map((r) => [`${r.kind}:${r.id}`, r]),
      );
      this.db.prepare('DELETE FROM records').run();
      // The example data goes with the plan it was part of; its people never signed in.
      this.db.prepare('DELETE FROM users WHERE demo = 1').run();
      const put = (kind: StoredKind, id: string, value: object) => {
        const before = old.get(`${kind}:${id}`);
        const version = (before?.version ?? 0) + 1;
        this.insert(kind, id, { ...value, version }, version, user.id, before ? { at: before.created_at, by: before.created_by } : undefined);
      };
      put('settings', SETTINGS_ID, sharedSettings(data.settings));
      for (const kind of KINDS) for (const record of data[kind]) put(kind, record.id, record);
    });
  }
}

/** The stored plan, in the order the client shows it. */
export function readPlan(db: Db): SharedData {
  const rows = (kind: Kind) => (db.prepare('SELECT data FROM records WHERE kind = ?').all(kind) as { data: string }[]).map((r) => JSON.parse(r.data));
  const settings = db.prepare('SELECT data FROM records WHERE kind = ? AND id = ?').get('settings', SETTINGS_ID) as { data: string } | undefined;
  if (!settings) throw new Error('The plan settings are missing');
  return {
    settings: JSON.parse(settings.data) as SharedSettings,
    categories: (rows('categories') as Category[]).sort(byCreated),
    scenarios: (rows('scenarios') as Scenario[]).sort(byCreated),
    items: (rows('items') as PlannedItem[]).sort(byCreated),
    actuals: (rows('actuals') as Actual[]).sort(byCreated),
    links: (rows('links') as SourceLink[]).sort(byCreated),
  };
}

const conflict = (reason: string): never => {
  throw new HttpError(409, 'Someone else has changed the plan', 'conflict', { reason });
};

/**
 * Checks that the plan is still whole after a change of the given kinds: every reference points to a stored record
 * (the category of a payment, the scenario of an item, the items a scenario leaves out), the base plan is there and
 * no kind is over its limit. A broken reference means that the change was based on an older plan.
 */
export function checkPlan(db: Db, touched: ReadonlySet<Kind>): void {
  const any = (sql: string, ...params: string[]) => db.prepare(`${sql} LIMIT 1`).get(...params) !== undefined;
  if (touched.has('items') || touched.has('actuals') || touched.has('categories')) {
    if (
      any(`SELECT 1 FROM records r WHERE r.kind IN ('items', 'actuals') AND json_extract(r.data, '$.categoryId') IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM records c WHERE c.kind = 'categories' AND c.id = json_extract(r.data, '$.categoryId'))`)
    ) {
      conflict('category');
    }
  }
  if (touched.has('items') || touched.has('scenarios')) {
    if (
      any(`SELECT 1 FROM records r WHERE r.kind = 'items' AND json_extract(r.data, '$.scenarioId') IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM records s WHERE s.kind = 'scenarios' AND s.id = json_extract(r.data, '$.scenarioId'))`)
    ) {
      conflict('scenario');
    }
    if (
      any(`SELECT 1 FROM records s, json_each(s.data, '$.excludedItemIds') e WHERE s.kind = 'scenarios'
             AND NOT EXISTS (SELECT 1 FROM records i WHERE i.kind = 'items' AND i.id = e.value)`)
    ) {
      conflict('item');
    }
    if (!any("SELECT 1 FROM records WHERE kind = 'scenarios' AND id = ?", BASE_SCENARIO_ID)) conflict('base');
  }
  // One set of choices per record of another app: two people choosing for the same record at once is a conflict.
  if (touched.has('links')) {
    if (
      any(`SELECT 1 FROM records WHERE kind = 'links'
             GROUP BY json_extract(data, '$.app'), json_extract(data, '$.source') HAVING COUNT(*) > 1`)
    ) {
      conflict('link');
    }
  }
  // A payment of another app is in the plan once: two people recording the same one at once is a conflict.
  if (touched.has('actuals')) {
    if (
      any(`SELECT 1 FROM records WHERE kind = 'actuals' AND json_extract(data, '$.payment.id') IS NOT NULL
             GROUP BY json_extract(data, '$.payment.app'), json_extract(data, '$.payment.id') HAVING COUNT(*) > 1`)
    ) {
      conflict('payment');
    }
  }
  for (const kind of touched) {
    const { n } = db.prepare('SELECT COUNT(*) AS n FROM records WHERE kind = ?').get(kind) as { n: number };
    if (n > LIMIT_OF[kind]) throw new HttpError(400, `At most ${LIMIT_OF[kind]} ${kind} can be stored`, 'limit', { kind });
  }
}
