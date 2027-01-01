// The application state and its persistence. A change updates the state at once and is written to storage right
// after, in one transaction per change, in the order the changes were made. Every changed record gets a new version.
//
// In server mode the storage is the app's server (remote.ts). A change that cannot reach the server is tried again,
// in order, until it gets through; a change that someone else's change has made stale is dropped, and the plan is
// loaded again from the server.

import {
  BASE_SCENARIO_ID,
  LIMITS,
  type RecordMeta,
  type Actual,
  type AppData,
  type Category,
  type Language,
  type PaymentRef,
  type PlannedItem,
  type Scenario,
  type Settings,
  type SourceLink,
} from '../domain/types';
import { initialData, newSourceLink, touched } from '../domain/defaults';
import { localIsoDate } from '../domain/dates';
import { nowIso } from '../domain/ids';
import { Database, type Change, type DataStorage } from './db';
import { ConflictError, RemoteError } from './remote';

export type SaveStatus = 'saved' | 'saving' | 'error';

/**
 * Why the last save failed: the storage or the server could not be reached (`failed`, tried again automatically in
 * server mode), the session has ended, the role does not allow the change, or the server refused the data.
 */
export type SaveProblem = 'failed' | 'session' | 'forbidden' | 'invalid';

export interface StoreState {
  data: AppData;
  status: SaveStatus;
  problem: SaveProblem | null;
  /** How many times a change was dropped because someone else had changed the plan (server mode). */
  conflicts: number;
}

/** A failed write of server mode is tried again after this many milliseconds, if trying again can help. */
export const RETRY_DELAY = 5000;

function problemOf(error: unknown): SaveProblem {
  if (!(error instanceof RemoteError) || error.retryable) return 'failed';
  if (error.status === 401) return 'session';
  if (error.status === 403) return 'forbidden';
  return 'invalid';
}

/** A change that would exceed a limit of the data model. */
export class LimitError extends Error {
  constructor(readonly what: 'items' | 'actuals' | 'categories' | 'scenarios' | 'links') {
    super(`Too many ${what}`);
  }
}

function upsert<T extends RecordMeta>(list: T[], record: T, now: string): { list: T[]; record: T } {
  const existing = list.find((x) => x.id === record.id);
  if (!existing) return { list: [...list, record], record };
  const updated = touched({ ...record, version: existing.version, createdAt: existing.createdAt }, now);
  return { list: list.map((x) => (x.id === record.id ? updated : x)), record: updated };
}

export class AppStore {
  private state: StoreState;
  private readonly listeners = new Set<() => void>();
  /** Changes not yet stored, in order. */
  private queue: Change[] = [];
  private running = false;
  /** A write failed in a way that trying again cannot fix: the status stays "error" until the plan is reloaded. */
  private failed = false;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private idle: (() => void)[] = [];

  constructor(
    private readonly db: DataStorage,
    data: AppData,
  ) {
    this.state = { data, status: 'saved', problem: null, conflicts: 0 };
  }

  /** Opens the database and loads the saved data, or starts an empty plan in the given language. */
  static async open(language: Language, db?: DataStorage, today = localIsoDate()): Promise<AppStore> {
    const database = db ?? (await Database.open());
    const saved = await database.load();
    if (saved) return new AppStore(database, saved);
    const data = initialData(language, today);
    await database.replaceAll(data);
    return new AppStore(database, data);
  }

  /** True when other people share the plan (server mode). */
  get shared(): boolean {
    return this.db.shared;
  }


  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getState = (): StoreState => this.state;

  get data(): AppData {
    return this.state.data;
  }

  private update(change: Partial<StoreState>): void {
    this.state = { ...this.state, ...change };
    for (const l of this.listeners) l();
  }

  private set(data: AppData, status = this.state.status): void {
    this.update({ data, status });
  }

  private setStatus(status: SaveStatus): void {
    if (status !== this.state.status) this.update({ status });
  }

  private commit(data: AppData, change: Change): void {
    this.set(data, this.state.status === 'error' ? 'error' : 'saving');
    this.queue.push(change);
    void this.run();
  }

  /** Writes the queued changes one at a time, in order. */
  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    clearTimeout(this.retryTimer);
    while (this.queue.length > 0) {
      try {
        await this.db.apply(this.queue[0]!);
        this.queue.shift();
      } catch (e) {
        if (e instanceof ConflictError) {
          // Someone else has changed the plan: this change and the ones after it were made on an older plan.
          this.queue = [];
          await this.resync();
          continue;
        }
        const problem = problemOf(e);
        if (this.db.shared && e instanceof RemoteError && e.retryable) {
          // Not stored yet: tried again later, before anything after it.
          this.update({ status: 'error', problem });
          this.retryTimer = setTimeout(() => void this.run(), RETRY_DELAY);
          break;
        }
        this.queue.shift();
        this.failed = true;
        this.update({ status: 'error', problem });
      }
    }
    if (this.queue.length === 0 && !this.failed) this.update({ status: 'saved', problem: null });
    this.running = false;
    for (const resolve of this.idle.splice(0)) resolve();
  }

  /** Loads the plan again after a conflict, and counts the conflict for the interface to tell. */
  private async resync(): Promise<void> {
    try {
      const data = await this.db.load();
      if (data) this.update({ data, conflicts: this.state.conflicts + 1 });
    } catch (e) {
      this.failed = true;
      this.update({ status: 'error', problem: problemOf(e), conflicts: this.state.conflicts + 1 });
    }
  }

  /**
   * Resolves when every change made so far is stored, or when storing failed (the status then says so). A change that
   * is waiting to be tried again is tried at once.
   */
  flush(): Promise<void> {
    if (!this.running && this.queue.length > 0) void this.run();
    if (!this.running) return Promise.resolve();
    return new Promise((resolve) => this.idle.push(resolve));
  }

  /**
   * Loads other people's changes (server mode). Nothing is replaced while a change of this browser is waiting to be
   * stored or could not be stored.
   */
  async refresh(): Promise<void> {
    if (!this.db.shared) return;
    await this.flush();
    if (this.queue.length > 0 || this.state.status !== 'saved') return;
    let data: AppData | null;
    try {
      data = await this.db.load();
    } catch (e) {
      if (problemOf(e) === 'session') this.update({ status: 'error', problem: 'session' });
      return;
    }
    if (data && this.queue.length === 0 && !this.running && this.state.status === 'saved') this.set(data);
  }

  /** Discards changes that could not be stored and loads the stored plan again. */
  async reload(): Promise<void> {
    clearTimeout(this.retryTimer);
    this.queue = [];
    await this.flush();
    const data = await this.db.load();
    this.failed = false;
    if (data) this.update({ data, status: 'saved', problem: null });
  }

  // Settings

  updateSettings(change: (settings: Settings) => Settings): void {
    const settings = touched(change(this.data.settings));
    this.commit({ ...this.data, settings }, { settings });
  }

  // Planned items

  saveItem(item: PlannedItem): PlannedItem {
    const isNew = !this.data.items.some((x) => x.id === item.id);
    if (isNew && this.data.items.length >= LIMITS.items) throw new LimitError('items');
    const { list, record } = upsert(this.data.items, item, nowIso());
    this.commit({ ...this.data, items: list }, { put: { items: [record] } });
    return record;
  }

  /** Adds imported items, or replaces all items of the plan with them. */
  importItems(items: PlannedItem[], replace = false): void {
    const kept = replace ? [] : this.data.items;
    if (kept.length + items.length > LIMITS.items) throw new LimitError('items');
    const removed = replace ? this.data.items.map((x) => x.id) : [];
    const scenarios = replace ? this.data.scenarios.filter((s) => s.excludedItemIds.length > 0).map((s) => touched({ ...s, excludedItemIds: [] })) : [];
    this.commit(
      { ...this.data, items: [...kept, ...items], scenarios: this.data.scenarios.map((s) => scenarios.find((x) => x.id === s.id) ?? s) },
      { remove: { items: removed }, put: { items, scenarios } },
    );
  }

  /**
   * Adds, changes and removes planned items in one change, for example when a file is imported again: in server mode
   * all of it is stored, or none of it.
   */
  mergeItems(added: PlannedItem[], updated: PlannedItem[], removed: readonly string[] = []): void {
    const gone = new Set(removed.filter((id) => this.data.items.some((x) => x.id === id)));
    if (this.data.items.length - gone.size + added.length > LIMITS.items) throw new LimitError('items');
    const now = nowIso();
    const changed = new Map<string, PlannedItem>();
    for (const item of updated) {
      const existing = this.data.items.find((x) => x.id === item.id);
      if (existing && !gone.has(item.id)) changed.set(item.id, touched({ ...item, version: existing.version, createdAt: existing.createdAt }, now));
    }
    const scenarios = this.data.scenarios
      .filter((s) => s.excludedItemIds.some((id) => gone.has(id)))
      .map((s) => touched({ ...s, excludedItemIds: s.excludedItemIds.filter((id) => !gone.has(id)) }, now));
    this.commit(
      {
        ...this.data,
        items: [...this.data.items.filter((x) => !gone.has(x.id)).map((x) => changed.get(x.id) ?? x), ...added],
        scenarios: this.data.scenarios.map((s) => scenarios.find((x) => x.id === s.id) ?? s),
      },
      { remove: { items: [...gone] }, put: { items: [...changed.values(), ...added], scenarios } },
    );
  }

  deleteItem(id: string): void {
    const scenarios = this.data.scenarios.filter((s) => s.excludedItemIds.includes(id)).map((s) => touched({ ...s, excludedItemIds: s.excludedItemIds.filter((x) => x !== id) }));
    this.commit(
      {
        ...this.data,
        items: this.data.items.filter((x) => x.id !== id),
        scenarios: this.data.scenarios.map((s) => scenarios.find((x) => x.id === s.id) ?? s),
      },
      { remove: { items: [id] }, put: { scenarios } },
    );
  }

  // Actuals

  saveActual(actual: Actual): Actual {
    const isNew = !this.data.actuals.some((x) => x.id === actual.id);
    if (isNew && this.data.actuals.length >= LIMITS.actuals) throw new LimitError('actuals');
    const { list, record } = upsert(this.data.actuals, actual, nowIso());
    this.commit({ ...this.data, actuals: list }, { put: { actuals: [record] } });
    return record;
  }

  importActuals(actuals: Actual[], replace = false): void {
    const kept = replace ? [] : this.data.actuals;
    if (kept.length + actuals.length > LIMITS.actuals) throw new LimitError('actuals');
    const removed = replace ? this.data.actuals.map((x) => x.id) : [];
    this.commit({ ...this.data, actuals: [...kept, ...actuals] }, { remove: { actuals: removed }, put: { actuals } });
  }

  deleteActual(id: string): void {
    this.commit({ ...this.data, actuals: this.data.actuals.filter((x) => x.id !== id) }, { remove: { actuals: [id] } });
  }

  // Categories

  saveCategory(category: Category): Category {
    const isNew = !this.data.categories.some((x) => x.id === category.id);
    if (isNew && this.data.categories.length >= LIMITS.categories) throw new LimitError('categories');
    const { list, record } = upsert(this.data.categories, category, nowIso());
    this.commit({ ...this.data, categories: list }, { put: { categories: [record] } });
    return record;
  }

  /** Adds categories that imports need (new names). */
  addCategories(categories: Category[]): void {
    if (categories.length === 0) return;
    if (this.data.categories.length + categories.length > LIMITS.categories) throw new LimitError('categories');
    this.commit({ ...this.data, categories: [...this.data.categories, ...categories] }, { put: { categories } });
  }

  /** Deletes a category. Planned items and actuals in it are kept without a category. */
  deleteCategory(id: string): void {
    const now = nowIso();
    const items = this.data.items.filter((x) => x.categoryId === id).map((x) => touched({ ...x, categoryId: null }, now));
    const actuals = this.data.actuals.filter((x) => x.categoryId === id).map((x) => touched({ ...x, categoryId: null }, now));
    this.commit(
      {
        ...this.data,
        categories: this.data.categories.filter((c) => c.id !== id),
        items: this.data.items.map((x) => items.find((i) => i.id === x.id) ?? x),
        actuals: this.data.actuals.map((x) => actuals.find((a) => a.id === x.id) ?? x),
      },
      { remove: { categories: [id] }, put: { items, actuals } },
    );
  }

  // Scenarios

  saveScenario(scenario: Scenario): Scenario {
    const isNew = !this.data.scenarios.some((x) => x.id === scenario.id);
    if (isNew && this.data.scenarios.length >= LIMITS.scenarios) throw new LimitError('scenarios');
    // The base plan is the plan as entered: it has no changes.
    const value =
      scenario.id === BASE_SCENARIO_ID ? { ...scenario, incomeChange: 0, expenseChange: 0, incomeDelayDays: 0, expenseDelayDays: 0, excludedItemIds: [] } : scenario;
    const { list, record } = upsert(this.data.scenarios, value, nowIso());
    this.commit({ ...this.data, scenarios: list }, { put: { scenarios: [record] } });
    return record;
  }

  /** Deletes a scenario and the items that belong only to it. The base plan cannot be deleted. */
  deleteScenario(id: string): void {
    if (id === BASE_SCENARIO_ID) return;
    const removedItems = this.data.items.filter((x) => x.scenarioId === id).map((x) => x.id);
    const settings = this.data.settings.activeScenarioId === id ? touched({ ...this.data.settings, activeScenarioId: BASE_SCENARIO_ID }) : undefined;
    this.commit(
      {
        ...this.data,
        settings: settings ?? this.data.settings,
        scenarios: this.data.scenarios.filter((s) => s.id !== id),
        items: this.data.items.filter((x) => x.scenarioId !== id),
      },
      { remove: { scenarios: [id], items: removedItems }, settings },
    );
  }

  /** Leaves a shared item out of a scenario, or brings it back. */
  setExcluded(scenarioId: string, itemId: string, excluded: boolean): void {
    const scenario = this.data.scenarios.find((s) => s.id === scenarioId);
    if (!scenario || scenarioId === BASE_SCENARIO_ID) return;
    const ids = scenario.excludedItemIds.filter((x) => x !== itemId);
    this.saveScenario({ ...scenario, excludedItemIds: excluded ? [...ids, itemId] : ids });
  }

  // Records of other apps (server mode)

  /**
   * Changes the plan's choices for a record of another app: whether it is left out of the forecast, the win
   * probability of a sent quotation, and whether it is counted in full although it has been invoiced. The choices are kept per app and record, so they apply to whatever the app gives
   * for the record later.
   */
  setLink(app: string, source: string, change: Partial<Pick<SourceLink, 'excluded' | 'probability'>> & { countInFull?: boolean }): SourceLink {
    const existing = this.data.links.find((l) => l.app === app && l.source === source);
    if (!existing && this.data.links.length >= LIMITS.links) throw new LimitError('links');
    const { countInFull = existing?.countInFull ?? false, ...rest } = change;
    const { countInFull: _before, ...own } = existing ?? newSourceLink(app, source);
    const chosen: SourceLink = { ...own, ...rest, ...(countInFull ? { countInFull: true as const } : {}) };
    const record = existing ? touched(chosen) : chosen;
    this.commit({ ...this.data, links: existing ? this.data.links.map((l) => (l.id === record.id ? record : l)) : [...this.data.links, record] }, { put: { links: [record] } });
    return record;
  }

  /**
   * Takes payments that another app has recorded into the plan, all in one change: new actual payments, entries that are
   * the same money as a payment (`same`), and the ids of payments that are left out of the plan.
   */
  recordPayments(app: string, added: readonly Actual[], same: readonly { id: string; payment: PaymentRef }[], leftOut: readonly string[]): void {
    if (added.length + same.length + leftOut.length === 0) return;
    if (this.data.actuals.length + added.length > LIMITS.actuals) throw new LimitError('actuals');
    const now = nowIso();
    const changed = new Map<string, Actual>();
    for (const { id, payment } of same) {
      const entry = this.data.actuals.find((a) => a.id === id);
      if (entry) changed.set(id, touched({ ...entry, payment }, now));
    }
    const links = new Map(this.data.links.map((l) => [l.id, l]));
    const chosen: SourceLink[] = leftOut.map((source) => {
      const existing = this.data.links.find((l) => l.app === app && l.source === source);
      return existing ? touched({ ...existing, excluded: true }, now) : { ...newSourceLink(app, source), excluded: true };
    });
    for (const link of chosen) links.set(link.id, link);
    if (links.size > LIMITS.links) throw new LimitError('links');
    this.commit(
      { ...this.data, actuals: [...this.data.actuals.map((a) => changed.get(a.id) ?? a), ...added], links: [...links.values()] },
      { put: { actuals: [...changed.values(), ...added], links: chosen } },
    );
  }

  // Everything

  /** Replaces all data, for example from a backup. Written at once, in one transaction. */
  async replaceAll(data: AppData): Promise<void> {
    await this.flush();
    this.setStatus('saving');
    let stored: AppData | void;
    try {
      stored = await this.db.replaceAll(data);
    } catch (e) {
      this.update({ status: 'error', problem: problemOf(e) });
      throw e;
    }
    // A server returns what it stored, with its versions.
    this.failed = false;
    this.update({ data: stored ?? data, status: 'saved', problem: null });
  }
}
