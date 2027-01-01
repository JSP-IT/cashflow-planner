// The payments recorded in Invoicing (SUITE_RECORDED_PAYMENTS_URL): this app's server asks them with the person's own
// token, checks the answer and never changes the plan by itself. A fake fetch plays Invoicing. No network access.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig } from '../src/config.ts';
import { openDatabase } from '../src/db/database.ts';
import { MAX_RECORDED_PAYMENTS, readRecordedPayments, receivedRange } from '../src/services/received-payments.ts';
import type { Actual, ReceivedAnswer } from '../src/shared.ts';
import { CLIENT_ID, serverConfig, signIn, type Client, type TestApp } from './helpers.ts';
import { person, startProvider, type FakeProvider } from './oidc-provider.ts';

const URL_OF = 'http://invoices:8080';
const NOW = new Date('2026-12-07T09:00:00');

const payment = (extra: Record<string, unknown> = {}) => ({
  id: 'payment:0b1e7c1a',
  source: 'invoice:31',
  direction: 'in',
  date: '2026-12-04',
  amount: '125.50',
  title: 'Invoice 31',
  counterparty: 'Example Oy',
  url: 'https://invoices.example.test/invoices/31',
  ...extra,
});
const body = (items: unknown[], extra: Record<string, unknown> = {}) => ({ contract: 1, app: 'invoicing', name: 'Invoicing', currency: 'EUR', more: false, items, ...extra });
const checked = { id: 'payment:0b1e7c1a', source: 'invoice:31', direction: 'in', date: '2026-12-04', amount: 12_550, title: 'Invoice 31', counterparty: 'Example Oy', url: 'https://invoices.example.test/invoices/31' };

let provider: FakeProvider;
let asked: { url: URL; headers: Record<string, string> }[] = [];
let answer: { status: number; body?: unknown } = { status: 200, body: body([payment()]) };

beforeAll(async () => {
  provider = await startProvider();
});
afterAll(() => provider.close());
beforeEach(() => {
  asked = [];
  answer = { status: 200, body: body([payment()]) };
});

const invoicing: typeof fetch = async (input, init) => {
  asked.push({ url: new URL(String(input)), headers: init?.headers as Record<string, string> });
  if (answer.status === 0) throw new TypeError('fetch failed');
  return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status });
};

async function makeApp(env: Record<string, string> = { SUITE_RECORDED_PAYMENTS_URL: URL_OF }): Promise<TestApp> {
  const config = serverConfig(provider, { SUITE_URL: '', ...env });
  const db = openDatabase(':memory:');
  const clock = { now: NOW };
  return { app: await buildApp({ config, db, now: () => clock.now, fetch: invoicing }), db, config, clock };
}

let seq = 0;
async function enter(t: TestApp, role = 'editor'): Promise<Client> {
  const n = ++seq;
  const { client } = await signIn(t, provider, person(`rp-${n}`, `rp${n}@example.com`, CLIENT_ID, role), { tokens: { accessToken: `rp-access-${n}`, refreshToken: `rp-refresh-${n}`, expiresIn: 7200 } });
  return client;
}

async function received(client: Client, refresh = false): Promise<ReceivedAnswer> {
  const res = await client.get(`/api/received-payments${refresh ? '?refresh=1' : ''}`);
  expect(res.statusCode, res.body).toBe(200);
  expect(res.headers['cache-control']).toBe('no-store');
  return res.json() as ReceivedAnswer;
}

describe('the setting and the days', () => {
  it('is an address, and off without single sign-on', () => {
    const sso = { NODE_ENV: 'test', OIDC_ISSUER: 'https://id.example.test', OIDC_CLIENT_SECRET: 'x', PUBLIC_URL: 'https://cashflow.example.test' };
    expect(loadConfig({ ...sso, SUITE_RECORDED_PAYMENTS_URL: 'http://invoices:8080/' }).suiteRecordedPaymentsUrl).toBe(URL_OF);
    expect(loadConfig(sso).suiteRecordedPaymentsUrl).toBeNull();
    expect(loadConfig({ SUITE_RECORDED_PAYMENTS_URL: URL_OF }).suiteRecordedPaymentsUrl).toBeNull();
    expect(() => loadConfig({ ...sso, SUITE_RECORDED_PAYMENTS_URL: 'ftp://invoices' })).toThrow(/SUITE_RECORDED_PAYMENTS_URL must start with/);
  });

  it('run from the plan’s opening date to today, at most 731 days back', () => {
    expect(receivedRange('2026-12-01', '2026-12-07')).toEqual({ from: '2026-12-01', to: '2026-12-07' });
    expect(receivedRange('2026-12-07', '2026-12-07')).toEqual({ from: '2026-12-07', to: '2026-12-07' });
    expect(receivedRange('2020-01-01', '2026-12-07')).toEqual({ from: '2024-12-06', to: '2026-12-07' });
    expect(receivedRange('2026-12-08', '2026-12-07')).toBeNull();
  });
});

describe('GET /api/received-payments', () => {
  it('asks with the person’s own token and language, and keeps the answer for a while', async () => {
    const t = await makeApp();
    const client = await enter(t);
    client.lang = 'fi';
    expect((await client.get('/api/auth/status')).json()).toMatchObject({ receivedPayments: true, linkedPayments: false });
    const first = await received(client);
    expect(first).toEqual({ state: 'ok', app: 'invoicing', name: 'Laskutus', currency: 'EUR', range: { from: '2026-12-01', to: '2026-12-07' }, partial: false, payments: [checked] });
    expect(asked).toHaveLength(1);
    expect(asked[0]!.url.href).toBe(`${URL_OF}/api/suite/recorded-payments?from=2026-12-01&to=2026-12-07`);
    expect(asked[0]!.headers).toMatchObject({ Authorization: `Bearer rp-access-${seq}`, 'Accept-Language': 'fi' });

    answer.body = body([]);
    expect((await received(client)).payments).toHaveLength(1);
    expect((await received(client, true)).payments).toHaveLength(1);
    t.clock.now = new Date(NOW.getTime() + 11_000);
    expect((await received(client)).payments).toHaveLength(1);
    expect((await received(client, true)).payments).toHaveLength(0);
    expect(asked).toHaveLength(2);
    // What one person was told is never given to another.
    await received(await enter(t));
    expect(asked).toHaveLength(3);
    // The plan itself is as it was.
    expect((await client.get('/api/data')).json().actuals).toEqual([]);
  });

  it('is only for those who may change the plan, and hidden without the setting', async () => {
    const t = await makeApp();
    expect((await t.app.inject({ method: 'GET', url: '/api/received-payments' })).statusCode).toBe(401);
    expect((await (await enter(t, 'viewer')).get('/api/received-payments')).statusCode).toBe(403);
    const without = await enter(await makeApp({}));
    expect((await without.get('/api/auth/status')).json()).toMatchObject({ receivedPayments: false });
    expect((await without.get('/api/received-payments')).statusCode).toBe(404);
    expect(asked).toHaveLength(0);
  });

  it('tells how the app answered, and asks again after a failure', async () => {
    const t = await makeApp();
    const client = await enter(t);
    const states: [number, string][] = [
      [0, 'unavailable'],
      [500, 'unavailable'],
      [401, 'sign_in'],
      [200, 'unavailable'],
    ];
    for (const [status, state] of states) {
      answer = { status, body: { contract: 1, app: 'invoicing' } };
      expect(await received(client), `${status}`).toMatchObject({ state, app: null, name: 'Invoicing', partial: false, payments: [] });
    }
    expect(asked).toHaveLength(states.length);
    for (const [status, state] of [[403, 'forbidden'], [404, 'unsupported']] as const) {
      answer = { status };
      t.clock.now = new Date(t.clock.now.getTime() + 11_000);
      expect(await received(client, true)).toMatchObject({ state, payments: [] });
    }
    answer = { status: 200, body: body([payment()], { currency: 'SEK' }) };
    t.clock.now = new Date(t.clock.now.getTime() + 11_000);
    expect(await received(client, true)).toMatchObject({ state: 'currency', currency: 'SEK', payments: [] });
  });
});

describe('the answer of Invoicing', () => {
  const range = { from: '2026-12-01', to: '2026-12-07' };
  const read = (items: unknown[], extra = {}) => readRecordedPayments(body(items, extra), range, (_app, url) => (typeof url === 'string' ? url : null));

  it('is checked: what is not valid is left out, and the answer is then not whole', () => {
    expect(read([payment()])).toEqual({ app: 'invoicing', name: 'Invoicing', currency: 'EUR', partial: false, payments: [checked] });
    const bad = [
      { id: 'payment 1' },
      { id: null },
      { source: '' },
      { direction: 'both' },
      { date: '2026-11-30' },
      { date: '2026-12-08' },
      { date: '4.12.2026' },
      { amount: '0.00' },
      { amount: '-5.00' },
      { amount: 125.5 },
      { title: ' ' },
      { counterparty: 7 },
    ];
    for (const extra of bad) expect(read([payment({ id: 'payment:2', ...extra }), payment()]), JSON.stringify(extra)).toMatchObject({ partial: true, payments: [checked] });
    expect(read([payment(), payment()])).toMatchObject({ partial: true, payments: [checked] });
    expect(read([payment()], { more: true })!.partial).toBe(true);
    const many = Array.from({ length: MAX_RECORDED_PAYMENTS + 1 }, (_, i) => payment({ id: `payment:${i}` }));
    expect(read(many)).toMatchObject({ partial: true });
    expect(read(many)!.payments).toHaveLength(MAX_RECORDED_PAYMENTS);
  });

  it('is refused when it is something else', () => {
    for (const other of [null, [], { ...body([]), contract: 2 }, { ...body([]), app: 'In voicing' }, { ...body([]), currency: 'euro' }, { ...body([]), items: {} }, { ...body([]), more: undefined }]) {
      expect(readRecordedPayments(other, range, () => null)).toBeNull();
    }
  });
});

describe('a payment in the plan', () => {
  const actual = (id: string, extra: Partial<Actual> = {}): Actual => ({
    id,
    version: 1,
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    date: '2026-12-04',
    name: 'Invoice 31',
    direction: 'in',
    amount: 12_550,
    categoryId: null,
    notes: '',
    source: 'suite',
    sourceRef: 'invoice:31',
    payment: { app: 'invoicing', id: 'payment:0b1e7c1a', source: 'invoice:31', date: '2026-12-04' },
    ...extra,
  });

  it('is there once, also when two people record it at the same time', async () => {
    const t = await makeApp();
    const [first, second] = [await enter(t), await enter(t)];
    expect((await first.post('/api/changes', { put: { actuals: [actual('a')] } })).statusCode).toBe(200);
    const again = await second.post('/api/changes', { put: { actuals: [actual('b')] } });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ error: 'conflict', reason: 'payment' });
    expect((await second.post('/api/changes', { put: { actuals: [actual('c', { payment: { ...actual('c').payment!, id: 'payment:other' } })] } })).statusCode).toBe(200);
    expect((await second.post('/api/changes', { put: { actuals: [actual('d', { payment: { ...actual('d').payment!, id: 'not an id' } })] } })).json()).toMatchObject({ path: 'actuals[0].payment.id' });
    const data = (await first.get('/api/data')).json() as { actuals: Actual[] };
    expect(data.actuals.map((a) => a.id)).toEqual(['a', 'c']);
    expect(data.actuals[0]!.payment).toEqual(actual('a').payment);
    // Deleting the entry makes the payment free again.
    expect((await first.post('/api/changes', { remove: { actuals: ['a'] }, put: { actuals: [actual('b')] } })).statusCode).toBe(200);
  });
});
