// Expected payments from other Business Suite apps (SUITE_CASHFLOW_URLS, suite issues #36 and #37): this app's
// server asks the cashflow endpoints of fake Quotation Calculator and Contract Reminder apps (local HTTP servers that
// follow the contract) with the person's own token. No network access.
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { loadConfig, type Config } from '../src/config.ts';
import { MIGRATIONS } from '../src/db/migrations.ts';
import { migrate, openDatabase } from '../src/db/database.ts';
import { DatabaseSync } from 'node:sqlite';
import { SESSION_COOKIE, sessionProviderTokens, setSessionProviderTokens } from '../src/auth/sessions.ts';
import { OIDC_COOKIE } from '../src/routes/sso.ts';
import { amountCents, askedRange, cashflowRange, CASHFLOW_FORCE_MIN_MS, CASHFLOW_REFRESH_MS, MAX_CASHFLOW_ITEMS, MAX_COVERS, readCashflow } from '../src/services/suite-cashflow.ts';
import { appOrigins, itemLink } from '../src/services/suite-calls.ts';
import type { LinkedAnswer, SourceLink } from '../src/shared.ts';
import { linkedLines } from '../../src/forecast/linked.ts';
import { Client, CLIENT_ID, PUBLIC_URL, type TestApp } from './helpers.ts';
import { person, startProvider, type FakeProvider, type IssuedTokens } from './oidc-provider.ts';

interface Received {
  path: string;
  query: URLSearchParams;
  headers: IncomingMessage['headers'];
}
type Answer = { status: number; body?: unknown; raw?: string };

/** A fake app with a cashflow endpoint: answers with `answer(query, token)` and records what it was asked. */
interface FakeApp {
  url: string;
  received: Received[];
  answer: (query: URLSearchParams, token: string) => Answer;
  close(): Promise<void>;
}

async function startApp(): Promise<FakeApp> {
  const fake: FakeApp = {
    url: '',
    received: [],
    answer: () => ({ status: 404, body: { error: 'not_found', message: 'Not found' } }),
    close: async () => undefined,
  };
  const server: Server = createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      const url = new URL(req.url ?? '/', 'http://localhost');
      fake.received.push({ path: url.pathname, query: url.searchParams, headers: req.headers });
      const answer =
        url.pathname === '/api/suite/cashflow' && req.method === 'GET'
          ? fake.answer(url.searchParams, String(req.headers.authorization ?? '').replace(/^Bearer /, ''))
          : { status: 404, body: { error: 'not_found', message: 'Not found' } };
      res.writeHead(answer.status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(answer.raw ?? JSON.stringify(answer.body ?? {}));
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  fake.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  fake.close = () => new Promise<void>((resolve) => server.close(() => resolve()));
  return fake;
}

/** Quotation Calculator's answer: a sent quotation (no probability) and an accepted one, both expected income. */
const quotes = (base: string, extra: Record<string, unknown> = {}) => ({
  contract: 1,
  app: 'quotation-calculator',
  currency: 'EUR',
  items: [
    {
      id: 'quotation:41',
      source: 'quotation:41',
      direction: 'in',
      date: '2027-02-14',
      amount: '12400.00',
      vat: '2400.00',
      title: 'Kitchen renovation',
      counterparty: 'Example Homes Oy',
      status: 'sent',
      probability: null,
      url: `${base}/quotations/41`,
    },
    {
      id: 'quotation:38',
      source: 'quotation:38',
      direction: 'in',
      date: '2027-01-10',
      amount: '3100.50',
      vat: null,
      title: 'Bathroom tiles',
      counterparty: 'Example Builders Ltd',
      status: 'accepted',
      probability: null,
      url: `${base}/quotations/38`,
    },
  ],
  ...extra,
});

/** Contract Reminder's answer: a monthly lease, expanded into its payments. */
const contracts = (base: string, months = ['2027-01-01', '2027-02-01', '2027-03-01']) => ({
  contract: 1,
  app: 'contract-reminder',
  currency: 'EUR',
  items: months.map((date) => ({
    id: `contract:17:${date}`,
    source: 'contract:17',
    direction: 'out',
    date,
    amount: '1240.00',
    vat: '240.00',
    title: 'Office lease',
    counterparty: 'Example Properties Oy',
    status: 'active',
    probability: null,
    url: `${base}/contracts/17`,
  })),
});

let provider: FakeProvider;
let quoteApp: FakeApp;
let contractApp: FakeApp;

beforeAll(async () => {
  provider = await startProvider();
  quoteApp = await startApp();
  contractApp = await startApp();
});
afterAll(async () => {
  await Promise.all([provider.close(), quoteApp.close(), contractApp.close()]);
});
afterEach(() => {
  for (const a of [quoteApp, contractApp]) {
    a.received.length = 0;
    a.answer = () => ({ status: 404, body: { error: 'not_found', message: 'Not found' } });
  }
  provider.tokenRequests.length = 0;
});

const NOW = new Date('2026-12-07T09:00:00');

function config(env: Record<string, string> = {}): Config {
  return {
    ...loadConfig({
      NODE_ENV: 'test',
      OIDC_ISSUER: provider.issuer,
      OIDC_CLIENT_SECRET: 'test-secret',
      PUBLIC_URL,
      SUITE_CASHFLOW_URLS: `${quoteApp.url},${contractApp.url}`,
      ...env,
    }),
    clientDir: null,
    cookieSecure: false,
  };
}

async function makeCashflowApp(env: Record<string, string> = {}): Promise<TestApp> {
  const c = config(env);
  const db = openDatabase(':memory:');
  const clock = { now: NOW };
  const app = await buildApp({ config: c, db, now: () => clock.now });
  return { app, db, config: c, clock };
}

let seq = 0;
/** Signs in by single sign-on with `role`; the provider issues tokens that last two hours. */
async function signIn(t: TestApp, role = 'editor', tokens?: Partial<IssuedTokens>) {
  const n = ++seq;
  const issued: IssuedTokens = { accessToken: `cf-access-${n}`, refreshToken: `cf-refresh-${n}`, expiresIn: 7200, ...tokens };
  const start = await t.app.inject({ method: 'GET', url: '/auth/oidc/login?next=/' });
  const q = new URL(String(start.headers.location)).searchParams;
  const stateCookie = ([] as string[]).concat(start.headers['set-cookie'] ?? []).find((c) => c.startsWith(`${OIDC_COOKIE}=`))!;
  const idToken = await provider.sign({ ...person(`cf-sub-${n}`, `cf${n}@example.com`, CLIENT_ID, role), nonce: q.get('nonce') });
  provider.expectCode(`cf-code-${n}`, idToken, q.get('code_challenge')!, issued);
  const callback = await t.app.inject({
    method: 'GET',
    url: `/auth/oidc/callback?code=cf-code-${n}&state=${encodeURIComponent(q.get('state')!)}`,
    headers: { cookie: stateCookie.split(';')[0]! },
  });
  expect(callback.statusCode, callback.body).toBe(303);
  const session = ([] as string[]).concat(callback.headers['set-cookie'] ?? []).find((c) => c.startsWith(`${SESSION_COOKIE}=`))!;
  const client = new Client(t.app);
  client.cookie = session.split(';')[0]!;
  return { client, issued, sessionToken: client.cookie.slice(`${SESSION_COOKIE}=`.length) };
}

async function linked(client: Client, refresh = false): Promise<LinkedAnswer> {
  const res = await client.get(`/api/linked-payments${refresh ? '?refresh=1' : ''}`);
  expect(res.statusCode, res.body).toBe(200);
  expect(res.headers['cache-control']).toBe('no-store');
  return res.json() as LinkedAnswer;
}

const sourceOf = (answer: LinkedAnswer, app: string) => answer.sources.find((s) => s.app === app)!;

describe('SUITE_CASHFLOW_URLS', () => {
  const base = { OIDC_ISSUER: 'https://auth.example.test', OIDC_CLIENT_SECRET: 's', PUBLIC_URL };
  it('is a comma-separated list of base URLs, off without single sign-on', () => {
    expect(loadConfig({ ...base, SUITE_CASHFLOW_URLS: ' http://quotes:8080/ , http://contracts:8080,,http://quotes:8080' }).suiteCashflowUrls).toEqual([
      'http://quotes:8080',
      'http://contracts:8080',
    ]);
    expect(loadConfig(base).suiteCashflowUrls).toEqual([]);
    expect(loadConfig({ SUITE_CASHFLOW_URLS: 'http://quotes:8080' }).suiteCashflowUrls).toEqual([]);
  });

  it('fails start-up with a clear message for a URL that is not http(s), or too many', () => {
    expect(() => loadConfig({ ...base, SUITE_CASHFLOW_URLS: 'http://quotes:8080,ftp://contracts' })).toThrow(/SUITE_CASHFLOW_URLS must start with https:\/\/ or http:\/\//);
    expect(() => loadConfig({ ...base, SUITE_CASHFLOW_URLS: 'http://quotes:8080?x=1' })).toThrow(/SUITE_CASHFLOW_URLS must not have a query/);
    const many = Array.from({ length: 21 }, (_, i) => `http://app${i}:8080`).join(',');
    expect(() => loadConfig({ ...base, SUITE_CASHFLOW_URLS: many })).toThrow(/at most 20 apps/);
  });
});

describe('the days asked', () => {
  const plan = { openingDate: '2026-12-01', horizonMonths: 12, actualsThrough: '' };
  it('run from the opening date, or the day after the actuals, to the end of the forecast, at most 731 days on', () => {
    expect(cashflowRange(plan)).toEqual({ from: '2026-12-01', to: '2027-11-30' });
    expect(cashflowRange({ ...plan, actualsThrough: '2026-12-06' })).toEqual({ from: '2026-12-07', to: '2027-11-30' });
    expect(cashflowRange({ ...plan, actualsThrough: '2026-11-30' })).toEqual({ from: '2026-12-01', to: '2027-11-30' });
    // `to` at most 731 days after `from`, as the providers read the limit.
    expect(cashflowRange({ ...plan, horizonMonths: 36 })).toEqual({ from: '2026-12-01', to: '2028-12-01' });
    expect(cashflowRange({ ...plan, openingDate: '2027-01-01', horizonMonths: 36 })).toEqual({ from: '2027-01-01', to: '2029-01-01' });
    expect(cashflowRange({ ...plan, actualsThrough: '2027-11-30' })).toBeNull();
  });
  it('start from yesterday when the actuals are recorded over today, for open invoices dated today', () => {
    const asked = (from: string, to = '2027-11-30', today = '2026-12-07', opening = plan.openingDate) => askedRange({ from, to }, opening, today);
    expect(asked('2026-12-06')).toEqual({ from: '2026-12-06', to: '2027-11-30' });
    expect(asked('2026-12-08')).toEqual({ from: '2026-12-06', to: '2027-11-30' });
    expect(asked('2027-02-01')).toEqual({ from: '2026-12-06', to: '2027-11-30' });
    // Never from before the plan, and at most 731 days.
    expect(asked('2026-12-08', '2027-11-30', '2026-12-07', '2026-12-07')).toEqual({ from: '2026-12-07', to: '2027-11-30' });
    expect(asked('2026-12-10', '2026-12-31', '2026-12-07', '2026-12-10')).toEqual({ from: '2026-12-10', to: '2026-12-31' });
    expect(asked('2026-12-08', '2028-12-08')).toEqual({ from: '2026-12-06', to: '2028-12-06' });
    expect(asked('2029-01-01', '2029-11-30')).toEqual({ from: '2029-01-01', to: '2029-11-30' });
  });
});

describe('without the feature', () => {
  it('is hidden without SUITE_CASHFLOW_URLS: no tokens kept, 404', async () => {
    const t = await makeCashflowApp({ SUITE_CASHFLOW_URLS: '' });
    const { client, sessionToken } = await signIn(t);
    expect((await client.get('/api/auth/status')).json()).toMatchObject({ linkedPayments: false });
    expect(sessionProviderTokens(t.db, sessionToken)).toBeNull();
    const res = await client.get('/api/linked-payments');
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: 'not_found' });
    expect(quoteApp.received).toHaveLength(0);
  });

  it('is on with SUITE_CASHFLOW_URLS alone (no SUITE_URL): the tokens are kept', async () => {
    const t = await makeCashflowApp();
    const { client, sessionToken } = await signIn(t);
    expect((await client.get('/api/auth/status')).json()).toMatchObject({ linkedPayments: true, suiteBar: false });
    expect(sessionProviderTokens(t.db, sessionToken)).not.toBeNull();
  });

  it('answers 401 to nobody signed in, and 404 in local mode', async () => {
    const t = await makeCashflowApp();
    const anonymous = await t.app.inject({ method: 'GET', url: '/api/linked-payments' });
    expect(anonymous.statusCode).toBe(401);
    const local = await buildApp({ config: { ...loadConfig({ NODE_ENV: 'test', SUITE_CASHFLOW_URLS: quoteApp.url }), clientDir: null }, db: null });
    expect((await local.inject({ method: 'GET', url: '/api/linked-payments' })).statusCode).toBe(404);
    expect(quoteApp.received).toHaveLength(0);
  });
});

describe('asking the apps', () => {
  it('asks every app in parallel with the person’s token and language, for the plan’s days, and checks the answers', async () => {
    const t = await makeCashflowApp();
    const { client, issued } = await signIn(t, 'viewer');
    quoteApp.answer = () => ({ status: 200, body: quotes(quoteApp.url) });
    contractApp.answer = () => ({ status: 200, body: contracts(contractApp.url) });
    client.lang = 'fi';
    const answer = await linked(client);
    expect(answer.range).toEqual({ from: '2026-12-01', to: '2027-11-30' });
    expect(answer.signIn).toBe(false);
    for (const fake of [quoteApp, contractApp]) {
      expect(fake.received).toHaveLength(1);
      const r = fake.received[0]!;
      expect(r.path).toBe('/api/suite/cashflow');
      expect(Object.fromEntries(r.query)).toEqual({ from: '2026-12-01', to: '2027-11-30' });
      expect(r.headers.authorization).toBe(`Bearer ${issued.accessToken}`);
      expect(r.headers['accept-language']).toBe('fi');
      expect(r.headers.cookie).toBeUndefined();
    }
    expect(answer.sources.map((s) => [s.app, s.name, s.state, s.currency, s.stale])).toEqual([
      ['quotation-calculator', 'Tarjouslaskuri', 'ok', 'EUR', false],
      ['contract-reminder', 'Sopimusmuistuttaja', 'ok', 'EUR', false],
    ]);
    const q = sourceOf(answer, 'quotation-calculator');
    expect(q.fetchedAt).toBe(NOW.toISOString());
    // In date order; amounts in cents.
    expect(q.items).toEqual([
      {
        id: 'quotation:38',
        source: 'quotation:38',
        direction: 'in',
        date: '2027-01-10',
        amount: 310_050,
        vat: null,
        title: 'Bathroom tiles',
        counterparty: 'Example Builders Ltd',
        status: 'accepted',
        probability: null,
        url: `${quoteApp.url}/quotations/38`,
      },
      expect.objectContaining({ id: 'quotation:41', amount: 1_240_000, vat: 240_000, status: 'sent', probability: null }),
    ]);
    expect(sourceOf(answer, 'contract-reminder').items.map((i) => [i.date, i.direction, i.amount, i.source])).toEqual([
      ['2027-01-01', 'out', 124_000, 'contract:17'],
      ['2027-02-01', 'out', 124_000, 'contract:17'],
      ['2027-03-01', 'out', 124_000, 'contract:17'],
    ]);
    expect(JSON.stringify(answer)).not.toContain(issued.accessToken);
  });

  it('keeps the answers for 5 minutes per person; a refresh asks again (at most every 10 seconds)', async () => {
    const t = await makeCashflowApp();
    const first = await signIn(t);
    const second = await signIn(t);
    quoteApp.answer = () => ({ status: 200, body: quotes(quoteApp.url) });
    contractApp.answer = () => ({ status: 200, body: contracts(contractApp.url) });
    await linked(first.client);
    await linked(first.client);
    expect(quoteApp.received).toHaveLength(1);
    // Another person asks for themselves: they may see other records.
    await linked(second.client);
    expect(quoteApp.received).toHaveLength(2);
    expect(quoteApp.received[1]!.headers.authorization).toBe(`Bearer ${second.issued.accessToken}`);
    // A refresh right away uses the answer just given.
    await linked(first.client, true);
    expect(quoteApp.received).toHaveLength(2);
    t.clock.now = new Date(NOW.getTime() + CASHFLOW_FORCE_MIN_MS);
    await linked(first.client, true);
    expect(quoteApp.received).toHaveLength(3);
    t.clock.now = new Date(NOW.getTime() + CASHFLOW_FORCE_MIN_MS + CASHFLOW_REFRESH_MS);
    await linked(first.client);
    expect(quoteApp.received).toHaveLength(4);
    expect(contractApp.received).toHaveLength(4);
    // Another language or other days are asked at once.
    first.client.lang = 'fi';
    await linked(first.client);
    expect(quoteApp.received).toHaveLength(5);
  });

  it('asks for the new days when the plan’s dates change', async () => {
    const t = await makeCashflowApp();
    const { client } = await signIn(t);
    quoteApp.answer = () => ({ status: 200, body: quotes(quoteApp.url) });
    contractApp.answer = () => ({ status: 200, body: contracts(contractApp.url) });
    await linked(client);
    const data = (await client.get('/api/data')).json();
    const saved = await client.post('/api/changes', { settings: { ...data.settings, actualsThrough: '2027-01-31' }, base: { 'settings:default': data.settings.version } });
    expect(saved.statusCode, saved.body).toBe(200);
    const answer = await linked(client);
    expect(answer.range).toEqual({ from: '2027-02-01', to: '2027-11-30' });
    // Asked from yesterday for the open invoices; the other payments of the recorded days are left out.
    expect(Object.fromEntries(quoteApp.received[1]!.query)).toEqual({ from: '2026-12-06', to: '2027-11-30' });
    expect(answer.sources.flatMap((s) => s.items.map((i) => i.date))).toEqual(['2027-02-14', '2027-02-01', '2027-03-01']);
  });

  it('keep an overdue invoice in the forecast when the actuals are recorded through today', async () => {
    const t = await makeCashflowApp({ SUITE_CASHFLOW_URLS: contractApp.url });
    const { client } = await signIn(t);
    const invoice = { id: 'invoice:31', source: 'invoice:31', direction: 'in', date: '2026-12-07', amount: '500.00', vat: null, title: '2026-0031 Example Homes Oy', counterparty: 'Example Homes Oy', status: 'overdue', probability: null, url: null };
    // As Invoicing answers: only what is dated within the days asked.
    contractApp.answer = (query) => ({ status: 200, body: { contract: 1, app: 'invoicing', currency: 'EUR', covers: [], items: [invoice, { ...invoice, id: 'x:1', source: 'x:1', status: 'accepted' }].filter((i) => i.date >= query.get('from')! && i.date <= query.get('to')!) } });
    const through = async (actualsThrough: string) => {
      const data = (await client.get('/api/data')).json();
      expect((await client.post('/api/changes', { settings: { ...data.settings, actualsThrough }, base: { 'settings:default': data.settings.version } })).statusCode).toBe(200);
      const answer = await linked(client);
      return { from: answer.range!.from, items: answer.sources[0]!.items.map((i) => [i.id, i.date]) };
    };
    expect(await through('2026-12-06')).toEqual({ from: '2026-12-07', items: [['invoice:31', '2026-12-07'], ['x:1', '2026-12-07']] });
    expect(await through('2026-12-07')).toEqual({ from: '2026-12-08', items: [['invoice:31', '2026-12-08']] });
    // The last known answer keeps it too, on the first day after the recorded ones.
    contractApp.answer = () => ({ status: 503, body: {} });
    t.clock.now = new Date(t.clock.now.getTime() + CASHFLOW_REFRESH_MS);
    expect(await through('2026-12-20')).toEqual({ from: '2026-12-21', items: [['invoice:31', '2026-12-21']] });
    expect(sourceOf(await linked(client), 'invoicing')).toMatchObject({ state: 'unavailable', stale: true });
  });

  it('shows the other apps when one is down, with the last known items and their time', async () => {
    const t = await makeCashflowApp();
    const { client } = await signIn(t);
    quoteApp.answer = () => ({ status: 200, body: quotes(quoteApp.url) });
    contractApp.answer = () => ({ status: 200, body: contracts(contractApp.url) });
    await linked(client);
    // Contract Reminder breaks: the last known payments stay, marked as such.
    contractApp.answer = () => ({ status: 503, body: { error: 'unavailable', message: 'x' } });
    t.clock.now = new Date(NOW.getTime() + CASHFLOW_REFRESH_MS);
    const answer = await linked(client);
    expect(sourceOf(answer, 'quotation-calculator')).toMatchObject({ state: 'ok', stale: false, fetchedAt: t.clock.now.toISOString() });
    expect(sourceOf(answer, 'contract-reminder')).toMatchObject({ state: 'unavailable', stale: true, fetchedAt: NOW.toISOString() });
    expect(sourceOf(answer, 'contract-reminder').items).toHaveLength(3);
    // The answer survives a restart of this app: it is stored.
    expect((t.db.prepare('SELECT COUNT(*) AS n FROM linked_payments').get() as { n: number }).n).toBe(2);

    // Not reachable at all, never answered: named by its address, nothing shown.
    const gone = await startApp();
    await gone.close();
    const t2 = await makeCashflowApp({ SUITE_CASHFLOW_URLS: `${quoteApp.url},${gone.url},http://contracts.invalid:1` });
    const other = await signIn(t2);
    const down = await linked(other.client);
    expect(down.sources.map((s) => [s.app, s.name, s.state, s.items.length, s.stale])).toEqual([
      ['quotation-calculator', 'Quotation Calculator', 'ok', 2, false],
      [null, '127.0.0.1', 'unavailable', 0, false],
      [null, 'Contract Reminder', 'unavailable', 0, false],
    ]);
  });

  it('gives up on a slow app after 5 seconds', async () => {
    let signal: AbortSignal | undefined;
    const slow: typeof fetch = (_url, init) =>
      new Promise<Response>((_resolve, reject) => {
        signal = init?.signal ?? undefined;
        signal?.addEventListener('abort', () => reject(signal!.reason));
      });
    const c = config({ SUITE_CASHFLOW_URLS: quoteApp.url });
    const db = openDatabase(':memory:');
    const t: TestApp = { app: await buildApp({ config: c, db, now: () => NOW, fetch: slow }), db, config: c, clock: { now: NOW } };
    const { client } = await signIn(t);
    const started = Date.now();
    const answer = await linked(client);
    expect(signal?.aborted).toBe(true);
    expect(Date.now() - started).toBeGreaterThanOrEqual(4900);
    expect(answer.sources).toEqual([{ app: null, name: '127.0.0.1', state: 'unavailable', currency: null, fetchedAt: null, stale: false, items: [] }]);
  }, 15_000);

  it('tells 401 (sign in again), 403 (no role: nothing kept), 404 and 405 (older version) apart', async () => {
    const t = await makeCashflowApp();
    const { client } = await signIn(t);
    quoteApp.answer = () => ({ status: 200, body: quotes(quoteApp.url) });
    contractApp.answer = () => ({ status: 200, body: contracts(contractApp.url) });
    await linked(client);

    quoteApp.answer = () => ({ status: 401, body: { error: 'invalid_token', message: 'x' } });
    contractApp.answer = () => ({ status: 403, body: { error: 'forbidden', message: 'x' } });
    let answer = await linked(client, true);
    expect(answer.signIn).toBe(false); // within 10 seconds: the answer just given
    t.clock.now = new Date(NOW.getTime() + CASHFLOW_FORCE_MIN_MS);
    answer = await linked(client, true);
    expect(answer.signIn).toBe(true);
    expect(sourceOf(answer, 'quotation-calculator')).toMatchObject({ state: 'sign_in', stale: true, items: [expect.anything(), expect.anything()] });
    expect(sourceOf(answer, 'contract-reminder')).toMatchObject({ state: 'forbidden', items: [], fetchedAt: null });
    // A 401 is not kept: the next request asks again.
    quoteApp.answer = () => ({ status: 200, body: quotes(quoteApp.url) });
    answer = await linked(client);
    expect(answer.signIn).toBe(false);
    expect(sourceOf(answer, 'quotation-calculator').state).toBe('ok');

    for (const status of [404, 405]) {
      contractApp.answer = () => ({ status, body: { error: 'not_found', message: 'x' } });
      t.clock.now = new Date(t.clock.now.getTime() + CASHFLOW_REFRESH_MS);
      answer = await linked(client);
      expect(answer.sources.find((s) => s.name === 'Contract Reminder' || s.app === 'contract-reminder')).toMatchObject({ state: 'unsupported', items: [] });
    }
    // The session goes on.
    expect((await client.get('/api/auth/status')).json().user).not.toBeNull();
  });

  it('asks the person to sign in again when the session has no token', async () => {
    const t = await makeCashflowApp();
    const { client, sessionToken } = await signIn(t);
    setSessionProviderTokens(t.db, sessionToken, null);
    const answer = await linked(client);
    expect(answer.signIn).toBe(true);
    expect(answer.sources.map((s) => s.state)).toEqual(['sign_in', 'sign_in']);
    expect(quoteApp.received).toHaveLength(0);
  });

  it('keeps an app in another currency out of the forecast, and leaves out its own and repeated answers', async () => {
    const t = await makeCashflowApp({ SUITE_CASHFLOW_URLS: `${quoteApp.url},${contractApp.url}` });
    const { client } = await signIn(t);
    quoteApp.answer = () => ({ status: 200, body: quotes(quoteApp.url, { currency: 'SEK' }) });
    contractApp.answer = () => ({ status: 200, body: { ...contracts(contractApp.url), app: 'cashflow-planner' } });
    const answer = await linked(client);
    expect(answer.sources).toEqual([
      { app: 'quotation-calculator', name: 'Quotation Calculator', state: 'currency', currency: 'SEK', fetchedAt: NOW.toISOString(), stale: false, items: [] },
    ]);
    // Two addresses of the same app: the first is listed.
    contractApp.answer = () => ({ status: 200, body: quotes(contractApp.url) });
    quoteApp.answer = () => ({ status: 200, body: quotes(quoteApp.url) });
    t.clock.now = new Date(NOW.getTime() + CASHFLOW_REFRESH_MS);
    const again = await linked(client);
    expect(again.sources.map((s) => s.app)).toEqual(['quotation-calculator']);
  });

  it('forgets what apps that are no longer configured gave', async () => {
    const t = await makeCashflowApp();
    const { client } = await signIn(t);
    quoteApp.answer = () => ({ status: 200, body: quotes(quoteApp.url) });
    contractApp.answer = () => ({ status: 200, body: contracts(contractApp.url) });
    await linked(client);
    const c = config({ SUITE_CASHFLOW_URLS: quoteApp.url });
    await buildApp({ config: c, db: t.db, now: () => NOW });
    expect(t.db.prepare('SELECT base_url FROM linked_payments').all()).toEqual([{ base_url: quoteApp.url }]);
  });
});

describe('one sale from a quotation to the bank', () => {
  it('is counted once at every step, also when an app cannot be reached, and the plan’s own payments stay', async () => {
    const invoiceApp = await startApp();
    const t = await makeCashflowApp({ SUITE_CASHFLOW_URLS: `${quoteApp.url},${contractApp.url},${invoiceApp.url}` });
    const { client } = await signIn(t);
    const own = { id: 'own-1', version: 1, createdAt: NOW.toISOString(), updatedAt: NOW.toISOString(), name: 'Kitchen renovation', direction: 'in', amount: 1_240_000, date: '2027-02-14', recurrence: { frequency: 'once', interval: 1, until: '', count: 0, weekend: 'none' }, categoryId: null, scenarioId: null, notes: '', source: 'manual', sourceRef: '' };
    expect((await client.post('/api/changes', { put: { items: [own] } })).statusCode).toBe(200);
    const payment = (id: string, amount: string, extra: Record<string, unknown> = {}) => ({ id, source: id, direction: 'in', date: '2027-02-14', amount, vat: null, title: 'Kitchen renovation', counterparty: 'Example Homes Oy', status: 'accepted', probability: null, url: null, ...extra });
    const body = (app: string, items: unknown[], extra: Record<string, unknown> = {}) => () => ({ status: 200, body: { contract: 1, app, currency: 'EUR', items, ...extra } });
    const down = () => ({ status: 503, body: {} });
    const covers = (amount: string) => ({ covers: [{ by: 'invoice:31', app: 'contract-reminder', source: 'contract:17', amount }] });
    /** The money of the sale in the forecast, in cents, after the apps are asked again. */
    const expected = async () => {
      t.clock.now = new Date(t.clock.now.getTime() + CASHFLOW_REFRESH_MS);
      const answer = await linked(client);
      return linkedLines(answer, [], (_s, i) => i.title).reduce((sum, l) => sum + (l.planned?.amount ?? 0), 0);
    };
    const quote = payment('quote:41', '12400.00');
    const contract = payment('contract:17', '12400.00', { origin: { app: 'quotation-calculator', source: 'quote:41' } });

    quoteApp.answer = body('quotation-calculator', [quote]);
    contractApp.answer = body('contract-reminder', []);
    invoiceApp.answer = body('invoicing', [], { covers: [] });
    expect(await expected()).toBe(1_240_000);
    // The contract is made. Quotation Calculator cannot be reached, so its last answer still has the quotation.
    quoteApp.answer = down;
    contractApp.answer = body('contract-reminder', [contract]);
    expect(await expected()).toBe(1_240_000);
    quoteApp.answer = body('quotation-calculator', []);
    expect(await expected()).toBe(1_240_000);
    // Part of it is invoiced, then that invoice is partly paid and paid, and then Invoicing goes down.
    invoiceApp.answer = body('invoicing', [payment('invoice:31', '4000.00', { status: 'issued' })], covers('4000.00'));
    expect(await expected()).toBe(1_240_000);
    invoiceApp.answer = body('invoicing', [payment('invoice:31', '1500.00', { status: 'partially_paid' })], covers('4000.00'));
    expect(await expected()).toBe(990_000);
    invoiceApp.answer = body('invoicing', [], covers('4000.00'));
    expect(await expected()).toBe(840_000);
    invoiceApp.answer = down;
    expect(await expected()).toBe(840_000);
    expect(sourceOf(await linked(client), 'invoicing')).toMatchObject({ state: 'unavailable', stale: true, covers: [{ by: 'invoice:31', amount: 400_000 }] });
    // Without a role in Invoicing nothing of it is known or kept: the contract is expected as it tells itself.
    invoiceApp.answer = () => ({ status: 403, body: { error: 'forbidden', message: 'x' } });
    expect(await expected()).toBe(1_240_000);

    expect((await client.get('/api/data')).json().items).toEqual([expect.objectContaining({ id: 'own-1', amount: 1_240_000, date: '2027-02-14', version: 1 })]);
    await invoiceApp.close();
  });
});

describe('checking an app’s answer', () => {
  const range = { from: '2026-12-01', to: '2027-11-30' };
  const base = 'http://quotes:8080';
  const link = (url: unknown) => (typeof url === 'string' && url.startsWith(`${base}/`) ? url : null);
  const item = (extra: Record<string, unknown>) => ({ ...quotes(base).items[0], ...extra });
  const read = (items: unknown[], extra: Record<string, unknown> = {}) => readCashflow({ ...quotes(base), items, ...extra }, range, (_app, url) => link(url));

  it('refuses what is not a contract 1 cashflow answer', () => {
    for (const extra of [{ contract: 2 }, { app: 'Quotes!' }, { app: undefined }, { currency: 'eur' }, { currency: undefined }, { items: 'none' }]) {
      expect(read([item({})], extra), JSON.stringify(extra)).toBeNull();
    }
    expect(readCashflow([quotes(base)], range, () => null)).toBeNull();
    expect(readCashflow(null, range, () => null)).toBeNull();
  });

  it('leaves out invalid items one by one, cleans texts and keeps them as plain text', () => {
    const items = [
      item({ id: 'ok:1', title: '<b>Kitchen</b> & co', counterparty: 'Line\nbreak Oy' }),
      item({ id: 'bad id!' }),
      item({ id: 'ok:1', title: 'Same id again' }),
      item({ id: 'x:2', source: '' }),
      item({ id: 'x:3', direction: 'both' }),
      item({ id: 'x:4', date: '2027-02-30' }),
      item({ id: 'x:5', date: '2026-11-30' }),
      item({ id: 'x:6', date: '2027-12-01' }),
      item({ id: 'x:7', amount: '12.5' }),
      item({ id: 'x:8', amount: 1240 }),
      item({ id: 'x:9', amount: '-10.00' }),
      item({ id: 'x:10', amount: '0.00' }),
      item({ id: 'x:11', amount: '100000000.01' }),
      item({ id: 'x:12', vat: '20000.00' }),
      item({ id: 'x:13', vat: 'unknown' }),
      item({ id: 'x:14', title: '' }),
      item({ id: 'x:15', title: 'x'.repeat(161) }),
      item({ id: 'x:16', counterparty: 'x'.repeat(161) }),
      item({ id: 'x:17', status: '' }),
      item({ id: 'x:18', probability: 101 }),
      item({ id: 'x:19', probability: '50' }),
      'not an object',
      item({ id: 'ok:2', url: 'javascript:alert(1)', probability: 75, status: 'own-status', counterparty: undefined, vat: undefined }),
      item({ id: 'ok:3', url: 'https://evil.example.test/q/1', amount: '100000000.00', date: '2027-11-30' }),
    ];
    const parsed = read(items)!;
    expect(parsed.items.map((i) => i.id)).toEqual(['ok:1', 'ok:2', 'ok:3']);
    expect(parsed.items[0]).toMatchObject({ title: '<b>Kitchen</b> & co', counterparty: 'Line break Oy', url: `${base}/quotations/41` });
    expect(parsed.items[1]).toMatchObject({ url: null, probability: 75, status: 'own-status', counterparty: '', vat: null });
    expect(parsed.items[2]).toMatchObject({ url: null, amount: 10_000_000_000 });
  });

  it('keeps a link only under the app’s own address, also when the apps’ names have a common beginning', () => {
    const own = (publicUrl: string | null) => appOrigins('http://contracts:8080', 'contract-reminder', publicUrl);
    expect(own(null)).toEqual(['http://contracts:8080']);
    expect(own('http://localhost:3000')).toEqual(['http://contracts:8080']);
    expect(own('https://cashflow.example.com')).toEqual(['http://contracts:8080', 'https://contracts.example.com']);
    expect(own('https://allcashflow.example.com')).toEqual(['http://contracts:8080', 'https://contracts.example.com']);
    expect(own('https://a-b-cashflow.example.com:8443')).toContain('https://a-b-contracts.example.com:8443');
    const origins = own('https://acme-cashflow.example.com');
    expect(origins).toEqual(['http://contracts:8080', 'https://contracts.example.com', 'https://acme-contracts.example.com']);
    expect(itemLink('https://acme-contracts.example.com/contracts/5', origins)).toBe('https://acme-contracts.example.com/contracts/5');
    expect(itemLink('https://other-contracts.example.com/contracts/5', origins)).toBeNull();
    expect(itemLink('https://acme-quotes.example.com/quotes/5', origins)).toBeNull();
  });

  it('keeps at most 2000 items, the nearest', () => {
    const many = Array.from({ length: 2100 }, (_, i) => item({ id: `q:${i}`, date: i < 100 ? '2027-06-01' : '2027-01-01' }));
    const parsed = read(many)!;
    expect(parsed.items).toHaveLength(MAX_CASHFLOW_ITEMS);
    expect(parsed.items.every((i) => i.date === '2027-01-01')).toBe(true);
  });

  it('uses the JSP-IT name for a known app, else the name the app gives or its id', () => {
    expect(read([], { name: 'Something else' })!.name).toBe('Quotation Calculator');
    expect(read([], { app: 'my-own-app', name: 'My own app' })!.name).toBe('My own app');
    expect(read([], { app: 'my-own-app', name: 'x'.repeat(81) })!.name).toBe('my-own-app');
    expect(read([], { app: 'my-own-app' })!.name).toBe('my-own-app');
  });

  it('keeps valid covers and origins, one cover per invoice, record and payment', () => {
    const cover = { by: 'invoice:31', app: 'quotation-calculator', source: 'quotation:41', amount: '1860.00', date: '2027-02-14', title: '2027-0031 Example Homes Oy', url: 'http://quotes:8080/invoices/31' };
    const parsed = read([item({ origin: { app: 'quotation-calculator', source: 'quotation:3' } }), item({ id: 'x:2', origin: { app: 'Quotes', source: 'quotation:3' } }), item({ id: 'x:3', origin: 'quotation:3' })], {
      covers: [
        cover,
        { ...cover, amount: '1.00' },
        { ...cover, item: 'quotation:41', amount: '20.00', date: '14.2.2027', title: 'x'.repeat(161), url: 'https://elsewhere.example.net/31' },
        { by: 'invoice:39', app: cover.app, source: cover.source, amount: '5.00' },
        { ...cover, by: 'invoice 32' },
        { ...cover, by: undefined },
        { ...cover, by: 'invoice:33', app: 'Quotes' },
        { ...cover, by: 'invoice:34', source: '' },
        { ...cover, by: 'invoice:35', amount: 1860 },
        { ...cover, by: 'invoice:36', amount: '0.00' },
        { ...cover, by: 'invoice:37', amount: '-5.00' },
        { ...cover, by: 'invoice:38', item: 5 },
        'not a cover',
      ],
    })!;
    expect(parsed.covers).toEqual([
      { by: 'invoice:31', app: 'quotation-calculator', source: 'quotation:41', item: null, amount: 186_000, date: '2027-02-14', title: '2027-0031 Example Homes Oy', url: 'http://quotes:8080/invoices/31' },
      { by: 'invoice:31', app: 'quotation-calculator', source: 'quotation:41', item: 'quotation:41', amount: 2_000, date: null, title: null, url: null },
      { by: 'invoice:39', app: 'quotation-calculator', source: 'quotation:41', item: null, amount: 500, date: null, title: null, url: null },
    ]);
    // An item with an unusable origin is still an expected payment.
    expect(parsed.items.map((i) => [i.id, i.origin])).toEqual([
      ['quotation:41', { app: 'quotation-calculator', source: 'quotation:3' }],
      ['x:2', undefined],
      ['x:3', undefined],
    ]);
    expect(read([])!.covers).toBeNull();
    expect(read([], { covers: 'none' })!.covers).toBeNull();
    const many = Array.from({ length: 2100 }, (_, i) => ({ ...cover, by: `invoice:${i}` }));
    expect(read([], { covers: many })!.covers).toHaveLength(MAX_COVERS);
  });

  it('reads decimal amounts exactly', () => {
    expect(amountCents('0.10')).toBe(10);
    expect(amountCents('1240.00')).toBe(124_000);
    expect(amountCents('99999999.99')).toBe(9_999_999_999);
    for (const bad of ['1,00', '1.0', '01.00', '1e3', ' 1.00', '1.000', '']) expect(amountCents(bad), bad).toBeNull();
  });
});

describe('the plan’s choices for records of other apps', () => {
  const now = NOW.toISOString();
  const link = (extra: Partial<SourceLink> = {}): SourceLink => ({
    id: `link-${++seq}`,
    version: 1,
    createdAt: now,
    updatedAt: now,
    app: 'quotation-calculator',
    source: 'quotation:41',
    excluded: false,
    probability: 60,
    ...extra,
  });

  it('are stored with the plan, checked, one per record, and go with the backup', async () => {
    const t = await makeCashflowApp();
    const editor = (await signIn(t, 'editor')).client;
    const viewer = (await signIn(t, 'viewer')).client;
    const first = link();
    expect((await editor.post('/api/changes', { put: { links: [first] } })).statusCode).toBe(200);
    expect((await viewer.post('/api/changes', { put: { links: [link({ source: 'quotation:42' })] } })).statusCode).toBe(403);
    for (const [bad, path] of [
      [link({ app: 'Quotes' }), 'links[0].app'],
      [link({ source: 'quotation 41' }), 'links[0].source'],
      [link({ probability: 101 }), 'links[0].probability'],
      [link({ probability: 50.5 }), 'links[0].probability'],
      [{ ...link(), excluded: 'no' }, 'links[0].excluded'],
    ] as const) {
      const res = await editor.post('/api/changes', { put: { links: [bad] } });
      expect(res.statusCode, path).toBe(400);
      expect(res.json()).toMatchObject({ path });
    }
    // Someone else chose for the same record meanwhile: the second choice is refused, and the page loads the plan again.
    const twin = await editor.post('/api/changes', { put: { links: [link({ probability: 80 })] } });
    expect(twin.statusCode).toBe(409);
    expect(twin.json()).toMatchObject({ error: 'conflict', reason: 'link' });
    const changed = await editor.post('/api/changes', { put: { links: [{ ...first, probability: 80, version: 2 }] }, base: { [`links:${first.id}`]: 1 } });
    expect(changed.statusCode, changed.body).toBe(200);
    expect((await viewer.get('/api/data')).json().links).toEqual([expect.objectContaining({ id: first.id, probability: 80, version: 2 })]);

    const backup = (await viewer.get('/api/backup')).json();
    expect(backup.links).toEqual([expect.objectContaining({ id: first.id, source: 'quotation:41', probability: 80 })]);
    // Restoring keeps them; a backup from before 0.5.0 has none.
    const admin = (await signIn(t, 'admin')).client;
    const restored = await admin.request('POST', '/api/backup', JSON.stringify(backup));
    expect(restored.statusCode, restored.body).toBe(200);
    expect(restored.json().links).toEqual([expect.objectContaining({ id: first.id, probability: 80 })]);
    const { links: _links, ...old } = backup;
    expect((await admin.request('POST', '/api/backup', JSON.stringify(old))).json().links).toEqual([]);
    // Two choices for one record in a backup are refused.
    const twice = await admin.request('POST', '/api/backup', JSON.stringify({ ...backup, links: [first, link()] }));
    expect(twice.statusCode).toBe(400);
    expect(twice.json()).toMatchObject({ path: 'links[1].source' });
  });

  it('may count a record in full, and say nothing of it otherwise', async () => {
    const t = await makeCashflowApp();
    const editor = (await signIn(t, 'editor')).client;
    const full = link({ countInFull: true });
    expect((await editor.post('/api/changes', { put: { links: [full, link({ source: 'quotation:42' })] } })).statusCode).toBe(200);
    const bad = await editor.post('/api/changes', { put: { links: [{ ...link({ source: 'quotation:43' }), countInFull: 'yes' }] } });
    expect(bad.statusCode).toBe(400);
    expect(bad.json()).toMatchObject({ path: 'links[0].countInFull' });
    const links = (await editor.get('/api/backup')).json().links as SourceLink[];
    expect(links.map((l) => [l.source, 'countInFull' in l])).toEqual(expect.arrayContaining([['quotation:41', true], ['quotation:42', false]]));
  });

  it('are not part of the dashboard’s activity feed', async () => {
    const t = await makeCashflowApp();
    const editor = (await signIn(t, 'editor')).client;
    expect((await editor.post('/api/changes', { put: { links: [link()] } })).statusCode).toBe(200);
    const token = await provider.sign(person('cf-sub-feed', 'feed@example.com', CLIENT_ID, 'viewer'));
    const res = await t.app.inject({ method: 'GET', url: '/api/suite/feed?date=2026-12-07&tz=Europe/Helsinki', headers: { authorization: `Bearer ${token}` } });
    expect(res.statusCode, res.body).toBe(200);
    expect(JSON.stringify(res.json())).not.toContain('activity:links');
  });
});

describe('the migration', () => {
  it('keeps the last known payments, which have no covers yet', () => {
    const db = new DatabaseSync(':memory:');
    migrate(db, MIGRATIONS.slice(0, 4));
    const ts = NOW.toISOString();
    db.prepare("INSERT INTO users (id, email, name, role, created_at, updated_at) VALUES (1, 'a@example.com', 'A', 'editor', ?, ?)").run(ts, ts);
    db.prepare("INSERT INTO linked_payments (user_id, base_url, app, name, currency, items, fetched_at) VALUES (1, 'http://quotes:8080', 'quotation-calculator', 'Quotation Calculator', 'EUR', '[]', ?)").run(ts);
    expect(migrate(db)).toEqual([5]);
    expect(db.prepare('SELECT app, items, covers FROM linked_payments').all()).toEqual([{ app: 'quotation-calculator', items: '[]', covers: null }]);
  });

  it('keeps the plan when the records table is made again', () => {
    const db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON');
    migrate(db, MIGRATIONS.slice(0, 2));
    const ts = NOW.toISOString();
    const insert = db.prepare('INSERT INTO records (kind, id, data, version, created_at, updated_at, demo) VALUES (?, ?, ?, ?, ?, ?, ?)');
    insert.run('items', 'b', '{"name":"B"}', 3, ts, ts, 0);
    insert.run('items', 'a', '{"name":"A"}', 1, ts, ts, 1);
    expect(migrate(db)[0]).toBe(3);
    expect(db.prepare('SELECT kind, id, version, demo FROM records ORDER BY rowid').all()).toEqual([
      { kind: 'items', id: 'b', version: 3, demo: 0 },
      { kind: 'items', id: 'a', version: 1, demo: 1 },
    ]);
    insert.run('links', 'l', '{}', 1, ts, ts, 0);
    expect(() => insert.run('other', 'x', '{}', 1, ts, ts, 0)).toThrow();
    expect(db.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = 'records' AND name LIKE 'records_kind%' ORDER BY name").all()).toEqual([
      { name: 'records_kind_created' },
      { name: 'records_kind_updated' },
    ]);
  });
});
