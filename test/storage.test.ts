import { describe, expect, it } from 'vitest';
import { initialData, newPlannedItem, newScenario, newSourceLink } from '../src/domain/defaults';
import type { AppData } from '../src/domain/types';
import { BackupError, createBackup, parseBackup } from '../src/io/backup';
import { Database } from '../src/storage/db';
import { AppStore, LimitError } from '../src/storage/store';
import { recurring } from './helpers';

let dbNo = 0;
async function openStore(name = `test-${++dbNo}`) {
  const db = await Database.open(name);
  const store = await AppStore.open('en', db, '2026-12-09');
  return { db, store, name };
}

async function reopen(name: string) {
  const db = await Database.open(name);
  return (await db.load())!;
}

function sampleData(): AppData {
  const data = initialData('fi', '2026-12-09');
  const scenario = newScenario('Hidas kevät', [0]);
  const rent = newPlannedItem({ name: 'Vuokra', direction: 'out', amount: 215_000, date: '2026-12-01', recurrence: recurring({}), categoryId: 'premises' });
  const van = newPlannedItem({ name: 'Pakettiauto', direction: 'out', amount: 3_000_000, date: '2027-03-01', scenarioId: scenario.id, notes: 'Rivi 1\nRivi 2' });
  return {
    ...data,
    settings: { ...data.settings, companyName: 'Esimerkki Oy', openingBalance: -12_345, minimumBalance: 500_000, actualsThrough: '2026-12-08', activeScenarioId: scenario.id },
    scenarios: [...data.scenarios, { ...scenario, incomeChange: -2000, incomeDelayDays: 14, excludedItemIds: [rent.id] }],
    items: [rent, van],
    actuals: [
      {
        id: 'a1',
        version: 3,
        createdAt: '2026-12-02T10:00:00.000Z',
        updatedAt: '2026-12-03T10:00:00.000Z',
        date: '2026-12-01',
        name: 'Vuokra joulukuu',
        direction: 'out',
        amount: 215_000,
        categoryId: 'premises',
        notes: '',
        source: 'csv',
        sourceRef: '',
      },
      {
        id: 'a2',
        version: 1,
        createdAt: '2026-12-02T10:00:00.000Z',
        updatedAt: '2026-12-02T10:00:00.000Z',
        date: '2026-12-02',
        name: 'Lasku 31',
        direction: 'in',
        amount: 12_550,
        categoryId: null,
        notes: '',
        source: 'suite',
        sourceRef: 'invoice:31',
        payment: { app: 'invoicing', id: 'payment:0b1e', source: 'invoice:31', date: '2026-12-02' },
      },
    ],
    links: [
      { ...newSourceLink('quotation-calculator', 'quote:7'), probability: 40 },
      { ...newSourceLink('contract-reminder', 'contract:3'), excluded: true },
      { ...newSourceLink('contract-reminder', 'contract:4'), countInFull: true },
    ],
  };
}

describe('storage', () => {
  it('starts an empty plan with default categories and the base plan', async () => {
    const { store, name } = await openStore();
    expect(store.data.settings.openingDate).toBe('2026-12-01');
    expect(store.data.categories.length).toBeGreaterThan(5);
    expect(store.data.scenarios.map((s) => s.id)).toEqual(['base']);
    expect((await reopen(name)).settings.language).toBe('en');
  });

  it('stores changes and increases the version of changed records', async () => {
    const { store, name } = await openStore();
    const item = store.saveItem(newPlannedItem({ name: 'Rent', direction: 'out', amount: 1000, date: '2026-12-01' }));
    expect(item.version).toBe(1);
    const changed = store.saveItem({ ...item, amount: 2000 });
    expect(changed.version).toBe(2);
    expect(changed.createdAt).toBe(item.createdAt);
    store.updateSettings((s) => ({ ...s, openingBalance: 500 }));
    await store.flush();
    expect(store.getState().status).toBe('saved');
    const saved = await reopen(name);
    expect(saved.items).toEqual([changed]);
    expect(saved.settings.openingBalance).toBe(500);
    expect(saved.settings.version).toBe(2);
  });

  it('keeps items without a category when the category is deleted', async () => {
    const { store, name } = await openStore();
    const item = store.saveItem(newPlannedItem({ name: 'Rent', direction: 'out', amount: 1000, date: '2026-12-01', categoryId: 'premises' }));
    store.deleteCategory('premises');
    await store.flush();
    const saved = await reopen(name);
    expect(saved.categories.some((c) => c.id === 'premises')).toBe(false);
    expect(saved.items[0]).toMatchObject({ id: item.id, categoryId: null, version: 2 });
  });

  it('deletes a scenario with its own items and returns to the base plan', async () => {
    const { store, name } = await openStore();
    const scenario = store.saveScenario(newScenario('Van', [0]));
    store.saveItem(newPlannedItem({ name: 'Van', direction: 'out', amount: 1000, date: '2026-12-01', scenarioId: scenario.id }));
    const shared = store.saveItem(newPlannedItem({ name: 'Rent', direction: 'out', amount: 1000, date: '2026-12-01' }));
    store.updateSettings((s) => ({ ...s, activeScenarioId: scenario.id }));
    store.deleteScenario(scenario.id);
    store.deleteScenario('base');
    await store.flush();
    const saved = await reopen(name);
    expect(saved.scenarios.map((s) => s.id)).toEqual(['base']);
    expect(saved.items.map((i) => i.id)).toEqual([shared.id]);
    expect(saved.settings.activeScenarioId).toBe('base');
  });

  it('excludes an item from a scenario and forgets it when the item is deleted', async () => {
    const { store, name } = await openStore();
    const scenario = store.saveScenario(newScenario('Lean', [0]));
    const item = store.saveItem(newPlannedItem({ name: 'Rent', direction: 'out', amount: 1000, date: '2026-12-01' }));
    store.setExcluded(scenario.id, item.id, true);
    expect(store.data.scenarios[1]!.excludedItemIds).toEqual([item.id]);
    store.deleteItem(item.id);
    await store.flush();
    expect((await reopen(name)).scenarios[1]!.excludedItemIds).toEqual([]);
  });

  it('keeps the base plan without changes', async () => {
    const { store } = await openStore();
    const saved = store.saveScenario({ ...store.data.scenarios[0]!, name: 'Plan', incomeChange: 500, excludedItemIds: ['x'] });
    expect(saved).toMatchObject({ name: 'Plan', incomeChange: 0, excludedItemIds: [] });
  });

  it('refuses to go over the limits', async () => {
    const { store } = await openStore();
    const many = Array.from({ length: 2001 }, (_, i) => newPlannedItem({ name: `Item ${i}`, direction: 'in', amount: 1, date: '2026-12-01' }));
    expect(() => store.importItems(many)).toThrow(LimitError);
    expect(store.data.items).toHaveLength(0);
  });

  it('imports items in addition to or instead of the existing ones', async () => {
    const { store, name } = await openStore();
    const scenario = store.saveScenario(newScenario('Lean', [0]));
    const first = store.saveItem(newPlannedItem({ name: 'Old', direction: 'out', amount: 1, date: '2026-12-01' }));
    store.setExcluded(scenario.id, first.id, true);
    const imported = [newPlannedItem({ name: 'New', direction: 'in', amount: 2, date: '2026-12-02' })];
    store.importItems(imported);
    expect(store.data.items).toHaveLength(2);
    store.importItems(imported, true);
    await store.flush();
    const saved = await reopen(name);
    expect(saved.items.map((i) => i.name)).toEqual(['New']);
    expect(saved.scenarios[1]!.excludedItemIds).toEqual([]);
  });

  it('adds, updates and removes items of an import in one change', async () => {
    const { store, name } = await openStore();
    const scenario = store.saveScenario(newScenario('Lean', [0]));
    const kept = store.saveItem(newPlannedItem({ name: 'Rent', direction: 'out', amount: 1000, date: '2026-12-01', source: 'expense-calculator', sourceRef: 'Rent' }));
    const gone = store.saveItem(newPlannedItem({ name: 'Old', direction: 'out', amount: 1, date: '2026-12-01', source: 'expense-calculator', sourceRef: 'Old' }));
    const manual = store.saveItem(newPlannedItem({ name: 'Manual', direction: 'out', amount: 5, date: '2026-12-01' }));
    store.setExcluded(scenario.id, gone.id, true);
    const added = newPlannedItem({ name: 'New', direction: 'out', amount: 2, date: '2026-12-02', source: 'expense-calculator', sourceRef: 'New' });
    store.mergeItems([added], [{ ...kept, amount: 1200 }], [gone.id]);
    await store.flush();
    const saved = await reopen(name);
    expect(store.data.items.map((i) => i.name)).toEqual(['Rent', 'Manual', 'New']);
    expect(saved.items.map((i) => [i.name, i.amount, i.version]).sort()).toEqual([
      ['Manual', 5, 1],
      ['New', 2, 1],
      ['Rent', 1200, 2],
    ]);
    expect(saved.items.find((i) => i.id === kept.id)!.createdAt).toBe(kept.createdAt);
    expect(saved.scenarios[1]!.excludedItemIds).toEqual([]);
    expect(store.data.items.find((i) => i.id === manual.id)).toEqual(manual);

    const many = Array.from({ length: 1998 }, (_, i) => newPlannedItem({ name: `Item ${i}`, direction: 'in', amount: 1, date: '2026-12-01' }));
    expect(() => store.mergeItems(many, [])).toThrow(LimitError);
    expect(store.data.items).toHaveLength(3);
  });
});

describe('backups', () => {
  it('round-trips all data exactly', () => {
    const data = sampleData();
    const text = JSON.stringify(createBackup(data, new Date('2026-12-09T12:00:00Z')));
    expect(parseBackup(text)).toEqual(data);
  });

  it('reads a backup of an earlier version without choices for other apps’ records', () => {
    const { links: _links, ...earlier } = createBackup(sampleData());
    expect(parseBackup(JSON.stringify(earlier)).links).toEqual([]);
  });

  it('restores a backup into the browser, replacing everything', async () => {
    const { store, name } = await openStore();
    store.saveItem(newPlannedItem({ name: 'To be replaced', direction: 'out', amount: 1, date: '2026-12-01' }));
    const data = sampleData();
    await store.replaceAll(parseBackup(JSON.stringify(createBackup(data))));
    expect(store.data).toEqual(data);
    const saved = await reopen(name);
    expect(saved.items.map((i) => i.name).sort()).toEqual(['Pakettiauto', 'Vuokra']);
    expect(saved.categories.length).toBe(data.categories.length);
    expect(saved.actuals).toEqual(data.actuals);
    expect(saved.settings).toEqual(data.settings);
    expect(saved.scenarios).toEqual(data.scenarios);
    // Made in the same millisecond: in the order of their random ids.
    expect(saved.links).toEqual(expect.arrayContaining(data.links));
    expect(saved.links).toHaveLength(data.links.length);
  });

  it('reads a backup with a byte order mark and drops unknown fields', () => {
    const backup = createBackup(sampleData()) as unknown as Record<string, unknown>;
    backup.extra = 'ignored';
    (backup.items as Record<string, unknown>[])[0]!.colour = 'red';
    const data = parseBackup(String.fromCharCode(0xfeff) + JSON.stringify(backup));
    expect(data.items[0]).not.toHaveProperty('colour');
    expect(data).not.toHaveProperty('extra');
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- the tests break backups field by field
  const broken: [string, (b: Record<string, any>) => void, string][] = [
    ['an amount with decimals', (b) => (b.items[0].amount = 10.5), 'items[0].amount'],
    ['a negative amount', (b) => (b.actuals[0].amount = -1), 'actuals[0].amount'],
    ['an impossible date', (b) => (b.items[0].date = '2026-02-30'), 'items[0].date'],
    ['an unknown frequency', (b) => (b.items[0].recurrence.frequency = 'daily'), 'items[0].recurrence.frequency'],
    ['an end before the first date', (b) => (b.items[0].recurrence.until = '2026-01-01'), 'items[0].recurrence.until'],
    ['an unknown category', (b) => (b.items[0].categoryId = 'nope'), 'items[0].categoryId'],
    ['an unknown scenario', (b) => (b.items[1].scenarioId = 'nope'), 'items[1].scenarioId'],
    ['an unknown excluded item', (b) => (b.scenarios[1].excludedItemIds = ['nope']), 'scenarios[1].excludedItemIds[0]'],
    ['a missing base plan', (b) => b.scenarios.shift(), 'settings.activeScenarioId'],
    ['a base plan with changes', (b) => (b.scenarios[0].incomeChange = 100), 'scenarios[0]'],
    ['a duplicate id', (b) => (b.items[1].id = b.items[0].id), 'items[1].id'],
    ['an unknown active scenario', (b) => (b.settings.activeScenarioId = 'nope'), 'settings.activeScenarioId'],
    ['a change over the limit', (b) => (b.scenarios[1].incomeChange = 10_001), 'scenarios[1].incomeChange'],
    ['a control character in a name', (b) => (b.items[0].name = 'Bad\u0007name'), 'items[0].name'],
    ['an empty name', (b) => (b.items[0].name = '  '), 'items[0].name'],
    ['a horizon over 36 months', (b) => (b.settings.horizonMonths = 37), 'settings.horizonMonths'],
    ['an unknown currency', (b) => (b.settings.currency = 'BTC'), 'settings.currency'],
    ['two choices for the same record', (b) => (b.links[1] = { ...b.links[1], app: b.links[0].app, source: b.links[0].source }), 'links[1].source'],
    ['a win probability over 100', (b) => (b.links[0].probability = 101), 'links[0].probability'],
    ['a win probability with decimals', (b) => (b.links[0].probability = 40.5), 'links[0].probability'],
    ['a record id with spaces', (b) => (b.links[0].source = 'quote 7'), 'links[0].source'],
    ['a count in full that is not yes or no', (b) => (b.links[0].countInFull = 'yes'), 'links[0].countInFull'],
    ['the same payment of another app twice', (b) => (b.actuals[0].payment = b.actuals[1].payment), 'actuals[1].payment.id'],
    ['a payment without its day', (b) => delete b.actuals[1].payment.date, 'actuals[1].payment.date'],
    ['a payment of an unknown app', (b) => (b.actuals[1].payment.app = null), 'actuals[1].payment.app'],
    ['an app id in capitals', (b) => (b.links[0].app = 'Quotes'), 'links[0].app'],
  ];

  it.each(broken)('refuses %s', (_what, change, path) => {
    const backup = JSON.parse(JSON.stringify(createBackup(sampleData())));
    if (path === 'settings.activeScenarioId' && _what === 'a missing base plan') backup.settings.activeScenarioId = backup.scenarios[1].id;
    change(backup);
    let error: unknown;
    try {
      parseBackup(JSON.stringify(backup));
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(BackupError);
    expect((error as BackupError).path).toBe(_what === 'a missing base plan' ? 'scenarios' : path);
  });

  it('refuses files that are not backups', () => {
    const code = (text: string) => {
      try {
        parseBackup(text);
      } catch (e) {
        return (e as BackupError).code;
      }
      return 'ok';
    };
    expect(code('not json')).toBe('notJson');
    expect(code('[]')).toBe('notBackup');
    expect(code(JSON.stringify({ format: 'price-list-builder-backup', version: 1 }))).toBe('notBackup');
    const backup = createBackup(sampleData());
    expect(code(JSON.stringify({ ...backup, formatVersion: 2, version: 2 }))).toBe('newerVersion');
    expect(code(JSON.stringify({ ...backup, formatVersion: 2 }))).toBe('newerVersion');
    const { formatVersion: _formatVersion, ...firstRelease } = backup;
    expect(code(JSON.stringify({ ...firstRelease, version: 2 }))).toBe('newerVersion');
    expect(code(JSON.stringify({ ...backup, formatVersion: '1' }))).toBe('notBackup');
    expect(code(JSON.stringify({ ...backup, formatVersion: 0 }))).toBe('notBackup');
  });

  it('writes the format version as formatVersion and version, and reads either', () => {
    const backup = createBackup(sampleData());
    expect(backup.formatVersion).toBe(1);
    expect(backup.version).toBe(backup.formatVersion);
    expect(Object.keys(backup).slice(0, 3)).toEqual(['format', 'formatVersion', 'version']);
    const expected = parseBackup(JSON.stringify(backup));
    const { formatVersion: _formatVersion, ...firstRelease } = backup;
    const { version: _version, ...standardOnly } = backup;
    expect(parseBackup(JSON.stringify(firstRelease))).toEqual(expected);
    expect(parseBackup(JSON.stringify(standardOnly))).toEqual(expected);
    // formatVersion wins over version when both are there.
    expect(parseBackup(JSON.stringify({ ...backup, version: 99 }))).toEqual(expected);
  });

  it('leaves the stored data unchanged when a backup is refused', async () => {
    const { store, name } = await openStore();
    const item = store.saveItem(newPlannedItem({ name: 'Keep me', direction: 'out', amount: 1, date: '2026-12-01' }));
    await store.flush();
    expect(() => parseBackup('{"format":"cashflow-planner-backup","version":1}')).toThrow(BackupError);
    expect((await reopen(name)).items).toEqual([item]);
  });
});
