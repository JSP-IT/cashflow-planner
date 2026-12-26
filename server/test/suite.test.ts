import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { newPlannedItem } from '../../src/domain/defaults.ts';
import type { Actual, PlannedItem } from '../../src/domain/types.ts';
import { loadConfig } from '../src/config.ts';
import type { SharedData } from '../src/services/records.ts';
import { as, CLIENT_ID, makeApp, PUBLIC_URL, serverConfig, type TestApp } from './helpers.ts';
import { person, startProvider, type FakeProvider } from './oidc-provider.ts';

let provider: FakeProvider;
beforeAll(async () => {
  provider = await startProvider();
});
afterAll(async () => {
  await provider.close();
});

const TODAY = '2026-12-07';

const get = (t: TestApp, url: string, token?: string, lang?: string) =>
  t.app.inject({ method: 'GET', url, headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(lang ? { 'accept-language': lang } : {}) } });

/** Checks what the summary, the feed and the agenda have in common: tokens, roles and 404 without single sign-on. */
async function checkAccess(path: string) {
  const plain = await makeApp({ ...loadConfig({ NODE_ENV: 'test' }), clientDir: null });
  expect((await get(plain, path, 'x')).statusCode).toBe(404);

  const t = await makeApp(serverConfig(provider));
  const noToken = await get(t, path);
  expect(noToken.statusCode).toBe(401);
  expect(noToken.headers['www-authenticate']).toBe('Bearer');
  expect(noToken.headers['cache-control']).toBe('no-store');
  const claims = person('sub-v', 'v@example.com', CLIENT_ID, 'viewer');
  const now = Math.floor(Date.now() / 1000);
  const invalid: Record<string, string> = {
    garbage: 'not.a.token',
    'unknown key': await provider.signWithUnknownKey(claims),
    'wrong issuer': await provider.sign({ ...claims, iss: 'https://elsewhere.example.test' }),
    'wrong audience': await provider.sign({ ...claims, aud: ['suite-portal', 'business-calendar'] }),
    expired: await provider.sign({ ...claims, exp: now - 600, iat: now - 900 }),
  };
  for (const [name, token] of Object.entries(invalid)) {
    const res = await get(t, path, token);
    expect(res.statusCode, name).toBe(401);
    expect(res.headers['www-authenticate'], name).toMatch(/^Bearer error="invalid_token"/);
  }
  // No role in this app (only in another one), and a deactivated user.
  expect((await get(t, path, await provider.sign(person('sub-x', 'x@example.com', CLIENT_ID)))).statusCode).toBe(403);
  const other = person('sub-y', 'y@example.com', CLIENT_ID);
  other.resource_access = { 'business-calendar': { roles: ['admin'] } };
  expect((await get(t, path, await provider.sign(other))).statusCode).toBe(403);
  const ok = await get(t, path, await provider.sign({ ...claims, aud: ['suite-portal', CLIENT_ID] }));
  expect(ok.statusCode, ok.body).toBe(200);
  expect(ok.headers['cache-control']).toBe('no-store');
  expect(t.db.prepare("SELECT role FROM users WHERE email = 'v@example.com'").get()).toEqual({ role: 'viewer' });
  t.db.prepare("UPDATE users SET disabled = 1 WHERE email = 'v@example.com'").run();
  expect((await get(t, path, await provider.sign(claims))).statusCode).toBe(403);
}

const plain = (fields: Partial<PlannedItem> & Pick<PlannedItem, 'name' | 'direction' | 'amount' | 'date'>) => newPlannedItem({ categoryId: null, ...fields });
const MONTHLY = { frequency: 'monthly', interval: 1, until: '', count: 0, weekend: 'none' } as const;

/**
 * A plan from 1 December 2026 for 12 months with 10,000.00 in the bank and a buffer of 8,500.00: rent of 2,000.00 on
 * the 7th of every month (today is the 7th), a sale of 1,000.00 on the 10th, and a tax payment of 9,000.00 in January.
 * The balance falls below the buffer today and below zero on 15 January.
 */
async function plan(t: TestApp) {
  const editor = await as(t, provider, 'editor');
  const data = (await editor.get('/api/data')).json() as SharedData;
  const settings = { ...data.settings, version: 2, openingBalance: 1_000_000, minimumBalance: 850_000, companyName: 'Example Ltd' };
  const rent = plain({ name: 'Workshop rent', direction: 'out', amount: 200_000, date: '2026-12-07', recurrence: MONTHLY, categoryId: 'premises' });
  const sale = plain({ name: 'Kitchen renovation', direction: 'in', amount: 100_000, date: '2026-12-10', categoryId: 'sales' });
  const tax = plain({ name: 'Tax', direction: 'out', amount: 900_000, date: '2027-01-15' });
  const res = await editor.post('/api/changes', { settings, put: { items: [rent, sale, tax] }, base: { 'settings:default': 1 } });
  expect(res.statusCode, res.body).toBe(200);
  return { editor, rent, sale, tax };
}

describe('suite summary', () => {
  it('checks the bearer token and the role, and answers 404 without single sign-on', () => checkAccess('/api/suite/summary'));

  it('shows the cash today, the lowest balance ahead with its date and the next seven days, in both languages', async () => {
    const t = await makeApp(serverConfig(provider), new Date(`${TODAY}T09:00:00`));
    const token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
    await plan(t);

    const en = (await get(t, '/api/suite/summary', token, 'en-GB,en;q=0.8')).json();
    expect(en).toEqual({
      contract: 1,
      app: 'cashflow-planner',
      items: [
        // 10,000 − 2,000 rent today: below the buffer of 8,500.
        { id: 'balance_today', label: 'Cash today (EUR)', value: 8000, tone: 'warning', url: `${PUBLIC_URL}/#/` },
        // Twelve rents, the sale and the tax: 10,000 − 24,000 + 1,000 − 9,000 on 7 November 2027.
        { id: 'lowest_balance', label: 'Lowest balance ahead, 7 Nov 2027 (EUR)', value: -22000, tone: 'danger', url: `${PUBLIC_URL}/#/forecast` },
        { id: 'payments_due', label: 'Payments in the next 7 days (EUR)', value: 2000, tone: 'neutral', url: `${PUBLIC_URL}/#/plan` },
        { id: 'income_due', label: 'Income in the next 7 days (EUR)', value: 1000, tone: 'neutral', url: `${PUBLIC_URL}/#/plan` },
      ],
    });
    const fi = (await get(t, '/api/suite/summary', token, 'fi')).json();
    expect(fi.items.map((i: { label: string }) => i.label)).toEqual([
      'Kassa tänään (EUR)',
      'Pienin saldo jatkossa, 7.11.2027 (EUR)',
      'Maksut seuraavan 7 päivän aikana (EUR)',
      'Tulot seuraavan 7 päivän aikana (EUR)',
    ]);
    for (const item of fi.items) expect(item.id).toMatch(/^[a-z_]+$/);
  });

  it('shows only the cash when the plan has ended, and nothing before anyone has opened the app', async () => {
    const t = await makeApp(serverConfig(provider), new Date('2028-03-01T09:00:00'));
    const token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
    expect((await get(t, '/api/suite/summary', token)).json().items).toEqual([]);
    await as(t, provider, 'viewer').then((c) => c.get('/api/data'));
    t.db.prepare("UPDATE records SET data = json_set(data, '$.openingDate', '2026-12-01') WHERE kind = 'settings'").run();
    const items = (await get(t, '/api/suite/summary', token)).json().items as { id: string; value: number; tone: string }[];
    expect(items.map((i) => i.id)).toEqual(['balance_today', 'payments_due', 'income_due']);
    expect(items[0]).toMatchObject({ value: 0, tone: 'neutral' });
  });
});

describe('suite agenda', () => {
  it('checks the bearer token and the role, and answers 404 without single sign-on', () => checkAccess(`/api/suite/agenda?from=${TODAY}&to=${TODAY}`));

  it('refuses a missing or invalid range', async () => {
    const t = await makeApp(serverConfig(provider));
    const token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
    for (const query of ['', `?from=${TODAY}`, `?from=${TODAY}&to=2026-12-06`, `?from=${TODAY}&to=2027-03-09`, `?from=${TODAY}&to=${TODAY}&tz=Mars/Base`]) {
      expect((await get(t, `/api/suite/agenda${query}`, token)).statusCode, query).toBe(400);
    }
    expect((await get(t, `/api/suite/agenda?from=${TODAY}&to=2027-03-08`, token)).statusCode).toBe(200);
  });

  it('lists the payments and income of the base plan by day, the actual payments and the balance warnings', async () => {
    const t = await makeApp(serverConfig(provider), new Date(`${TODAY}T09:00:00`));
    const { editor, rent, sale, tax } = await plan(t);
    // Actual payments up to 6 December: the forecast uses them instead of the plan.
    const now = new Date().toISOString();
    const paid: Actual = { id: 'paid-1', version: 1, createdAt: now, updatedAt: now, date: '2026-12-03', name: 'Card terminal', direction: 'out', amount: 35_000, categoryId: 'purchases', notes: '', source: 'manual', sourceRef: '' };
    const data = (await editor.get('/api/data')).json() as SharedData;
    await editor.post('/api/changes', { settings: { ...data.settings, actualsThrough: '2026-12-06', version: 3 }, put: { actuals: [paid] }, base: { 'settings:default': 2 } });

    const token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
    const res = await get(t, '/api/suite/agenda?from=2026-12-01&to=2027-01-31&tz=Europe/Helsinki', token);
    expect(res.statusCode, res.body).toBe(200);
    const body = res.json();
    expect(body).toMatchObject({ contract: 1, app: 'cashflow-planner', from: '2026-12-01', to: '2027-01-31' });
    expect(body.items).toEqual([
      { id: 'actual:paid-1', kind: 'agenda', time: '2026-12-03T00:00:00+02:00', allDay: true, title: 'Paid: Card terminal', detail: '€350.00 · Purchases', tone: 'good', url: `${PUBLIC_URL}/#/actuals`, mine: false },
      { id: 'balance:low:2026-12-07', kind: 'agenda', time: '2026-12-07T00:00:00+02:00', allDay: true, title: 'Cash falls below the minimum balance', detail: 'Forecast balance at the end of the day €7,650.00', tone: 'warning', url: `${PUBLIC_URL}/#/forecast`, mine: false },
      { id: `payment:${rent.id}:2026-12-07`, kind: 'agenda', time: '2026-12-07T00:00:00+02:00', allDay: true, title: 'Payment due: Workshop rent', detail: '€2,000.00 · Rent and premises', tone: 'warning', url: `${PUBLIC_URL}/#/plan`, mine: false },
      { id: `payment:${sale.id}:2026-12-10`, kind: 'agenda', time: '2026-12-10T00:00:00+02:00', allDay: true, title: 'Income expected: Kitchen renovation', detail: '€1,000.00 · Sales', tone: 'neutral', url: `${PUBLIC_URL}/#/plan`, mine: false },
      { id: `payment:${rent.id}:2027-01-07`, kind: 'agenda', time: '2027-01-07T00:00:00+02:00', allDay: true, title: 'Payment due: Workshop rent', detail: '€2,000.00 · Rent and premises', tone: 'neutral', url: `${PUBLIC_URL}/#/plan`, mine: false },
      { id: 'balance:negative:2027-01-15', kind: 'agenda', time: '2027-01-15T00:00:00+02:00', allDay: true, title: 'Cash runs out: the balance turns negative', detail: 'Forecast balance at the end of the day -€2,350.00', tone: 'danger', url: `${PUBLIC_URL}/#/forecast`, mine: false },
      { id: `payment:${tax.id}:2027-01-15`, kind: 'agenda', time: '2027-01-15T00:00:00+02:00', allDay: true, title: 'Payment due: Tax', detail: '€9,000.00', tone: 'neutral', url: `${PUBLIC_URL}/#/plan`, mine: false },
    ]);
    for (const item of body.items) expect(item.id).toMatch(/^[a-z0-9_.:-]{1,80}$/);

    // In Finnish, and in another time zone. The names are the plan's own.
    const fi = (await get(t, '/api/suite/agenda?from=2026-12-10&to=2026-12-10&tz=UTC', token, 'fi')).json();
    expect(fi.items).toEqual([expect.objectContaining({ time: '2026-12-10T00:00:00+00:00', title: 'Tulo odotettavissa: Kitchen renovation', detail: expect.stringMatching(/^1\s000,00\s€ · Sales$/) })]);
  });
});

describe('suite feed', () => {
  it('checks the bearer token and the role, and answers 404 without single sign-on', () => checkAccess('/api/suite/feed'));

  it('refuses an invalid date or time zone', async () => {
    const t = await makeApp(serverConfig(provider));
    const token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
    for (const query of ['?date=2026-02-30', '?date=tomorrow', '?date=2026-6-1', '?tz=Mars/Olympus_Mons', '?tz=', '?date=2026-12-07&tz=%2B02:00']) {
      const res = await get(t, `/api/suite/feed${query}`, token);
      expect(res.statusCode, query).toBe(400);
      expect(res.json().error, query).toBe('validation');
    }
    const ok = await get(t, `/api/suite/feed?date=${TODAY}&tz=America/New_York`, token);
    expect(ok.json()).toEqual({ contract: 1, app: 'cashflow-planner', date: TODAY, items: [] });
  });

  it("shows the day's payments and the changes of the plan during the day, grouped by person", async () => {
    const t = await makeApp(serverConfig(provider), new Date(`${TODAY}T08:00:00`));
    await plan(t);
    t.clock.now = new Date(`${TODAY}T09:30:00`);
    const admin = await as(t, provider, 'admin');
    const extra = Array.from({ length: 4 }, (_, i) => plain({ name: `Invoice ${i + 1}`, direction: 'in', amount: 10_000, date: '2027-02-01' }));
    expect((await admin.post('/api/changes', { put: { items: extra } })).statusCode).toBe(200);

    const token = await provider.sign(person('sub-v', 'v@example.com', CLIENT_ID, 'viewer'));
    const feed = (await get(t, `/api/suite/feed?date=${TODAY}&tz=Europe/Helsinki`, token)).json();
    expect(feed.items.map((i: { id: string; title: string; detail?: string; time: string }) => [i.id.replace(/:[0-9a-f-]{36}:/, ':<id>:'), i.time, i.title, i.detail])).toEqual([
      ['balance:low:2026-12-07', '2026-12-07T00:00:00+02:00', 'Cash falls below the minimum balance', 'Forecast balance at the end of the day €8,000.00'],
      ['payment:<id>:2026-12-07', '2026-12-07T00:00:00+02:00', 'Payment due: Workshop rent', '€2,000.00 · Rent and premises'],
      [expect.stringMatching(/^activity:items:\d+$/), '2026-12-07T08:00:00+02:00', 'Planned payments changed: Workshop rent, Kitchen renovation, Tax', 'By Test sub-editor'],
      [expect.stringMatching(/^activity:settings:\d+$/), '2026-12-07T08:00:00+02:00', 'Plan settings changed', 'By Test sub-editor'],
      [expect.stringMatching(/^activity:items:\d+$/), '2026-12-07T09:30:00+02:00', 'Planned payments changed: Invoice 1, Invoice 2, Invoice 3 and 1 more', 'By Test sub-admin'],
    ]);
    for (const item of feed.items) expect(item.id).toMatch(/^[a-z0-9_.:-]{1,80}$/);
    // Another day shows that day's payments only.
    const tenth = (await get(t, '/api/suite/feed?date=2026-12-10&tz=Europe/Helsinki', token, 'fi')).json();
    expect(tenth.items.map((i: { title: string }) => i.title)).toEqual(['Tulo odotettavissa: Kitchen renovation']);
  });
});

// Today on the dashboard: it must show what the app and the card's numbers count, and nothing that the app does not call late.
describe('the same logic as in the app', () => {
  const ROLES = ['viewer', 'editor', 'admin'];
  type Item = { id: string; kind: string; time: string; title: string; detail?: string; tone: string; mine: boolean };
  const tokenOf = (role: string) => provider.sign(person(`sub-${role}`, `${role}@example.com`, CLIENT_ID, role));
  const agenda = async (t: TestApp, token: string, from: string, to: string, scope = '&scope=all') => {
    const res = await get(t, `/api/suite/agenda?from=${from}&to=${to}&tz=Europe/Helsinki${scope}`, token);
    expect(res.statusCode, res.body).toBe(200);
    return res.json().items as Item[];
  };
  const day = (i: Item) => i.time.slice(0, 10);
  const isAlert = (i: Item) => i.id.startsWith('balance:');
  /** The euros of the items, from their details: "€2,000.00 · Rent and premises". */
  const euros = (items: Item[]) => items.reduce((sum, i) => sum + Number(i.detail!.split(' · ')[0]!.replace(/[€,]/g, '')), 0);
  const numbers = async (t: TestApp, token: string) => {
    const items = (await get(t, '/api/suite/summary', token)).json().items as { id: string; value: number; tone: string }[];
    return Object.fromEntries(items.map((i) => [i.id, i]));
  };

  it.each(ROLES)('gives a %s the payments and income that the numbers count, and the same day in the feed', async (role) => {
    const t = await makeApp(serverConfig(provider), new Date(`${TODAY}T09:00:00`));
    await plan(t);
    const token = await tokenOf(role);
    const { payments_due, income_due, balance_today } = await numbers(t, token);
    const week = await agenda(t, token, TODAY, '2026-12-13');
    expect(euros(week.filter((i) => i.title.startsWith('Payment due')))).toBe(payments_due!.value);
    expect(euros(week.filter((i) => i.title.startsWith('Income expected')))).toBe(income_due!.value);
    // The cash is short today, on the card and in the list.
    expect(balance_today!.tone).toBe('warning');
    expect(week.filter((i) => day(i) === TODAY).map((i) => [i.title, i.tone])).toEqual([
      ['Cash falls below the minimum balance', 'warning'],
      ['Payment due: Workshop rent', 'warning'],
    ]);
    const feed = (await get(t, `/api/suite/feed?date=${TODAY}&tz=Europe/Helsinki`, token)).json().items as Item[];
    expect(feed.filter((i) => i.kind === 'agenda')).toEqual(week.filter((i) => day(i) === TODAY));
  });

  it.each(ROLES)('never calls a planned payment late for a %s: the app counts it as paid once its day has passed', async (role) => {
    const t = await makeApp(serverConfig(provider), new Date('2026-12-20T09:00:00'));
    const { editor } = await plan(t);
    const token = await tokenOf(role);
    // Nothing is recorded: the rent of the 7th and the sale of the 10th are in the balance as planned.
    expect((await numbers(t, token)).balance_today!.value).toBe(9000);
    const past = (await agenda(t, token, '2026-12-01', '2026-12-19')).map((i) => [i.title, i.tone]);
    expect(past).toEqual([
      ['Payment due: Workshop rent', 'neutral'],
      ['Income expected: Kitchen renovation', 'neutral'],
    ]);
    // Recorded: the actual payments, done, are there instead.
    const data = (await editor.get('/api/data')).json() as SharedData;
    const now = new Date().toISOString();
    const paid: Actual = { id: 'paid-1', version: 1, createdAt: now, updatedAt: now, date: '2026-12-08', name: 'Workshop rent', direction: 'out', amount: 200_000, categoryId: 'premises', notes: '', source: 'manual', sourceRef: '' };
    const res = await editor.post('/api/changes', { settings: { ...data.settings, actualsThrough: '2026-12-19', version: 3 }, put: { actuals: [paid] }, base: { 'settings:default': 2 } });
    expect(res.statusCode, res.body).toBe(200);
    // Without the sale the cash is below the buffer from the 8th, and still today.
    expect((await agenda(t, token, '2026-12-01', '2026-12-19')).map((i) => [i.title, i.tone])).toEqual([
      ['Paid: Workshop rent', 'good'],
      ['Cash falls below the minimum balance', 'warning'],
    ]);
  });

  it.each(ROLES)('keeps a shortage of cash for a %s while it goes on, and tells of the next one when it is over', async (role) => {
    const t = await makeApp(serverConfig(provider), new Date('2026-12-09T09:00:00'));
    await plan(t);
    const token = await tokenOf(role);
    const alerts = async (scope?: string) => (await agenda(t, token, '2026-12-01', '2027-01-31', scope)).filter(isAlert).map((i) => [i.id, i.tone]);
    // Below the buffer from the 7th until the sale on the 10th.
    expect((await numbers(t, token)).balance_today!.tone).toBe('warning');
    expect(await alerts()).toEqual([['balance:low:2026-12-07', 'warning']]);

    t.clock.now = new Date('2026-12-11T09:00:00');
    expect((await numbers(t, token)).balance_today!.tone).toBe('neutral');
    // The one of the 7th is over. The next begins with the rent of January and turns negative with the tax.
    expect(await alerts()).toEqual([
      ['balance:low:2027-01-07', 'warning'],
      ['balance:negative:2027-01-15', 'danger'],
    ]);
    // Without the scope the same days as before, but what is over is not shown as if it waited for something.
    for (const scope of ['', '&scope=', '&scope=team']) {
      expect(await alerts(scope), scope).toEqual([
        ['balance:low:2026-12-07', 'neutral'],
        ['balance:negative:2027-01-15', 'danger'],
      ]);
    }
  });

  it.each(ROLES)('adds no payments for a %s with the scope: everyone sees the whole plan', async (role) => {
    const t = await makeApp(serverConfig(provider), new Date(`${TODAY}T09:00:00`));
    await plan(t);
    const token = await tokenOf(role);
    const payments = (items: Item[]) => items.filter((i) => !isAlert(i));
    const without = payments(await agenda(t, token, '2026-12-01', '2027-02-28', ''));
    expect(without).toHaveLength(5);
    expect(payments(await agenda(t, token, '2026-12-01', '2027-02-28'))).toEqual(without);
  });

  it('shows nothing late in the example data of the suite unless the cash is short today', async () => {
    const t = await makeApp(serverConfig(provider), new Date(`${TODAY}T09:00:00`));
    const token = await tokenOf('admin');
    const res = await t.app.inject({ method: 'POST', url: '/api/suite/demo?tz=Europe/Helsinki', headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode, res.body).toBe(200);
    const late = (await agenda(t, token, '2026-09-14', '2026-12-06')).filter((i) => i.tone === 'warning' || i.tone === 'danger');
    expect((await numbers(t, token)).balance_today!.tone).toBe('neutral');
    expect(late).toEqual([]);
  });

  it.each(ROLES)('tells a %s which changes of the plan are their own, by the user and not by the name', async (role) => {
    const t = await makeApp(serverConfig(provider), new Date(`${TODAY}T08:00:00`));
    await plan(t);
    const admin = await as(t, provider, 'admin');
    await admin.post('/api/changes', { put: { items: [plain({ name: 'Invoice', direction: 'in', amount: 10_000, date: '2027-02-01' })] } });
    const mine = async (token: string) => {
      const items = (await get(t, `/api/suite/feed?date=${TODAY}&tz=Europe/Helsinki`, token)).json().items as Item[];
      expect(items.filter((i) => i.kind === 'agenda').every((i) => i.mine === false)).toBe(true);
      return items.filter((i) => i.kind === 'activity').map((i) => [i.detail, i.mine]);
    };
    const own = await mine(await tokenOf(role));
    expect(own).toHaveLength(3);
    for (const [detail, is] of own) expect(is, String(detail)).toBe(detail === `By Test sub-${role}`);
    const namesake = await provider.sign({ ...person('sub-other', 'other@example.com', CLIENT_ID, role), name: 'Test sub-editor' });
    expect((await mine(namesake)).every(([, is]) => is === false)).toBe(true);
  });
});

describe('suite notifications', () => {
  const KIND = { id: 'balance_below_minimum', label: 'Cash falls below the minimum balance or zero in the forecast' };
  const notifications = async (t: TestApp, sub: string, role: string, query = '', lang?: string) => {
    const res = await get(t, `/api/suite/notifications${query}`, await provider.sign(person(`sub-${sub}`, `${sub}@example.com`, CLIENT_ID, role)), lang);
    expect(res.statusCode, res.body).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const body = res.json() as { contract: number; app: string; kinds: { id: string; label: string }[]; items: Record<string, string>[] };
    // Every item is of a kind listed in kinds, with an id of the contract's form, and never in the future.
    for (const item of body.items) {
      expect(body.kinds.map((k) => k.id)).toContain(item.kind);
      expect(item.id).toMatch(/^[a-z0-9_.:-]{1,80}$/);
      expect(Date.parse(item.time!)).toBeLessThanOrEqual(t.clock.now.getTime());
    }
    return body;
  };

  it('checks the bearer token and the role, and answers 404 without single sign-on', () => checkAccess('/api/suite/notifications'));

  it('refuses a bad since', async () => {
    const t = await makeApp(serverConfig(provider));
    const token = await provider.sign(person('sub-a', 'a@example.com', CLIENT_ID, 'admin'));
    for (const query of ['yesterday', '2026-12-01', '2026-12-01T00:00:00', '2026-13-01T00:00:00Z', '2026-02-30T00:00:00Z', '2026-12-01T25:00:00Z', '']) {
      const res = await get(t, `/api/suite/notifications?since=${query}`, token);
      expect(res.statusCode, query).toBe(400);
      expect(res.json().error, query).toBe('validation');
    }
    // An offset with "+", also when it was not percent-encoded, and fractions of a second.
    for (const query of ['2026-12-01T00:00:00%2B02:00', '2026-12-01T00:00:00+02:00', '2026-12-01T00:00:00.123Z', '2026-12-01t00:00:00z']) {
      expect((await get(t, `/api/suite/notifications?since=${query}`, token)).statusCode, query).toBe(200);
    }
  });

  it('tells editors and administrators when the forecast cash runs short, but not about their own change', async () => {
    const t = await makeApp(serverConfig(provider), new Date(`${TODAY}T08:00:00`));
    await plan(t);
    const admin = await notifications(t, 'admin', 'admin');
    // 10,000 − 2,000 rent today: below the buffer of 8,500 until the sale on the 10th.
    const low = {
      id: 'balance_below_minimum:2026-12-07',
      kind: 'balance_below_minimum',
      severity: 'warning',
      title: 'Cash below the minimum balance from 7 Dec 2026',
      detail: 'Lowest forecast balance €8,000.00 on 7 Dec 2026',
      time: '2026-12-07T08:00:00+02:00',
      url: `${PUBLIC_URL}/#/forecast`,
    };
    expect(admin).toEqual({ contract: 1, app: 'cashflow-planner', kinds: [KIND], items: [low] });

    // The editor made the change: nothing for them. Viewers cannot change the plan: no kinds at all.
    expect(await notifications(t, 'editor', 'editor')).toMatchObject({ kinds: [KIND], items: [] });
    expect(await notifications(t, 'viewer', 'viewer')).toMatchObject({ kinds: [], items: [] });

    // In Finnish.
    const fi = await notifications(t, 'admin', 'admin', '', 'fi');
    expect(fi.kinds).toEqual([{ id: 'balance_below_minimum', label: 'Ennustettu kassa laskee alle vähimmäissaldon tai nollan' }]);
    expect(fi.items).toEqual([
      { ...low, title: 'Kassa alle vähimmäissaldon 7.12.2026 alkaen', detail: expect.stringMatching(/^Pienin ennustettu saldo 7\.12\.2026: 8\s000,00\s€$/) },
    ]);
    for (const kind of [...fi.kinds, ...admin.kinds]) expect(kind.label.length).toBeLessThanOrEqual(80);

    // The same while nothing changes, also the next day.
    t.clock.now = new Date('2026-12-08T09:00:00');
    expect((await notifications(t, 'admin', 'admin')).items).toEqual([low]);

    // Nothing before since.
    expect((await notifications(t, 'admin', 'admin', '?since=2026-12-07T06:00:00Z')).items).toEqual([low]);
    expect((await notifications(t, 'admin', 'admin', '?since=2026-12-07T06:00:01Z')).items).toEqual([]);
  });

  it('is new again after someone changes the plan and the cash is still short, and follows the next shortage', async () => {
    const t = await makeApp(serverConfig(provider), new Date(`${TODAY}T08:00:00`));
    const { editor } = await plan(t);
    t.clock.now = new Date(`${TODAY}T10:00:00`);
    const admin = await as(t, provider, 'admin');
    const data = (await editor.get('/api/data')).json() as SharedData;
    expect((await admin.post('/api/changes', { settings: { ...data.settings, companyName: 'Example Oy' }, base: { 'settings:default': 2 } })).statusCode).toBe(200);

    // The same id with a later time: the editor now hears of it, the administrator who changed the plan does not.
    const again = { id: 'balance_below_minimum:2026-12-07', time: '2026-12-07T10:00:00+02:00', severity: 'warning' };
    expect((await notifications(t, 'editor', 'editor')).items).toEqual([expect.objectContaining(again)]);
    expect((await notifications(t, 'boss', 'admin')).items).toEqual([expect.objectContaining(again)]);
    expect((await notifications(t, 'admin', 'admin')).items).toEqual([]);

    // After the sale on the 10th the first shortage is over; the next one turns negative on 15 January.
    t.clock.now = new Date('2026-12-11T09:00:00');
    expect((await notifications(t, 'editor', 'editor')).items).toEqual([
      {
        id: 'balance_below_minimum:2027-01-07',
        kind: 'balance_below_minimum',
        severity: 'danger',
        title: 'Cash runs out: the balance is negative from 15 Jan 2027',
        detail: 'Lowest forecast balance -€22,000.00 on 7 Nov 2027',
        time: '2026-12-07T10:00:00+02:00',
        url: `${PUBLIC_URL}/#/forecast`,
      },
    ]);

    // Thirty days without a change: older than the default since.
    t.clock.now = new Date('2027-01-08T09:00:00');
    expect((await notifications(t, 'editor', 'editor')).items).toEqual([]);
    expect((await notifications(t, 'editor', 'editor', '?since=2026-12-01T00:00:00Z')).items).toHaveLength(1);
  });

  it('sends nothing without a shortage, before anyone has opened the app, or for a change time in the future', async () => {
    const t = await makeApp(serverConfig(provider), new Date(`${TODAY}T08:00:00`));
    expect((await notifications(t, 'admin', 'admin')).items).toEqual([]);
    const editor = await as(t, provider, 'editor');
    const data = (await editor.get('/api/data')).json() as SharedData;
    const settings = { ...data.settings, openingBalance: 1_000_000, minimumBalance: 500_000 };
    expect((await editor.post('/api/changes', { settings, base: { 'settings:default': 1 } })).statusCode).toBe(200);
    expect((await notifications(t, 'admin', 'admin')).items).toEqual([]);

    // A change time after now (a clock that went back) is not sent.
    const short = await makeApp(serverConfig(provider), new Date(`${TODAY}T08:00:00`));
    await plan(short);
    expect((await notifications(short, 'admin', 'admin')).items).toHaveLength(1);
    short.db.prepare("UPDATE records SET updated_at = '2026-12-07T09:00:00.000Z' WHERE kind = 'settings'").run();
    expect((await notifications(short, 'admin', 'admin')).items).toEqual([]);
  });
});
