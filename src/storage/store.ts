// The application state and its persistence. A change updates the state at once and is written to storage right
// after, in one transaction per change, in the order the changes were made. Every changed record gets a new version.

import { BASE_SCENARIO_ID, LIMITS, type RecordMeta, type Actual, type AppData, type Category, type Language, type PlannedItem, type Scenario, type Settings } from '../domain/types';
import { initialData, touched } from '../domain/defaults';
import { localIsoDate } from '../domain/dates';
import { nowIso } from '../domain/ids';
import { Database, type Change, type DataStorage } from './db';

export type SaveStatus = 'saved' | 'saving' | 'error';

export interface StoreState {
  data: AppData;
  status: SaveStatus;
}

/** A change that would exceed a limit of the data model. */
export class LimitError extends Error {
  constructor(readonly what: 'items' | 'actuals' | 'categories' | 'scenarios') {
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
  private writing: Promise<void> = Promise.resolve();
  private pending = 0;

  constructor(
    private readonly db: DataStorage,
    data: AppData,
  ) {
    this.state = { data, status: 'saved' };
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

  private set(data: AppData, status = this.state.status): void {
    this.state = { data, status };
    for (const l of this.listeners) l();
  }

  private setStatus(status: SaveStatus): void {
    if (status !== this.state.status) this.set(this.state.data, status);
  }

  private commit(data: AppData, change: Change): void {
    this.set(data, 'saving');
    this.pending++;
    this.writing = this.writing
      .then(() => this.db.apply(change))
      .then(
        () => {
          this.pending--;
          if (this.pending === 0 && this.state.status !== 'error') this.setStatus('saved');
        },
        () => {
          this.pending--;
          this.setStatus('error');
        },
      );
  }

  /** Resolves when every change made so far is stored (or has failed). */
  flush(): Promise<void> {
    return this.writing;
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

  // Everything

  /** Replaces all data, for example from a backup. Written at once, in one transaction. */
  async replaceAll(data: AppData): Promise<void> {
    await this.flush();
    this.setStatus('saving');
    try {
      await this.db.replaceAll(data);
    } catch (e) {
      this.setStatus('error');
      throw e;
    }
    this.set(data, 'saved');
  }
}
