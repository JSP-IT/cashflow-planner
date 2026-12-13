// Storage in the browser's IndexedDB (local mode). Nothing leaves the device: there is no server, account or external
// service.
//
// The application state (store.ts) talks to storage only through the DataStorage interface: whole records by kind
// and id. In server mode the same interface stores the plan on the app's own server (remote.ts), so the forecast, the
// pages and the backup format are the same in both modes.

import { BASE_SCENARIO_ID, type Actual, type AppData, type Category, type PlannedItem, type Scenario, type Settings, type SourceLink } from '../domain/types';

export const DB_NAME = 'cashflow-planner';
/** 1: the first release. 2 (0.5.0): the choices for records of other apps (links). */
const DB_VERSION = 2;

export type RecordKind = 'categories' | 'scenarios' | 'items' | 'actuals' | 'links';
export const RECORD_KINDS: readonly RecordKind[] = ['categories', 'scenarios', 'items', 'actuals', 'links'];
const META = 'meta';

export interface RecordTypes {
  categories: Category;
  scenarios: Scenario;
  items: PlannedItem;
  actuals: Actual;
  links: SourceLink;
}

/** A change of records: written together, in one transaction. */
export interface Change {
  put?: { [K in RecordKind]?: RecordTypes[K][] };
  remove?: { [K in RecordKind]?: string[] };
  settings?: Settings;
}

export interface DataStorage {
  /** True when other people share the data (a server); false for the browser's own storage. */
  readonly shared: boolean;
  /** Everything, or null when nothing has been saved yet. */
  load(): Promise<AppData | null>;
  /** Writes a change in one transaction: either all of it is stored or nothing. */
  apply(change: Change): Promise<void>;
  /** Replaces all data in one transaction. A server returns what it stored. */
  replaceAll(data: AppData): Promise<AppData | void>;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('IndexedDB request failed'));
  });
}

function done(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('IndexedDB transaction failed'));
    tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
  });
}

export class Database implements DataStorage {
  readonly shared = false;

  private constructor(private readonly db: IDBDatabase) {}

  static async open(name = DB_NAME, factory: IDBFactory = indexedDB): Promise<Database> {
    const req = factory.open(name, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      // Every version creates the stores it does not have yet: version 2 adds "links" to a database of version 1.
      for (const kind of RECORD_KINDS) if (!db.objectStoreNames.contains(kind)) db.createObjectStore(kind, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META);
    };
    const db = await request(req);
    // Another tab upgrading the database closes this connection instead of blocking the upgrade.
    db.onversionchange = () => db.close();
    return new Database(db);
  }

  close(): void {
    this.db.close();
  }

  async load(): Promise<AppData | null> {
    const tx = this.db.transaction([...RECORD_KINDS, META], 'readonly');
    const [categories, scenarios, items, actuals, links, settings] = await Promise.all([
      request(tx.objectStore('categories').getAll() as IDBRequest<Category[]>),
      request(tx.objectStore('scenarios').getAll() as IDBRequest<Scenario[]>),
      request(tx.objectStore('items').getAll() as IDBRequest<PlannedItem[]>),
      request(tx.objectStore('actuals').getAll() as IDBRequest<Actual[]>),
      request(tx.objectStore('links').getAll() as IDBRequest<SourceLink[]>),
      request(tx.objectStore(META).get('settings') as IDBRequest<Settings | undefined>),
    ]);
    if (!settings) return null;
    // In the order they were created; the base plan first.
    const byCreated = <T extends { createdAt: string; id: string }>(a: T, b: T) =>
      Number(b.id === BASE_SCENARIO_ID) - Number(a.id === BASE_SCENARIO_ID) || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
    return {
      settings,
      categories: categories.sort(byCreated),
      scenarios: scenarios.sort(byCreated),
      items: items.sort(byCreated),
      actuals: actuals.sort(byCreated),
      links: links.sort(byCreated),
    };
  }

  async apply(change: Change): Promise<void> {
    const tx = this.db.transaction([...RECORD_KINDS, META], 'readwrite');
    for (const kind of RECORD_KINDS) {
      const store = tx.objectStore(kind);
      // Removals first: a change may remove records and write new versions of some of them.
      for (const id of change.remove?.[kind] ?? []) store.delete(id);
      for (const record of change.put?.[kind] ?? []) store.put(record);
    }
    if (change.settings) tx.objectStore(META).put(change.settings, 'settings');
    await done(tx);
  }

  async replaceAll(data: AppData): Promise<void> {
    const tx = this.db.transaction([...RECORD_KINDS, META], 'readwrite');
    for (const kind of RECORD_KINDS) {
      const store = tx.objectStore(kind);
      store.clear();
      for (const record of data[kind]) store.put(record);
    }
    tx.objectStore(META).clear();
    tx.objectStore(META).put(data.settings, 'settings');
    await done(tx);
  }
}
