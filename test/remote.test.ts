import { beforeEach, describe, expect, it, vi } from 'vitest';
import { baseScenario, defaultCategories, defaultSettings, initialData, newPlannedItem, sharedSettings } from '../src/domain/defaults';
import type { AppData } from '../src/domain/types';
import type { Change, DataStorage } from '../src/storage/db';
import { ConflictError, PREFS_KEY, RemoteDatabase, RemoteError } from '../src/storage/remote';
import { AppStore } from '../src/storage/store';

const TODAY = '2026-03-10';
const NOW = '2026-03-01T08:00:00.000Z';

describe('the server storage', () => {
  let calls: { method: string; url: string; body: unknown; headers: Record<string, string> }[];
  const rent = { ...newPlannedItem({ name: 'Rent', direction: 'out', amount: 1000, date: '2026-03-15' }), version: 3 };
  const plan = {
    settings: { ...sharedSettings(defaultSettings('en', TODAY, NOW)), version: 4 },
    categories: defaultCategories('en', NOW),
    scenarios: [baseScenario('en', NOW)],
    items: [rent],
    actuals: [],
  };

  beforeEach(() => {
    localStorage.clear();
    calls = [];
    vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url: String(input), body, headers: init?.headers as Record<string, string> });
      if (method === 'GET') return Response.json(plan);
      return Response.json({ versions: { [`items:${rent.id}`]: 4 } });
    });
  });

  it('adds the personal settings of this browser to the shared plan, falling back to the base plan', async () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ language: 'fi', activeScenarioId: 'deleted-meanwhile', granularity: 'week', extra: 1 }));
    const data = await new RemoteDatabase('en').load();
    expect(data.settings).toMatchObject({ language: 'fi', activeScenarioId: 'base', granularity: 'week', version: 4 });
  });

  it('sends a change with the CSRF header and the stored versions, and keeps the personal settings at home', async () => {
    const db = new RemoteDatabase('en');
    const data = await db.load();
    await db.apply({ settings: { ...data.settings, language: 'fi', granularity: 'week', version: 5, updatedAt: '2026-03-10T10:00:00.000Z' } });
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
    expect(JSON.parse(localStorage.getItem(PREFS_KEY)!)).toMatchObject({ language: 'fi', granularity: 'week' });

    await db.apply({ put: { items: [{ ...rent, amount: 2000, version: 4 }] }, settings: { ...data.settings, openingBalance: 500, language: 'fi' } });
    const post = calls.find((c) => c.method === 'POST')!;
    expect(post.url).toBe('/api/changes');
    expect(post.headers['X-Requested-With']).toBe('cashflow-planner');
    expect(post.body).toMatchObject({ put: { items: [{ id: rent.id, amount: 2000 }] }, base: { [`items:${rent.id}`]: 3, 'settings:default': 4 }, settings: { openingBalance: 500 } });
    expect((post.body as { settings: object }).settings).not.toHaveProperty('language');

    // The next change of the same record is based on the version the server gave.
    await db.apply({ put: { items: [{ ...rent, amount: 3000, version: 5 }] } });
    expect(calls.filter((c) => c.method === 'POST')[1]!.body).toMatchObject({ base: { [`items:${rent.id}`]: 4 } });
  });

  it('tells a conflict from other refusals', async () => {
    vi.spyOn(window, 'fetch').mockResolvedValue(Response.json({ error: 'conflict', key: 'items:x' }, { status: 409 }));
    const db = new RemoteDatabase('en');
    await expect(db.apply({ remove: { items: ['x'] } })).rejects.toBeInstanceOf(ConflictError);
    vi.spyOn(window, 'fetch').mockResolvedValue(Response.json({ error: 'invalid', path: 'items[0].amount' }, { status: 400 }));
    await expect(db.apply({ remove: { items: ['x'] } })).rejects.toMatchObject({ status: 400, code: 'invalid', retryable: false });
    vi.spyOn(window, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(db.apply({ remove: { items: ['x'] } })).rejects.toMatchObject({ status: 0, retryable: true });
  });
});

/** A server storage in memory whose answers the test decides. */
class FakeServer implements DataStorage {
  readonly shared = true;
  applied: Change[] = [];
  loads = 0;
  failures: unknown[] = [];

  constructor(public data: AppData) {}

  async load(): Promise<AppData> {
    this.loads++;
    return this.data;
  }

  async apply(change: Change): Promise<void> {
    const failure = this.failures.shift();
    if (failure) throw failure;
    this.applied.push(change);
  }

  async replaceAll(data: AppData): Promise<AppData> {
    this.data = data;
    return data;
  }
}

describe('the application state in server mode', () => {
  const item = (name: string) => newPlannedItem({ name, direction: 'in', amount: 100, date: '2026-03-20' });

  it('keeps a change that did not reach the server and sends it again, in order', async () => {
    const server = new FakeServer(initialData('en', TODAY));
    const store = await AppStore.open('en', server);
    server.failures.push(new RemoteError(0, 'network', 'down'));
    store.saveItem(item('First'));
    store.saveItem(item('Second'));
    await store.flush();
    expect(store.getState()).toMatchObject({ status: 'error', problem: 'failed' });
    expect(server.applied).toEqual([]);
    // Trying again at once (as when the page is hidden) sends both, the first first.
    await store.flush();
    expect(server.applied.map((c) => c.put!.items![0]!.name)).toEqual(['First', 'Second']);
    expect(store.getState()).toMatchObject({ status: 'saved', problem: null });
  });

  it('drops changes made on an older plan and loads the plan again', async () => {
    const server = new FakeServer(initialData('en', TODAY));
    const store = await AppStore.open('en', server);
    const theirs = { ...server.data, items: [item('Theirs')] };
    server.failures.push(new ConflictError());
    store.saveItem(item('Mine'));
    store.saveItem(item('Mine too'));
    server.data = theirs;
    await store.flush();
    expect(server.applied).toEqual([]);
    expect(store.data.items.map((i) => i.name)).toEqual(['Theirs']);
    expect(store.getState()).toMatchObject({ status: 'saved', conflicts: 1 });
  });

  it('stops at a refusal that trying again cannot fix, until the plan is reloaded', async () => {
    const server = new FakeServer(initialData('en', TODAY));
    const store = await AppStore.open('en', server);
    server.failures.push(new RemoteError(403, 'forbidden', 'no'));
    store.saveItem(item('Not allowed'));
    await store.flush();
    expect(store.getState()).toMatchObject({ status: 'error', problem: 'forbidden' });
    await store.reload();
    expect(store.getState()).toMatchObject({ status: 'saved', problem: null });
    expect(store.data.items).toEqual([]);
  });

  it("loads other people's changes only when nothing of this browser is waiting", async () => {
    const server = new FakeServer(initialData('en', TODAY));
    const store = await AppStore.open('en', server);
    server.data = { ...server.data, items: [item('From a colleague')] };
    await store.refresh();
    expect(store.data.items.map((i) => i.name)).toEqual(['From a colleague']);
    server.failures.push(new RemoteError(503, 'unavailable', 'later'));
    store.saveItem(item('Mine'));
    await store.flush();
    server.data = { ...server.data, items: [] };
    server.failures.push(new RemoteError(503, 'unavailable', 'later'));
    await store.refresh();
    expect(store.data.items.map((i) => i.name)).toEqual(['From a colleague', 'Mine']);
  });
});
