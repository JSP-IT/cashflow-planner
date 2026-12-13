import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newPlannedItem, newScenario, newSourceLink } from '../../src/domain/defaults.ts';
import { createBackup, parseBackup } from '../../src/io/backup.ts';
import type { Actual, AppData, PlannedItem } from '../../src/domain/types.ts';
import type { SharedData } from '../src/services/records.ts';
import { as, Client, makeApp, serverConfig, type TestApp } from './helpers.ts';
import { startProvider, type FakeProvider } from './oidc-provider.ts';

let provider: FakeProvider;
beforeAll(async () => {
  provider = await startProvider();
});
afterAll(async () => {
  await provider.close();
});

const item = (fields: Partial<PlannedItem> = {}) => newPlannedItem({ name: 'Rent', direction: 'out', amount: 200_000, date: '2026-12-15', categoryId: 'premises', ...fields });

function actual(fields: Partial<Actual> = {}): Actual {
  const now = new Date().toISOString();
  return { id: `a-${Math.random().toString(36).slice(2)}`, version: 1, createdAt: now, updatedAt: now, date: '2026-12-03', name: 'Card payment', direction: 'in', amount: 12_000, categoryId: 'sales', notes: '', source: 'manual', sourceRef: '', ...fields };
}

const load = async (c: Client) => (await c.get('/api/data')).json() as SharedData;

describe('the plan in server mode', () => {
  let t: TestApp;
  beforeAll(async () => {
    t = await makeApp(serverConfig(provider));
  });

  it('starts a new plan for the first person, in their language, without the personal settings', async () => {
    const viewer = await as(t, provider, 'viewer');
    viewer.lang = 'fi';
    const data = await load(viewer);
    expect(data.settings).not.toHaveProperty('language');
    expect(data.settings).not.toHaveProperty('activeScenarioId');
    expect(data.settings).not.toHaveProperty('granularity');
    expect(data.settings).toMatchObject({ version: 1, currency: 'EUR', openingDate: '2026-12-01', horizonMonths: 12 });
    expect(data.categories.map((c) => c.name)).toContain('Myynti');
    expect(data.scenarios).toEqual([expect.objectContaining({ id: 'base', name: 'Perussuunnitelma', version: 1 })]);
    expect(data.items).toEqual([]);
    expect(data.actuals).toEqual([]);
    // The defaults are made once: another language later changes nothing.
    viewer.lang = 'en';
    expect((await load(viewer)).categories.map((c) => c.name)).toContain('Myynti');
  });

  it('lets editors and administrators change the plan, but not viewers or anyone without a session', async () => {
    const viewer = await as(t, provider, 'viewer');
    const editor = await as(t, provider, 'editor');
    const admin = await as(t, provider, 'admin');
    const rent = item();
    expect((await viewer.post('/api/changes', { put: { items: [rent] } })).statusCode).toBe(403);
    const anon = new Client(t.app);
    expect((await anon.post('/api/changes', { put: { items: [rent] } })).statusCode).toBe(401);
    // A browser on another site cannot send the CSRF header.
    expect((await editor.request('POST', '/api/changes', { put: { items: [rent] } }, { 'x-requested-with': 'XMLHttpRequest' })).statusCode).toBe(403);

    const created = await editor.post('/api/changes', { put: { items: [rent] } });
    expect(created.statusCode, created.body).toBe(200);
    expect(created.json()).toEqual({ versions: { [`items:${rent.id}`]: 1 } });
    const changed = await admin.post('/api/changes', { put: { items: [{ ...rent, amount: 210_000, version: 2 }] }, base: { [`items:${rent.id}`]: 1 } });
    expect(changed.json()).toEqual({ versions: { [`items:${rent.id}`]: 2 } });
    const stored = (await load(viewer)).items.find((x) => x.id === rent.id)!;
    expect(stored).toMatchObject({ amount: 210_000, version: 2 });
    const row = t.db.prepare("SELECT version, created_by, updated_by FROM records WHERE kind = 'items' AND id = ?").get(rent.id) as Record<string, number>;
    expect(row.version).toBe(2);
    expect(row.created_by).not.toBe(row.updated_by);
  });

  it('refuses a change based on an older version (someone else changed it) and leaves everything as it was', async () => {
    const editor = await as(t, provider, 'editor');
    const a = item({ name: 'Insurance' });
    const b = item({ name: 'Leasing' });
    await editor.post('/api/changes', { put: { items: [a] } });
    await editor.post('/api/changes', { put: { items: [{ ...a, amount: 1 }] }, base: { [`items:${a.id}`]: 1 } });
    // Based on version 1 while the server has 2; the other record of the change is not written either.
    const stale = await editor.post('/api/changes', { put: { items: [b, { ...a, amount: 2 }] }, base: { [`items:${a.id}`]: 1 } });
    expect(stale.statusCode).toBe(409);
    expect(stale.json()).toMatchObject({ error: 'conflict', key: `items:${a.id}` });
    const data = await load(editor);
    expect(data.items.find((x) => x.id === a.id)!.amount).toBe(1);
    expect(data.items.some((x) => x.id === b.id)).toBe(false);
    // A new record that someone else created in between is a conflict too.
    expect((await editor.post('/api/changes', { put: { items: [a] } })).statusCode).toBe(409);
  });

  it('checks every record as the backup restore does, with the path of the invalid field', async () => {
    const editor = await as(t, provider, 'editor');
    const cases: [unknown, string][] = [
      [{ put: { items: [{ ...item(), amount: -1 }] } }, 'items[0].amount'],
      [{ put: { items: [{ ...item(), date: '2026-02-30' }] } }, 'items[0].date'],
      [{ put: { items: [{ ...item(), recurrence: { frequency: 'monthly', interval: 1, until: '2026-01-01', count: 0, weekend: 'none' } }] } }, 'items[0].recurrence.until'],
      [{ put: { actuals: [actual({ name: ' ' })] } }, 'actuals[0].name'],
      [{ put: { scenarios: [{ ...newScenario('S', []), incomeChange: 20_000 }] } }, 'scenarios[0].incomeChange'],
      [{ settings: { horizonMonths: 12 } }, 'settings.version'],
    ];
    for (const [body, path] of cases) {
      const res = await editor.post('/api/changes', body);
      expect(res.statusCode, path).toBe(400);
      expect(res.json(), path).toMatchObject({ error: 'invalid', path });
    }
    // Unknown fields of the request itself.
    expect((await editor.post('/api/changes', { put: { templates: [] } })).json().error).toBe('validation');
    // The base plan has no changes and cannot be deleted.
    const data = await load(editor);
    const base = data.scenarios.find((s) => s.id === 'base')!;
    expect((await editor.post('/api/changes', { put: { scenarios: [{ ...base, incomeChange: 100 }] }, base: { 'scenarios:base': base.version } })).statusCode).toBe(400);
    expect((await editor.post('/api/changes', { remove: { scenarios: ['base'] } })).statusCode).toBe(400);
  });

  it('keeps the plan whole: references to records someone else has deleted are refused', async () => {
    const editor = await as(t, provider, 'editor');
    const unknownCategory = await editor.post('/api/changes', { put: { items: [item({ categoryId: 'no-such-category' })] } });
    expect(unknownCategory.statusCode).toBe(409);
    expect(unknownCategory.json()).toMatchObject({ error: 'conflict', reason: 'category' });
    const unknownScenario = await editor.post('/api/changes', { put: { items: [item({ scenarioId: 'no-such-scenario' })] } });
    expect(unknownScenario.json()).toMatchObject({ reason: 'scenario' });

    // A scenario that leaves out an item: the item cannot be deleted without the scenario's change.
    const shared = item({ name: 'Shared' });
    const scenario = { ...newScenario('Without shared', []), excludedItemIds: [shared.id] };
    expect((await editor.post('/api/changes', { put: { items: [shared], scenarios: [scenario] } })).statusCode).toBe(200);
    expect((await editor.post('/api/changes', { remove: { items: [shared.id] } })).json()).toMatchObject({ reason: 'item' });
    const together = await editor.post('/api/changes', {
      remove: { items: [shared.id] },
      put: { scenarios: [{ ...scenario, excludedItemIds: [], version: 2 }] },
      base: { [`scenarios:${scenario.id}`]: 1 },
    });
    expect(together.statusCode, together.body).toBe(200);

    // Deleting a category moves its payments out of it in the same change, as the app does.
    const a = actual({ categoryId: 'other-income' });
    await editor.post('/api/changes', { put: { actuals: [a] } });
    expect((await editor.post('/api/changes', { remove: { categories: ['other-income'] } })).json()).toMatchObject({ reason: 'category' });
    const moved = await editor.post('/api/changes', {
      remove: { categories: ['other-income'] },
      put: { actuals: [{ ...a, categoryId: null, version: 2 }] },
      base: { [`actuals:${a.id}`]: 1 },
    });
    expect(moved.statusCode, moved.body).toBe(200);
  });

  it('stores the shared plan settings with versions, and never the personal ones', async () => {
    const editor = await as(t, provider, 'editor');
    const data = await load(editor);
    const settings = { ...data.settings, companyName: 'Example Ltd', openingBalance: 1_000_000, language: 'fi', activeScenarioId: 'other', granularity: 'week', version: data.settings.version + 1 };
    const res = await editor.post('/api/changes', { settings, base: { 'settings:default': data.settings.version } });
    expect(res.statusCode, res.body).toBe(200);
    const stored = (await load(editor)).settings;
    expect(stored).toMatchObject({ companyName: 'Example Ltd', openingBalance: 1_000_000, version: data.settings.version + 1 });
    expect(stored).not.toHaveProperty('language');
    expect(stored).not.toHaveProperty('granularity');
    expect((await editor.post('/api/changes', { settings, base: { 'settings:default': data.settings.version } })).statusCode).toBe(409);
  });
});

describe('backups in server mode', () => {
  it('gives everyone a backup in the format of the browser version, with their language', async () => {
    const t = await makeApp(serverConfig(provider));
    const viewer = await as(t, provider, 'viewer');
    viewer.lang = 'fi';
    const res = await viewer.get('/api/backup');
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toBe('attachment; filename="cashflow-backup-2026-12-07.json"');
    const data = parseBackup(res.body);
    expect(data.settings).toMatchObject({ language: 'fi', activeScenarioId: 'base', granularity: 'month' });
    expect(data.scenarios.map((s) => s.id)).toEqual(['base']);
  });

  it('lets administrators restore a backup (moving a plan from a browser), all or nothing', async () => {
    const t = await makeApp(serverConfig(provider));
    const editor = await as(t, provider, 'editor');
    const admin = await as(t, provider, 'admin');
    const before = await load(admin);
    const rent = item();
    const scenario = newScenario('Lower sales', [0]);
    const local: AppData = {
      settings: { ...before.settings, language: 'en', activeScenarioId: scenario.id, granularity: 'week', companyName: 'Browser Ltd', version: 7 },
      categories: before.categories,
      scenarios: [...before.scenarios, scenario],
      items: [rent],
      actuals: [actual()],
      links: [{ ...newSourceLink('contract-reminder', 'contract:17'), excluded: true }],
    };
    const text = JSON.stringify(createBackup(local));
    expect((await editor.request('POST', '/api/backup', text)).statusCode).toBe(403);
    const restored = await admin.request('POST', '/api/backup', text);
    expect(restored.statusCode, restored.body).toBe(200);
    const data = restored.json() as SharedData;
    expect(data.settings).toMatchObject({ companyName: 'Browser Ltd' });
    expect(data.settings).not.toHaveProperty('activeScenarioId');
    expect(data.items.map((x) => x.id)).toEqual([rent.id]);
    expect(data.links.map((l) => [l.app, l.source, l.excluded, l.probability])).toEqual([['contract-reminder', 'contract:17', true, null]]);
    // Records that were there before get a newer version than any copy in a browser.
    expect(data.scenarios.find((s) => s.id === 'base')!.version).toBe(2);
    expect(data.categories[0]!.version).toBe(2);

    const broken = JSON.stringify({ ...createBackup(local), items: [{ ...rent, categoryId: 'missing' }] });
    const refused = await admin.request('POST', '/api/backup', broken);
    expect(refused.statusCode).toBe(400);
    expect(refused.json()).toMatchObject({ error: 'invalid', path: 'items[0].categoryId' });
    expect((await admin.request('POST', '/api/backup', '{"format":"other"}')).json()).toMatchObject({ error: 'notBackup' });
    expect((await load(admin)).items.map((x) => x.id)).toEqual([rent.id]);
  });
});
