import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newPlannedItem, newScenario } from '../../src/domain/defaults.ts';
import { loadConfig } from '../src/config.ts';
import type { SharedData } from '../src/services/records.ts';
import { as, CLIENT_ID, makeApp, serverConfig, type TestApp } from './helpers.ts';
import { person, startProvider, type FakeProvider } from './oidc-provider.ts';

let provider: FakeProvider;
beforeAll(async () => {
  provider = await startProvider();
});
afterAll(async () => {
  await provider.close();
});

const TODAY = '2026-12-07';
const NOW = new Date(`${TODAY}T11:00:00`);
const ADMIN = person('sub-admin', 'admin@example.com', CLIENT_ID, 'admin');

/** A request of the suite: a bearer token, no session cookie and no CSRF header. */
const call = (t: TestApp, method: 'GET' | 'POST' | 'DELETE', url: string, token?: string, lang = 'en') =>
  t.app.inject({ method, url, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), 'accept-language': lang } });

/** The plan's category names by id. */
const namesById = (data: SharedData) => Object.fromEntries(data.categories.map((c) => [c.id, c.name]));

const count = (t: TestApp, sql: string) => (t.db.prepare(sql).get() as { n: number }).n;

describe('suite demo data: access', () => {
  it('answers 404 without single sign-on', async () => {
    const plain = await makeApp({ ...loadConfig({ NODE_ENV: 'test' }), clientDir: null });
    for (const method of ['GET', 'POST', 'DELETE'] as const) expect((await call(plain, method, '/api/suite/demo', 'x')).statusCode, method).toBe(404);
  });

  it('needs a valid token, a role to look and the admin role to add or remove', async () => {
    const t = await makeApp(serverConfig(provider), NOW);
    for (const method of ['GET', 'POST', 'DELETE'] as const) {
      const res = await call(t, method, '/api/suite/demo');
      expect(res.statusCode, method).toBe(401);
      expect(res.headers['www-authenticate']).toBe('Bearer');
      expect((await call(t, method, '/api/suite/demo', 'not.a.token')).statusCode, method).toBe(401);
      expect((await call(t, method, '/api/suite/demo', await provider.sign(person('sub-x', 'x@example.com', CLIENT_ID)))).statusCode, method).toBe(403);
    }
    for (const role of ['viewer', 'editor']) {
      const token = await provider.sign(person(`sub-${role}`, `${role}@example.com`, CLIENT_ID, role));
      const look = await call(t, 'GET', '/api/suite/demo', token);
      expect(look.json()).toEqual({ contract: 1, app: 'cashflow-planner', demo: { present: false, items: 0 } });
      expect((await call(t, 'POST', '/api/suite/demo', token)).statusCode, role).toBe(403);
      expect((await call(t, 'DELETE', '/api/suite/demo', token)).statusCode, role).toBe(403);
    }
    expect(count(t, "SELECT COUNT(*) AS n FROM records WHERE kind = 'items'")).toBe(0);
  });

  it('refuses an invalid time zone and ignores a body', async () => {
    const t = await makeApp(serverConfig(provider), NOW);
    const admin = await provider.sign(ADMIN);
    for (const tz of ['Mars/Olympus_Mons', '', '%2B02:00']) {
      const res = await call(t, 'POST', `/api/suite/demo?tz=${tz}`, admin);
      expect(res.statusCode, tz).toBe(400);
    }
    const withBody = await t.app.inject({
      method: 'POST',
      url: '/api/suite/demo',
      headers: { authorization: `Bearer ${admin}`, 'content-type': 'application/json' },
      payload: '{"anything": true}',
    });
    expect(withBody.statusCode, withBody.body).toBe(200);
    expect(withBody.json().demo.present).toBe(true);
  });
});

describe('suite demo data', () => {
  it('fills a new plan with the example company, marked, with history for the feed, and replaces it on a second call', async () => {
    const t = await makeApp(serverConfig(provider), NOW);
    const admin = await provider.sign(ADMIN);
    const added = await call(t, 'POST', '/api/suite/demo?tz=Europe/Helsinki', admin, 'fi');
    expect(added.statusCode, added.body).toBe(200);
    const status = added.json().demo;
    expect(status.present).toBe(true);

    const viewer = await as(t, provider, 'viewer');
    const data = (await viewer.get('/api/data')).json() as SharedData;
    expect(data.settings).toMatchObject({ companyName: 'Rantakadun Remontti Oy', openingDate: '2026-10-01', openingBalance: 3_600_000, actualsThrough: '2026-11-30' });
    expect(data.scenarios.map((s) => s.name)).toEqual(['Perussuunnitelma', 'Asiakkaat maksavat kolme viikkoa myöhässä', 'Myynti 15 % pienempi', 'Uusi pakettiauto keväällä']);
    expect(data.items.length).toBe(18);
    expect(data.actuals.length).toBeGreaterThan(20);
    // Every record keeps the version and times it is stored with.
    for (const kind of ['scenarios', 'items', 'actuals'] as const) {
      for (const r of data[kind]) {
        const row = t.db.prepare('SELECT version, created_at, updated_at FROM records WHERE kind = ? AND id = ?').get(kind, r.id) as Record<string, unknown>;
        expect([r.version, r.createdAt, r.updatedAt]).toEqual([row.version, row.created_at, row.updated_at]);
      }
    }
    // Marked: the plan's items, scenarios and actual payments, the settings and three people who cannot sign in.
    expect(count(t, "SELECT COUNT(*) AS n FROM records WHERE demo = 0 AND kind IN ('items', 'actuals')")).toBe(0);
    expect(count(t, "SELECT COUNT(*) AS n FROM records WHERE demo = 0 AND kind = 'scenarios'")).toBe(1);
    expect(t.db.prepare('SELECT email, disabled, oidc_subject FROM users WHERE demo = 1 ORDER BY id').all()).toEqual([
      { email: 'maija.virtanen@demo.invalid', disabled: 1, oidc_subject: null },
      { email: 'juha.nieminen@demo.invalid', disabled: 1, oidc_subject: null },
      { email: 'anna.korhonen@demo.invalid', disabled: 1, oidc_subject: null },
    ]);
    expect(status.items).toBe(count(t, 'SELECT COUNT(*) AS n FROM records WHERE demo = 1') + 3);

    // The feed shows what the example people did today.
    const feed = (await call(t, 'GET', `/api/suite/feed?date=${TODAY}&tz=Europe/Helsinki`, admin)).json();
    const details = feed.items.filter((i: { kind: string }) => i.kind === 'activity').map((i: { detail: string }) => i.detail);
    expect(details).toEqual(expect.arrayContaining(['By Juha Nieminen', 'By Maija Virtanen', 'By Test sub-admin']));
    for (const item of feed.items) expect(Date.parse(item.time)).toBeLessThanOrEqual(NOW.getTime());
    const summary = (await call(t, 'GET', '/api/suite/summary', admin)).json();
    expect(summary.items.map((i: { id: string }) => i.id)).toEqual(['balance_today', 'lowest_balance', 'payments_due', 'income_due']);

    const again = (await call(t, 'POST', '/api/suite/demo', admin)).json().demo;
    expect(again).toEqual(status);
    expect(count(t, "SELECT COUNT(*) AS n FROM records WHERE kind = 'items'")).toBe(18);
    expect(count(t, 'SELECT COUNT(*) AS n FROM users WHERE demo = 1')).toBe(3);
  });

  it("removes only the example data, keeps the organisation's own plan whole and puts the settings back", async () => {
    const t = await makeApp(serverConfig(provider), NOW);
    const admin = await provider.sign(ADMIN);
    const editor = await as(t, provider, 'editor');
    const before = (await editor.get('/api/data')).json() as SharedData;
    await call(t, 'POST', '/api/suite/demo', admin);
    let data = (await editor.get('/api/data')).json() as SharedData;

    // Own records that use the example: a payment in a demo scenario, and a scenario that leaves out a demo payment.
    const van = data.scenarios.find((s) => s.name === 'New van in spring')!;
    const demoItem = data.items[0]!;
    const own = newPlannedItem({ name: 'Own payment', direction: 'out', amount: 1000, date: '2026-12-20', scenarioId: van.id, categoryId: 'premises' });
    const mine = { ...newScenario('Own scenario', [0]), excludedItemIds: [demoItem.id] };
    expect((await editor.post('/api/changes', { put: { items: [own], scenarios: [mine] } })).statusCode).toBe(200);

    const removed = await call(t, 'DELETE', '/api/suite/demo', admin);
    expect(removed.json()).toEqual({ contract: 1, app: 'cashflow-planner', demo: { present: false, items: 0 } });
    data = (await editor.get('/api/data')).json() as SharedData;
    expect(data.items.map((i) => i.name)).toEqual(['Own payment']);
    expect(data.actuals).toEqual([]);
    expect(data.scenarios.map((s) => s.name)).toEqual(['Base plan', 'New van in spring', 'Own scenario']);
    const ownScenario = data.scenarios.find((s) => s.id === mine.id)!;
    expect(ownScenario).toMatchObject({ excludedItemIds: [], version: 2 });
    // The settings are the new plan's again, with a newer version than the example's.
    expect(data.settings).toMatchObject({ companyName: '', openingBalance: 0, openingDate: before.settings.openingDate, actualsThrough: '' });
    expect(data.settings.version).toBe(3);
    expect(count(t, 'SELECT COUNT(*) AS n FROM users WHERE demo = 1')).toBe(0);
    expect(count(t, 'SELECT COUNT(*) AS n FROM records WHERE demo = 1')).toBe(0);
  });

  it("gives the default categories and the base plan the example's language when the plan was started in another one", async () => {
    const t = await makeApp(serverConfig(provider), NOW);
    const admin = await provider.sign(ADMIN);
    // An English-speaking person opens the app first: the defaults are in English. One category is renamed.
    const editor = await as(t, provider, 'editor');
    const before = (await editor.get('/api/data')).json() as SharedData;
    expect(before.categories.find((c) => c.id === 'taxes')!.name).toBe('Taxes and VAT');
    const own = { ...before.categories.find((c) => c.id === 'premises')!, name: 'Workshop', version: 2 };
    expect((await editor.post('/api/changes', { put: { categories: [own] }, base: { 'categories:premises': 1 } })).statusCode).toBe(200);
    await call(t, 'POST', '/api/suite/demo', admin, 'en');

    // The Finnish example data: the Finnish default names, but the organisation's own name stays.
    expect((await call(t, 'POST', '/api/suite/demo?tz=Europe/Helsinki', admin, 'fi')).statusCode).toBe(200);
    const data = (await editor.get('/api/data')).json() as SharedData;
    expect(namesById(data)).toEqual({
      sales: 'Myynti',
      'other-income': 'Muut tulot',
      salaries: 'Palkat',
      premises: 'Workshop',
      purchases: 'Ostot',
      taxes: 'Verot ja ALV',
      loans: 'Lainat ja rahoitus',
      'other-costs': 'Muut kulut',
    });
    expect(data.categories.find((c) => c.id === 'taxes')).toMatchObject({ version: 2 });
    expect(data.scenarios[0]).toMatchObject({ name: 'Perussuunnitelma', description: 'Suunnitelma sellaisenaan, ilman muutoksia.', version: 2 });
    for (const kind of ['categories', 'scenarios'] as const) {
      for (const r of data[kind]) {
        const row = t.db.prepare('SELECT version, updated_at FROM records WHERE kind = ? AND id = ?').get(kind, r.id) as Record<string, unknown>;
        expect([r.version, r.updatedAt]).toEqual([row.version, row.updated_at]);
      }
    }

    // The dashboard's agenda and feed name the categories in Finnish, and the renaming is nobody's activity: only the
    // editor's own renaming is.
    const agenda = (await call(t, 'GET', '/api/suite/agenda?from=2026-11-01&to=2026-12-31&tz=Europe/Helsinki', admin, 'fi')).json();
    const details = agenda.items.map((i: { detail?: string }) => i.detail ?? '');
    expect(details.some((d: string) => d.endsWith(' · Verot ja ALV'))).toBe(true);
    expect(details.filter((d: string) => /Taxes|Salaries|Sales|Purchases|Loans|Other/.test(d))).toEqual([]);
    const feed = (await call(t, 'GET', `/api/suite/feed?date=${TODAY}&tz=Europe/Helsinki`, admin, 'fi')).json();
    expect(feed.items.map((i: { title: string }) => i.title).filter((title: string) => title.startsWith('Luokkia muutettu'))).toEqual(['Luokkia muutettu: Workshop']);

    // English example data again: the English names come back; removing the data keeps the names.
    await call(t, 'POST', '/api/suite/demo', admin, 'en');
    expect(namesById((await editor.get('/api/data')).json() as SharedData)).toEqual({
      sales: 'Sales',
      'other-income': 'Other income',
      salaries: 'Salaries',
      premises: 'Workshop',
      purchases: 'Purchases',
      taxes: 'Taxes and VAT',
      loans: 'Loans and financing',
      'other-costs': 'Other costs',
    });
    await call(t, 'DELETE', '/api/suite/demo', admin);
    expect(namesById((await editor.get('/api/data')).json() as SharedData)).toMatchObject({ taxes: 'Taxes and VAT', premises: 'Workshop' });
  });

  it('leaves settings that the organisation has set as they are, also after removal', async () => {
    const t = await makeApp(serverConfig(provider), NOW);
    const admin = await provider.sign(ADMIN);
    const editor = await as(t, provider, 'editor');
    const data = (await editor.get('/api/data')).json() as SharedData;
    await editor.post('/api/changes', { settings: { ...data.settings, companyName: 'Own Ltd', version: 2 }, base: { 'settings:default': 1 } });
    await call(t, 'POST', '/api/suite/demo', admin);
    expect(((await editor.get('/api/data')).json() as SharedData).settings.companyName).toBe('Own Ltd');
    await call(t, 'DELETE', '/api/suite/demo', admin);
    expect(((await editor.get('/api/data')).json() as SharedData).settings).toMatchObject({ companyName: 'Own Ltd', version: 2 });

    // Settings the demo filled in and someone then changed are the organisation's own: removal keeps them.
    const t2 = await makeApp(serverConfig(provider), NOW);
    const editor2 = await as(t2, provider, 'editor');
    await editor2.get('/api/data');
    await call(t2, 'POST', '/api/suite/demo', await provider.sign(ADMIN));
    const filled = ((await editor2.get('/api/data')).json() as SharedData).settings;
    await editor2.post('/api/changes', { settings: { ...filled, minimumBalance: 100, version: filled.version + 1 }, base: { 'settings:default': filled.version } });
    await call(t2, 'DELETE', '/api/suite/demo', await provider.sign(ADMIN));
    expect(((await editor2.get('/api/data')).json() as SharedData).settings).toMatchObject({ companyName: 'Harbour Lane Renovations Ltd', minimumBalance: 100 });
  });
});
