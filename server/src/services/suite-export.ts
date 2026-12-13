// Moving the organisation's cash flow plan to another JSP-IT Business Suite installation: the export document of GET
// /api/suite/export and its import with POST /api/suite/import (integration contract version 1).
//
// `data` is the backup format (src/io/backup.ts) without the personal settings (language, scenario in use and periods),
// and every record carries the users who created and last changed it (`createdBy`, `updatedBy`) as refs into `users`.
// The import validates it with the backup restore's own readBackup. Records keep their ids, versions, times and order.
import type { Db } from '../db/database.ts';
import { transaction } from '../db/database.ts';
import { APP_ID, APP_VERSION } from '../config.ts';
import {
  BACKUP_FORMAT,
  BACKUP_VERSION,
  BASE_SCENARIO_ID,
  BackupError,
  readBackup,
  sharedSettings,
  type Actual,
  type AppData,
  type Category,
  type PlannedItem,
  type Scenario,
  type SharedSettings,
  type SourceLink,
} from '../shared.ts';
import { removeDemo } from './demo.ts';
import { KINDS, SETTINGS_ID, type Kind } from './records.ts';

export const EXPORT_FORMAT = `${APP_ID}-suite-export`;
export const EXPORT_FORMAT_VERSION = 1;

/** A person in the export document. The email address is the identity across installations. */
export interface ExportUser {
  ref: string;
  email: string;
  name: string;
  active: boolean;
  /** Per-person settings: the app keeps none on the server (they stay in each person's browser). */
  prefs: Record<string, never>;
}

type Ref = string | null;
type WithRefs<T> = T & { createdBy: Ref; updatedBy: Ref };

export interface ExportData {
  format: typeof BACKUP_FORMAT;
  formatVersion: number;
  version: number;
  settings: WithRefs<SharedSettings>;
  categories: WithRefs<Category>[];
  scenarios: WithRefs<Scenario>[];
  items: WithRefs<PlannedItem>[];
  actuals: WithRefs<Actual>[];
  /** The plan's choices for records of other apps (since 0.5.0; an older document has none). */
  links: WithRefs<SourceLink>[];
}

/** The number of exported records of each kind; the plan settings are always one. */
export type Counts = Record<Kind, number>;

export interface ExportDocument {
  contract: 1;
  app: typeof APP_ID;
  format: typeof EXPORT_FORMAT;
  formatVersion: number;
  appVersion: string;
  exportedAt: string;
  users: ExportUser[];
  data: ExportData;
  counts: Counts;
}

interface RecordRow {
  kind: 'settings' | Kind;
  id: string;
  data: string;
  demo: number;
  demo_original: string | null;
  created_by: number | null;
  updated_by: number | null;
}

const refOf = (id: number) => `u${id}`;

/**
 * The export document: the organisation's own plan as it would be after DELETE /api/suite/demo (removeDemo), without
 * changing anything. Settings that the demo filled in are exported as they were before it; demo categories and
 * scenarios that own payments use are exported as own, and own scenarios leave out no demo payments. Demo people are
 * left out. Deterministic apart from exportedAt: the records are in the order they were stored. `ensureDefaults`
 * creates the settings, the default categories and the base plan first, as opening the app would.
 */
export function exportDocument(db: Db, now: Date, ensureDefaults: () => void): ExportDocument {
  ensureDefaults();
  return transaction(db, () => {
    const rows = db
      .prepare('SELECT kind, id, data, demo, demo_original, created_by, updated_by FROM records ORDER BY rowid')
      .all() as unknown as RecordRow[];
    const users = db.prepare('SELECT id, email, name, disabled FROM users WHERE demo = 0 ORDER BY id').all() as {
      id: number;
      email: string;
      name: string;
      disabled: number;
    }[];
    const known = new Set(users.map((u) => u.id));
    const refs = (row: RecordRow) => ({
      createdBy: row.created_by !== null && known.has(row.created_by) ? refOf(row.created_by) : null,
      updatedBy: row.updated_by !== null && known.has(row.updated_by) ? refOf(row.updated_by) : null,
    });

    // What removing the demo data would keep: own records, and demo categories and scenarios that own payments use.
    const ownRows = rows.filter((r) => r.kind !== 'settings' && !r.demo);
    const parsed = new Map(rows.map((r) => [`${r.kind}:${r.id}`, JSON.parse(r.data) as Record<string, unknown>]));
    const used = (field: 'categoryId' | 'scenarioId', kinds: Kind[]) =>
      new Set(ownRows.filter((r) => kinds.includes(r.kind as Kind)).map((r) => parsed.get(`${r.kind}:${r.id}`)![field] as string | null));
    const usedCategories = used('categoryId', ['items', 'actuals']);
    const usedScenarios = used('scenarioId', ['items']);
    const kept = (r: RecordRow) =>
      !r.demo || (r.kind === 'categories' && usedCategories.has(r.id)) || (r.kind === 'scenarios' && usedScenarios.has(r.id));
    const demoItems = new Set(rows.filter((r) => r.kind === 'items' && r.demo).map((r) => r.id));

    const list = <T>(kind: Kind) =>
      rows
        .filter((r) => r.kind === kind && kept(r))
        .map((r) => {
          const record = parsed.get(`${kind}:${r.id}`)! as unknown as T;
          if (kind !== 'scenarios') return { ...record, ...refs(r) };
          const s = record as unknown as Scenario;
          return { ...record, excludedItemIds: s.excludedItemIds.filter((id) => !demoItems.has(id)), ...refs(r) };
        });

    // Settings that the demo filled in: their earlier data. Who changed that last is not kept, so the creator stands
    // for both.
    const settingsRow = rows.find((r) => r.kind === 'settings' && r.id === SETTINGS_ID)!;
    const settings = JSON.parse(settingsRow.demo ? (settingsRow.demo_original ?? settingsRow.data) : settingsRow.data) as SharedSettings;
    const settingsRefs = refs(settingsRow.demo ? { ...settingsRow, updated_by: settingsRow.created_by } : settingsRow);

    const data: ExportData = {
      format: BACKUP_FORMAT,
      formatVersion: BACKUP_VERSION,
      version: BACKUP_VERSION,
      settings: { ...settings, ...settingsRefs },
      categories: list<Category>('categories') as WithRefs<Category>[],
      scenarios: list<Scenario>('scenarios') as WithRefs<Scenario>[],
      items: list<PlannedItem>('items') as WithRefs<PlannedItem>[],
      actuals: list<Actual>('actuals') as WithRefs<Actual>[],
      links: list<SourceLink>('links') as WithRefs<SourceLink>[],
    };
    return {
      contract: 1,
      app: APP_ID,
      format: EXPORT_FORMAT,
      formatVersion: EXPORT_FORMAT_VERSION,
      appVersion: APP_VERSION,
      exportedAt: now.toISOString(),
      users: users.map((u) => ({ ref: refOf(u.id), email: u.email.toLowerCase(), name: u.name, active: !u.disabled, prefs: {} })),
      data,
      counts: { categories: data.categories.length, scenarios: data.scenarios.length, items: data.items.length, actuals: data.actuals.length, links: data.links.length },
    };
  });
}

/**
 * The own records that make the app non-empty, per kind: planned and actual payments and scenarios other than the base
 * plan. The plan settings, the categories and the base plan do not count (a new plan has them and an import replaces
 * them), nor do users or demo data.
 */
export function blockingCounts(db: Db): Partial<Counts> {
  const rows = db
    .prepare(
      `SELECT kind, COUNT(*) AS n FROM records
        WHERE demo = 0 AND (kind IN ('items', 'actuals') OR (kind = 'scenarios' AND id <> ?))
        GROUP BY kind ORDER BY kind`,
    )
    .all(BASE_SCENARIO_ID) as { kind: Kind; n: number }[];
  return Object.fromEntries(rows.filter((r) => r.n > 0).map((r) => [r.kind, r.n]));
}

/** The id of the export imported last, or null. */
export function importedFrom(db: Db): string | null {
  return (db.prepare('SELECT export_id FROM suite_import WHERE id = 1').get() as { export_id: string } | undefined)?.export_id ?? null;
}

/** An import refused: the status and the body of the answer. */
export class ImportError extends Error {
  readonly status: number;
  readonly body: Record<string, unknown>;

  constructor(status: number, body: Record<string, unknown>) {
    super(String(body.detail ?? body.error));
    this.status = status;
    this.body = body;
  }
}

const invalid = (detail: string) => new ImportError(400, { error: 'invalid_document', detail });
const unsupported = () => new ImportError(400, { error: 'unsupported_format' });

type RecordRefs = { createdBy: Ref; updatedBy: Ref };

/** A validated import request. */
export interface ImportRequest {
  exportId: string;
  users: Omit<ExportUser, 'prefs'>[];
  data: AppData;
  /** The refs of the users who created and last changed each record: `settings`, `items:<id>` and so on. */
  refs: Map<string, RecordRefs>;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const CONTROL = /[\u0000-\u001f\u007f]/;
const EXPORT_ID = /^[A-Za-z0-9_.:-]{1,100}$/;
const EMAIL = /^[^\s@]+@[^\s@]+$/;

function readUrlRewrites(value: unknown): void {
  if (value === undefined || value === null) return;
  if (!Array.isArray(value) || value.length > 100) throw invalid('urlRewrites');
  value.forEach((r, i) => {
    if (!isObject(r)) throw invalid(`urlRewrites[${i}]`);
    for (const key of ['from', 'to'] as const) {
      const v = r[key];
      if (typeof v !== 'string' || v.length > 2000 || !/^https?:\/\/\S+$/i.test(v)) throw invalid(`urlRewrites[${i}].${key}`);
    }
  });
}

/**
 * Checks an import request completely before anything is written: the envelope, the users, the data with the backup
 * restore's validation (readBackup: every field, the references between records and the limits) and every user ref.
 * Throws ImportError (400).
 */
export function readImport(body: unknown): ImportRequest {
  if (!isObject(body)) throw invalid('body');
  if (body.contract !== 1) throw invalid('contract');
  if (typeof body.exportId !== 'string' || !EXPORT_ID.test(body.exportId)) throw invalid('exportId');
  // The app stores no addresses of other apps, so there is nothing to rewrite; the list is still checked.
  readUrlRewrites(body.urlRewrites);
  const doc = body.document;
  if (!isObject(doc)) throw invalid('document');
  if (doc.format !== EXPORT_FORMAT) throw unsupported();
  if (typeof doc.formatVersion !== 'number' || !Number.isInteger(doc.formatVersion) || doc.formatVersion < 1) throw invalid('document.formatVersion');
  if (doc.formatVersion > EXPORT_FORMAT_VERSION) throw unsupported();

  if (!Array.isArray(doc.users) || doc.users.length > 100_000) throw invalid('document.users');
  const userRefs = new Set<string>();
  const emails = new Set<string>();
  const users = doc.users.map((u: unknown, i: number) => {
    const at = `document.users[${i}]`;
    if (!isObject(u)) throw invalid(at);
    const { ref, email, name, active, prefs } = u;
    if (typeof ref !== 'string' || ref.length < 1 || ref.length > 100 || userRefs.has(ref)) throw invalid(`${at}.ref`);
    if (typeof email !== 'string' || email.length > 254 || !EMAIL.test(email) || emails.has(email.toLowerCase())) throw invalid(`${at}.email`);
    if (typeof name !== 'string' || name.length > 200 || CONTROL.test(name)) throw invalid(`${at}.name`);
    if (typeof active !== 'boolean') throw invalid(`${at}.active`);
    if (prefs !== undefined && !isObject(prefs)) throw invalid(`${at}.prefs`);
    userRefs.add(ref);
    emails.add(email.toLowerCase());
    return { ref, email: email.toLowerCase(), name: name.trim(), active };
  });

  const data = doc.data;
  if (!isObject(data)) throw invalid('document.data');
  if (data.format !== BACKUP_FORMAT) throw invalid('document.data.format');
  const version = data.formatVersion !== undefined ? data.formatVersion : data.version;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) throw invalid('document.data.formatVersion');
  if (version > BACKUP_VERSION) throw unsupported();
  if (!isObject(data.settings)) throw invalid('document.data.settings');

  // The refs, read where they are before the records are validated.
  const refs = new Map<string, RecordRefs>();
  const readRefs = (record: unknown, path: string): RecordRefs => {
    const read = (key: 'createdBy' | 'updatedBy'): Ref => {
      const v = isObject(record) ? record[key] : undefined;
      if (v === undefined || v === null) return null;
      if (typeof v !== 'string' || !userRefs.has(v)) throw invalid(`${path}.${key}`);
      return v;
    };
    return { createdBy: read('createdBy'), updatedBy: read('updatedBy') };
  };
  refs.set('settings', readRefs(data.settings, 'document.data.settings'));
  for (const kind of KINDS) {
    const list = data[kind];
    if (!Array.isArray(list)) continue; // readBackup names it.
    list.forEach((record, i) => {
      const id = isObject(record) ? record.id : undefined;
      const own = readRefs(record, `document.data.${kind}[${i}]`);
      if (typeof id === 'string') refs.set(`${kind}:${id}`, own);
    });
  }

  // The personal settings are not part of the export; readBackup needs them and they are not stored.
  const backup = {
    format: BACKUP_FORMAT,
    formatVersion: version,
    settings: { ...data.settings, language: 'en', activeScenarioId: BASE_SCENARIO_ID, granularity: 'month' },
    categories: data.categories,
    scenarios: data.scenarios,
    items: data.items,
    actuals: data.actuals,
    links: data.links,
  };
  let parsed: AppData;
  try {
    parsed = readBackup(backup);
  } catch (err) {
    if (err instanceof BackupError) throw invalid(err.path ? `document.data.${err.path}` : `document.data (${err.code})`);
    throw err;
  }
  return { exportId: body.exportId, users, data: parsed, refs };
}

export interface ImportResult {
  contract: 1;
  app: typeof APP_ID;
  imported: Counts;
  users: { matched: number; created: number };
}

/**
 * Imports a validated request in one transaction: refuses an app that is not empty (409), removes the demo data as
 * DELETE /api/suite/demo does, replaces the plan settings, the categories and the base plan, links or creates the
 * users and stores the records with their own ids, versions and times. Nothing is sent to anyone.
 */
export function importDocument(db: Db, request: ImportRequest, adminId: number, now: Date): ImportResult {
  const ts = now.toISOString();
  return transaction(db, () => {
    const blocking = blockingCounts(db);
    if (Object.keys(blocking).length) throw new ImportError(409, { error: 'not_empty', blocking });
    removeDemo(db, adminId, now);
    db.prepare('DELETE FROM records').run();

    // People: the local user with the same email address, or a new user without a sign-in, with the lowest role. The
    // provider links them at their first single sign-on and gives them their role then.
    const ids = new Map<string, number>();
    let matched = 0;
    const find = db.prepare('SELECT id FROM users WHERE email = ?');
    const create = db.prepare(
      'INSERT INTO users (oidc_subject, email, name, role, disabled, demo, created_at, updated_at) VALUES (NULL, ?, ?, ?, ?, 0, ?, ?)',
    );
    for (const u of request.users) {
      const local = find.get(u.email) as { id: number } | undefined;
      if (local) matched += 1;
      const id = local ? local.id : Number(create.run(u.email, u.name.slice(0, 120) || u.email, 'viewer', u.active ? 0 : 1, ts, ts).lastInsertRowid);
      ids.set(u.ref, id);
    }
    const userId = (ref: Ref) => (ref === null ? null : ids.get(ref)!);

    const insert = db.prepare(
      'INSERT INTO records (kind, id, data, version, created_at, created_by, updated_at, updated_by, demo, demo_original) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, NULL)',
    );
    const put = (kind: string, id: string, value: { version: number }, key: string, created: string, updated: string) => {
      const r = request.refs.get(key) ?? { createdBy: null, updatedBy: null };
      insert.run(kind, id, JSON.stringify(value), value.version, created, userId(r.createdBy), updated, userId(r.updatedBy));
    };
    const settings = sharedSettings(request.data.settings);
    put('settings', SETTINGS_ID, settings, 'settings', settings.updatedAt, settings.updatedAt);
    // Every record knows when it was created and changed: the dashboard's feed counts on it.
    for (const kind of KINDS) for (const r of request.data[kind]) put(kind, r.id, r, `${kind}:${r.id}`, r.createdAt, r.updatedAt);

    db.prepare(
      'INSERT INTO suite_import (id, export_id, imported_at, imported_by) VALUES (1, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET export_id = excluded.export_id, imported_at = excluded.imported_at, imported_by = excluded.imported_by',
    ).run(request.exportId, ts, adminId);

    const d = request.data;
    return {
      contract: 1,
      app: APP_ID,
      imported: { categories: d.categories.length, scenarios: d.scenarios.length, items: d.items.length, actuals: d.actuals.length, links: d.links.length },
      users: { matched, created: request.users.length - matched },
    };
  });
}
