// Moving the plan to another Business Suite installation: GET /api/suite/export, GET and POST /api/suite/import.
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newPlannedItem, newScenario } from '../../src/domain/defaults.ts';
import type { Actual, Category, PlannedItem, Scenario, SharedSettings, SourceLink } from '../../src/domain/types.ts';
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

const NOW = new Date('2026-12-07T11:00:00');
const VERSION = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version: string }).version;
const EXPORT_ID = '0f8c2f4e-5a8e-4a7e-9b2a-3d1c5e6f7a8b';

type Ref = string | null;
type Refs = { createdBy: Ref; updatedBy: Ref };
type User = { ref: string; email: string; name: string; active: boolean; prefs: object };
type Doc = {
  contract: number;
  app: string;
  format: string;
  formatVersion: number;
  appVersion: string;
  exportedAt: string;
  users: User[];
  data: {
    format: string;
    formatVersion: number;
    version: number;
    settings: SharedSettings & Refs;
    categories: (Category & Refs)[];
    scenarios: (Scenario & Refs)[];
    items: (PlannedItem & Refs)[];
    actuals: (Actual & Refs)[];
    links: (SourceLink & Refs)[];
  };
  counts: Record<string, number>;
};

const token = (role: string, name = role, email = `${name}@example.com`) => provider.sign(person(`sub-${name}`, email, CLIENT_ID, role));

async function call(t: TestApp, method: 'GET' | 'POST' | 'DELETE', url: string, bearer?: string, body?: unknown) {
  return t.app.inject({
    method,
    url,
    headers: { ...(bearer ? { authorization: `Bearer ${bearer}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    ...(body !== undefined ? { payload: typeof body === 'string' ? body : JSON.stringify(body) } : {}),
  });
}

async function exportOf(t: TestApp, bearer?: string): Promise<Doc> {
  const res = await call(t, 'GET', '/api/suite/export', bearer ?? (await token('admin', 'olli')));
  expect(res.statusCode, res.body).toBe(200);
  expect(res.headers['content-type']).toMatch(/^application\/json/);
  expect(res.headers['cache-control']).toBe('no-store');
  return res.json() as Doc;
}

const importBody = (document: unknown, extra: object = {}) => ({ contract: 1, exportId: EXPORT_ID, document, ...extra });

async function importInto(t: TestApp, document: unknown, bearer?: string, extra: object = {}) {
  return call(t, 'POST', '/api/suite/import', bearer ?? (await token('admin', 'olli')), importBody(document, extra));
}

async function status(t: TestApp) {
  const res = await call(t, 'GET', '/api/suite/import', await token('admin', 'olli'));
  expect(res.statusCode, res.body).toBe(200);
  return res.json() as { contract: number; app: string; empty: boolean; blocking: Record<string, number>; demo: boolean; accepts: unknown; importedFrom: string | null };
}

/** An installation with an own plan by two people, and the suite's example data on top. */
async function filled(): Promise<TestApp> {
  const t = await makeApp(serverConfig(provider), NOW);
  const editor = await as(t, provider, 'editor', 'maria');
  const data = (await editor.get('/api/data')).json() as SharedData;
  const scenario = { ...newScenario('Slow winter', [0]), incomeChange: -2000 };
  const rent = newPlannedItem({ name: 'Office rent', direction: 'out', amount: 150_000, date: '2026-12-05', categoryId: 'premises', recurrence: { frequency: 'monthly', interval: 1, until: '', count: 0, weekend: 'previous' } });
  const bonus = newPlannedItem({ name: 'Winter bonus', direction: 'out', amount: 300_000, date: '2027-01-20', scenarioId: scenario.id, categoryId: 'salaries' });
  const now = new Date().toISOString();
  const paid: Actual = { id: 'paid-1', version: 1, createdAt: now, updatedAt: now, date: '2026-12-01', name: 'Office rent', direction: 'out', amount: 150_000, categoryId: 'premises', notes: 'Paid early', source: 'csv', sourceRef: 'row 12', payment: { app: 'invoicing', id: 'payment:7', source: 'invoice:3', date: '2026-12-01' } };
  const settings = { ...data.settings, companyName: 'Example Ltd', openingBalance: 2_500_000, minimumBalance: 500_000, actualsThrough: '2026-12-01', version: 2 };
  // The plan's choice for a sent quotation of Quotation Calculator.
  const link: SourceLink = { id: 'link-1', version: 1, createdAt: now, updatedAt: now, app: 'quotation-calculator', source: 'quotation:17', excluded: false, probability: 60 };
  const res = await editor.post('/api/changes', { settings, put: { scenarios: [scenario], items: [rent, bonus], actuals: [paid], links: [link] }, base: { 'settings:default': 1 } });
  expect(res.statusCode, res.body).toBe(200);
  const admin = await as(t, provider, 'admin', 'olli');
  const changed = await admin.post('/api/changes', { put: { items: [{ ...rent, amount: 155_000, version: 2 }] }, base: { [`items:${rent.id}`]: 1 } });
  expect(changed.statusCode).toBe(200);
  expect((await call(t, 'POST', '/api/suite/demo', await token('admin', 'olli'))).statusCode).toBe(200);
  return t;
}

/** The document without what differs between installations: the time and the refs' names. */
function comparable(doc: Doc) {
  const email = new Map(doc.users.map((u) => [u.ref, u.email]));
  const strip = <T extends Refs>(r: T) => ({ ...r, createdBy: r.createdBy && email.get(r.createdBy), updatedBy: r.updatedBy && email.get(r.updatedBy) });
  return {
    ...doc,
    exportedAt: '',
    users: doc.users.map((u) => ({ ...u, ref: '' })).sort((a, b) => a.email.localeCompare(b.email)),
    data: {
      ...doc.data,
      settings: strip(doc.data.settings),
      categories: doc.data.categories.map(strip),
      scenarios: doc.data.scenarios.map(strip),
      items: doc.data.items.map(strip),
      actuals: doc.data.actuals.map(strip),
      links: doc.data.links.map(strip),
    },
  };
}

describe('suite export', () => {
  it('is for administrators only, and only with single sign-on', async () => {
    const plain = await makeApp({ ...loadConfig({ NODE_ENV: 'test' }), clientDir: null });
    expect((await call(plain, 'GET', '/api/suite/export', 'x')).statusCode).toBe(404);
    const t = await makeApp(serverConfig(provider), NOW);
    expect((await call(t, 'GET', '/api/suite/export')).statusCode).toBe(401);
    for (const role of ['viewer', 'editor']) {
      for (const [method, url] of [['GET', '/api/suite/export'], ['GET', '/api/suite/import'], ['POST', '/api/suite/import']] as const) {
        expect((await call(t, method, url, await token(role), method === 'POST' ? importBody({}) : undefined)).statusCode, `${role} ${url}`).toBe(403);
      }
    }
  });

  it('exports the own plan with who made each record, without the example data or anyone personal', async () => {
    const t = await filled();
    const doc = await exportOf(t);
    expect(doc).toMatchObject({ contract: 1, app: 'cashflow-planner', format: 'cashflow-planner-suite-export', formatVersion: 1, appVersion: VERSION });
    expect(doc.counts).toEqual({ categories: 8, scenarios: 2, items: 2, actuals: 1, links: 1 });
    expect(doc.users.map((u) => [u.email, u.name, u.active, u.prefs])).toEqual([
      ['maria@example.com', 'Test sub-maria', true, {}],
      ['olli@example.com', 'Test sub-olli', true, {}],
    ]);
    const [maria, olli] = doc.users.map((u) => u.ref);
    // The plan's choices for records of other apps go with it (the payments themselves are asked from the apps).
    expect(doc.data.links).toEqual([expect.objectContaining({ app: 'quotation-calculator', source: 'quotation:17', probability: 60, createdBy: maria })]);
    // The settings as they were before the example data; the person who made them.
    expect(doc.data.settings).toMatchObject({ companyName: 'Example Ltd', createdBy: null, updatedBy: maria });
    expect(doc.data.settings).not.toHaveProperty('language');
    expect(doc.data.items.map((i) => [i.name, i.amount, i.version, i.createdBy, i.updatedBy])).toEqual([
      ['Office rent', 155_000, 2, maria, olli],
      ['Winter bonus', 300_000, 1, maria, maria],
    ]);
    expect(doc.data.actuals).toEqual([expect.objectContaining({ id: 'paid-1', notes: 'Paid early', sourceRef: 'row 12', createdBy: maria })]);
    // The default categories and the base plan were made by the app itself.
    expect(doc.data.categories[0]).toMatchObject({ id: 'sales', createdBy: null });
    expect(JSON.stringify(doc)).not.toMatch(/demo\.invalid|Voimala/);
  });

  it('round-trips: an import into another installation exports the same document', async () => {
    const source = await filled();
    const doc = await exportOf(source);
    const target = await makeApp(serverConfig(provider), new Date('2027-01-10T09:00:00'));
    // The target's administrator is one of the people of the export.
    expect((await status(target)).empty).toBe(true);
    const res = await importInto(target, doc, await token('admin', 'olli'));
    expect(res.statusCode, res.body).toBe(200);
    expect(res.json()).toEqual({ contract: 1, app: 'cashflow-planner', imported: { categories: 8, scenarios: 2, items: 2, actuals: 1, links: 1 }, users: { matched: 1, created: 1 } });
    const after = await status(target);
    expect(after).toMatchObject({ empty: false, demo: false, importedFrom: EXPORT_ID, blocking: { items: 2, actuals: 1, scenarios: 1 } });
    const again = await exportOf(target, await token('admin', 'olli'));
    expect(comparable(again)).toEqual(comparable(doc));
    // People who come with the import have no sign-in yet and the lowest role.
    expect(target.db.prepare("SELECT role, oidc_subject FROM users WHERE email = 'maria@example.com'").get()).toEqual({ role: 'viewer', oidc_subject: null });
    // The plan works as before: same summary on both sides on the same day.
    target.clock.now = NOW;
    const summary = async (t: TestApp) => (await call(t, 'GET', '/api/suite/summary', await token('viewer'))).json();
    await call(source, 'DELETE', '/api/suite/demo', await token('admin', 'olli'));
    expect(await summary(target)).toEqual(await summary(source));
  });

  it('refuses an app with its own plan, and invalid or unsupported documents, before writing anything', async () => {
    const source = await filled();
    const doc = await exportOf(source);
    expect((await importInto(source, doc)).statusCode).toBe(409);
    expect((await importInto(source, doc)).json()).toMatchObject({ error: 'not_empty', blocking: { items: 2, actuals: 1, scenarios: 1 } });

    const target = await makeApp(serverConfig(provider), NOW);
    // Example data alone does not block an import; it is removed.
    await call(target, 'POST', '/api/suite/demo', await token('admin'));
    expect(await status(target)).toMatchObject({ empty: true, demo: true, accepts: [{ format: 'cashflow-planner-suite-export', formatVersions: [1] }] });

    const bad: [unknown, number, string][] = [
      [{ ...doc, format: 'price-list-builder-suite-export' }, 400, 'unsupported_format'],
      [{ ...doc, formatVersion: 2 }, 400, 'unsupported_format'],
      [{ ...doc, users: [{ ...doc.users[0], email: 'not an address' }] }, 400, 'invalid_document'],
      [{ ...doc, data: { ...doc.data, items: [{ ...doc.data.items[0], createdBy: 'u999' }] } }, 400, 'invalid_document'],
      [{ ...doc, data: { ...doc.data, items: [{ ...doc.data.items[0], categoryId: 'missing' }] } }, 400, 'invalid_document'],
      [{ ...doc, data: { ...doc.data, scenarios: doc.data.scenarios.filter((s) => s.id !== 'base') } }, 400, 'invalid_document'],
    ];
    for (const [document, code, error] of bad) {
      const res = await importInto(target, document);
      expect(res.statusCode, res.body).toBe(code);
      expect(res.json().error).toBe(error);
    }
    const detail = (await importInto(target, bad[4]![0])).json().detail;
    expect(detail).toBe('document.data.items[0].categoryId');
    expect((await call(target, 'POST', '/api/suite/import', await token('admin'), { contract: 1, exportId: 'bad id!', document: doc })).json().detail).toBe('exportId');
    expect((await status(target)).demo).toBe(true);

    const ok = await importInto(target, doc);
    expect(ok.statusCode, ok.body).toBe(200);
    expect(await status(target)).toMatchObject({ demo: false, importedFrom: EXPORT_ID });
  });
});
