import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { baseScenario, defaultCategories, defaultSettings, initialData, newScenario, newSourceLink, sharedSettings } from '../src/domain/defaults';
import type { SourceLink } from '../src/domain/types';
import { plannedFlows } from '../src/forecast/forecast';
import { linkedLines, linkedShare, needsProbability, weightedAmount, type LinkedAnswer, type LinkedItem, type LinkedSource } from '../src/forecast/linked';
import { checkLinkedAnswer } from '../src/linked';
import { CONFIG_URL, type Role } from '../src/session';
import { Database } from '../src/storage/db';
import { AppStore } from '../src/storage/store';

const item = (fields: Partial<LinkedItem> & Pick<LinkedItem, 'id' | 'source'>): LinkedItem => ({
  direction: 'in',
  date: '2026-03-20',
  amount: 100_000,
  vat: null,
  title: 'Shop extension',
  counterparty: 'Example Builders Ltd',
  status: 'accepted',
  probability: null,
  url: null,
  ...fields,
});

const source = (fields: Partial<LinkedSource> = {}): LinkedSource => ({
  app: 'quotation-calculator',
  name: 'Quotation Calculator',
  state: 'ok',
  currency: 'EUR',
  fetchedAt: '2026-03-10T08:00:00.000Z',
  stale: false,
  items: [],
  ...fields,
});

const answerOf = (...sources: LinkedSource[]): LinkedAnswer => ({ range: { from: '2026-03-01', to: '2027-02-28' }, signIn: false, sources });
const link = (app: string, record: string, fields: Partial<SourceLink>): SourceLink => ({ ...newSourceLink(app, record), ...fields });
const named = (s: LinkedSource, i: LinkedItem) => `${s.name}: ${i.title}`;

describe('how much of a payment of another app is counted', () => {
  it('counts all of a payment with no probability, and the app’s probability when it gives one', () => {
    expect(linkedShare({ status: 'active', probability: null }, undefined)).toEqual({ included: true, probability: 100 });
    // Quotation Calculator gives 100 for an accepted quotation: counted in full, not weighted.
    expect(linkedShare({ status: 'accepted', probability: 100 }, undefined)).toEqual({ included: true, probability: 100 });
    expect(linkedShare({ status: 'sent', probability: 35 }, undefined)).toEqual({ included: true, probability: 35 });
    // The app knows better than the person: its probability wins over one set in the plan.
    expect(linkedShare({ status: 'sent', probability: 35 }, link('quotation-calculator', 'quote:1', { probability: 80 }))).toEqual({ included: true, probability: 35 });
  });

  it('does not count a sent quotation until the person sets a win probability', () => {
    expect(linkedShare({ status: 'sent', probability: null }, undefined)).toEqual({ included: false, reason: 'noProbability' });
    expect(linkedShare({ status: 'sent', probability: null }, link('quotation-calculator', 'quote:1', { probability: null }))).toEqual({ included: false, reason: 'noProbability' });
    expect(linkedShare({ status: 'sent', probability: null }, link('quotation-calculator', 'quote:1', { probability: 40 }))).toEqual({ included: true, probability: 40 });
    expect(linkedShare({ status: 'sent', probability: null }, link('quotation-calculator', 'quote:1', { probability: 0 }))).toEqual({ included: true, probability: 0 });
    expect(needsProbability({ status: 'sent', probability: null })).toBe(true);
    expect(needsProbability({ status: 'sent', probability: 50 })).toBe(false);
    expect(needsProbability({ status: 'accepted', probability: null })).toBe(false);
  });

  it('leaves out a record the person has left out, whatever its probability', () => {
    expect(linkedShare({ status: 'accepted', probability: 100 }, link('quotation-calculator', 'quote:1', { excluded: true }))).toEqual({ included: false, reason: 'excluded' });
    expect(linkedShare({ status: 'sent', probability: null }, link('quotation-calculator', 'quote:1', { excluded: true, probability: 40 }))).toEqual({ included: false, reason: 'excluded' });
  });

  it('weights amounts to whole cents, rounding half up', () => {
    expect(weightedAmount(123_457, 100)).toBe(123_457);
    expect(weightedAmount(100_000, 40)).toBe(40_000);
    expect(weightedAmount(1_001, 50)).toBe(501);
    expect(weightedAmount(999, 50)).toBe(500);
    expect(weightedAmount(10_000, 33.33)).toBe(3_333);
    expect(weightedAmount(1, 49.99)).toBe(0);
    expect(weightedAmount(100_000, 0)).toBe(0);
    expect(weightedAmount(100_000, 150)).toBe(100_000);
    expect(weightedAmount(999_999_999_999, 50)).toBe(500_000_000_000);
  });
});

describe('forecast lines of other apps', () => {
  const quotes = source({
    items: [
      item({ id: 'quote:7', source: 'quote:7', status: 'sent', amount: 100_000 }),
      item({ id: 'quote:8', source: 'quote:8', title: 'Website renewal', status: 'accepted', probability: 100, amount: 50_000, date: '2026-04-02' }),
    ],
  });
  const contracts = source({
    app: 'contract-reminder',
    name: 'Contract Reminder',
    items: [
      item({ id: 'contract:3:2026-04-01', source: 'contract:3', title: 'Office lease', direction: 'out', status: 'active', amount: 120_000, date: '2026-04-01' }),
      item({ id: 'contract:3:2026-05-01', source: 'contract:3', title: 'Office lease', direction: 'out', status: 'active', amount: 120_000, date: '2026-05-01' }),
    ],
  });

  it('makes one-off planned payments of the items, with the plan’s choices applied', () => {
    const lines = linkedLines(answerOf(quotes, contracts), [link('quotation-calculator', 'quote:7', { probability: 40 })], named);
    expect(lines.map((l) => l.planned && [l.planned.id, l.planned.name, l.planned.direction, l.planned.amount, l.planned.date, l.planned.recurrence.frequency, l.planned.sourceRef])).toEqual([
      ['linked:quotation-calculator:quote:7', 'Quotation Calculator: Shop extension', 'in', 40_000, '2026-03-20', 'once', 'quote:7'],
      ['linked:quotation-calculator:quote:8', 'Quotation Calculator: Website renewal', 'in', 50_000, '2026-04-02', 'once', 'quote:8'],
      ['linked:contract-reminder:contract:3:2026-04-01', 'Contract Reminder: Office lease', 'out', 120_000, '2026-04-01', 'once', 'contract:3'],
      ['linked:contract-reminder:contract:3:2026-05-01', 'Contract Reminder: Office lease', 'out', 120_000, '2026-05-01', 'once', 'contract:3'],
    ]);
  });

  it('leaves out records left out, sent quotations without a probability and a probability of 0', () => {
    const lines = linkedLines(answerOf(quotes, contracts), [link('contract-reminder', 'contract:3', { excluded: true })], named);
    expect(lines).toHaveLength(4);
    expect(lines.filter((l) => l.planned).map((l) => l.item.id)).toEqual(['quote:8']);
    expect(lines[0]!.share).toEqual({ included: false, reason: 'noProbability' });
    expect(lines[2]!.share).toEqual({ included: false, reason: 'excluded' });
    const zero = linkedLines(answerOf(quotes), [link('quotation-calculator', 'quote:7', { probability: 0 })], named);
    expect(zero[0]!.share).toEqual({ included: true, probability: 0 });
    expect(zero[0]!.planned).toBeNull();
  });

  it('matches choices by app and record, so the same record id of another app is not affected', () => {
    const other = source({ app: 'other-quotes', name: 'Other Quotes', items: [item({ id: 'quote:7', source: 'quote:7', status: 'sent' })] });
    const lines = linkedLines(answerOf(quotes, other), [link('quotation-calculator', 'quote:7', { probability: 40 })], named);
    expect(lines.filter((l) => l.planned).map((l) => l.planned!.id)).toEqual(['linked:quotation-calculator:quote:7', 'linked:quotation-calculator:quote:8']);
  });

  it('keeps the choices when the app answers again, and drops payments that are no longer in the answer', () => {
    const links = [link('quotation-calculator', 'quote:7', { probability: 40 })];
    const later = source({ items: [item({ id: 'quote:7', source: 'quote:7', status: 'sent', amount: 120_000, date: '2026-03-25' })] });
    const lines = linkedLines(answerOf(later), links, named);
    expect(lines.map((l) => [l.item.id, l.planned?.amount, l.planned?.date])).toEqual([['quote:7', 48_000, '2026-03-25']]);
  });

  it('leaves out apps in another currency and apps that have not answered', () => {
    const sek = source({ ...contracts, state: 'currency', currency: 'SEK' });
    const pending = source({ app: null, name: 'quotes.example.com', state: 'unavailable', items: [] });
    expect(linkedLines(answerOf(sek, pending), [], named)).toEqual([]);
    expect(linkedLines(null, [], named)).toEqual([]);
    // Payments known from an earlier answer still count while the app cannot be reached.
    const stale = source({ ...contracts, state: 'unavailable', stale: true });
    expect(linkedLines(answerOf(stale), [], named).filter((l) => l.planned)).toHaveLength(2);
  });

  it('lets the scenarios change the lines like the plan’s own payments', () => {
    const scenario = { ...newScenario('Slow spring', [0]), incomeChange: -2000, incomeDelayDays: 14 };
    const planned = linkedLines(answerOf(quotes), [link('quotation-calculator', 'quote:7', { probability: 40 })], named).flatMap((l) => (l.planned ? [l.planned] : []));
    const flows = plannedFlows(planned, scenario, { start: '2026-03-01', end: '2026-12-31' });
    expect(flows.map((f) => [f.sourceId, f.date, f.amount])).toEqual([
      ['linked:quotation-calculator:quote:7', '2026-04-03', 32_000],
      ['linked:quotation-calculator:quote:8', '2026-04-16', 40_000],
    ]);
  });
});

describe('checking the server’s answer in the browser', () => {
  const good = {
    id: 'quote:7',
    source: 'quote:7',
    direction: 'in',
    date: '2026-03-20',
    amount: 100_000,
    vat: 25_500,
    title: 'Shop extension',
    counterparty: 'Example Builders Ltd',
    status: 'sent',
    probability: null,
    url: 'https://quotes.example.com/#/quotes/7',
  };
  const body = (items: unknown[], extra: Record<string, unknown> = {}) => ({
    range: { from: '2026-03-01', to: '2027-02-28' },
    signIn: false,
    sources: [{ app: 'quotation-calculator', name: 'Quotation Calculator', state: 'ok', currency: 'EUR', fetchedAt: '2026-03-10T08:00:00.000Z', stale: false, items, ...extra }],
  });

  it('keeps good items and drops broken ones', () => {
    const answer = checkLinkedAnswer(
      body([
        good,
        { ...good, id: 'quote:8', amount: 10.5 },
        { ...good, id: 'quote:9', amount: 0 },
        { ...good, id: 'quote:10', date: '2026-02-30' },
        { ...good, id: 'quote:11', direction: 'sideways' },
        { ...good, id: 'quote 12' },
        { ...good, id: 'quote:13', probability: 101 },
        { ...good, id: 'quote:14', title: '   ' },
        { ...good, id: 'quote:15', url: 'javascript:alert(1)' },
        'not an item',
      ]),
    );
    expect(answer!.sources[0]!.items.map((i) => [i.id, i.url])).toEqual([
      ['quote:7', 'https://quotes.example.com/#/quotes/7'],
      ['quote:15', null],
    ]);
  });

  it('keeps good origins and covers and drops broken ones', () => {
    const cover = { by: 'invoice:31', app: 'quotation-calculator', source: 'quote:7', item: null, amount: 5_000, date: '2026-12-01', title: 'INV 31', url: 'https://invoices.example.com/invoices/31' };
    const plain = { date: null, title: null, url: null };
    const answer = checkLinkedAnswer(
      body([{ ...good, origin: { app: 'quotation-calculator', source: 'quote:7' } }, { ...good, id: 'quote:8', origin: { app: 'Quotes', source: 'quote:7' } }], {
        covers: [cover, { ...cover, item: 'quote:7', date: '2026-13-01', title: ' ', url: 'javascript:alert(1)' }, { ...cover, by: 'invoice:32', date: 5, title: 5, url: undefined }, { ...cover, by: 'invoice 31' }, { ...cover, app: '' }, { ...cover, source: undefined }, { ...cover, amount: '50.00' }, { ...cover, item: 7 }, null],
      }),
    )!.sources[0]!;
    expect(answer.items.map((i) => i.origin)).toEqual([{ app: 'quotation-calculator', source: 'quote:7' }, undefined]);
    expect(answer.covers).toEqual([cover, { ...cover, item: 'quote:7', ...plain }, { ...cover, by: 'invoice:32', ...plain }]);
    expect(checkLinkedAnswer(body([good]))!.sources[0]).not.toHaveProperty('covers');
  });

  it('drops broken apps and refuses answers that are not answers', () => {
    expect(checkLinkedAnswer(body([good], { app: 'Not An Id' }))!.sources).toEqual([]);
    expect(checkLinkedAnswer(body([good], { state: 'great' }))!.sources).toEqual([]);
    expect(checkLinkedAnswer(body([good], { currency: 'euro' }))!.sources).toEqual([]);
    expect(checkLinkedAnswer({ ...body([good]), range: { from: 'soon', to: '2027-02-28' } })!.range).toBeNull();
    expect(checkLinkedAnswer({ ...body([good]), signIn: 'yes' })!.signIn).toBe(false);
    expect(checkLinkedAnswer(null)).toBeNull();
    expect(checkLinkedAnswer([])).toBeNull();
    expect(checkLinkedAnswer({ sources: 'none' })).toBeNull();
  });
});

describe('storing the choices', () => {
  it('adds a choice once per record and keeps it in the browser', async () => {
    const db = await Database.open('linked-choices');
    const store = await AppStore.open('en', db, '2026-12-09');
    const first = store.setLink('quotation-calculator', 'quote:7', { probability: 40 });
    const second = store.setLink('quotation-calculator', 'quote:7', { excluded: true });
    store.setLink('contract-reminder', 'contract:3', { excluded: true });
    expect(second).toMatchObject({ id: first.id, version: 2, probability: 40, excluded: true });
    await store.flush();
    const saved = (await (await Database.open('linked-choices')).load())!;
    // Records made in the same millisecond come back in the order of their random ids.
    expect(saved.links.map((l) => [l.app, l.source, l.excluded, l.probability]).sort()).toEqual([
      ['contract-reminder', 'contract:3', true, null],
      ['quotation-calculator', 'quote:7', true, 40],
    ]);
  });

  it('keeps the choice to count a record in full only while it is made', async () => {
    const store = await AppStore.open('en', await Database.open('linked-in-full'), '2026-12-09');
    store.setLink('quotation-calculator', 'quote:7', { probability: 40 });
    expect(store.setLink('quotation-calculator', 'quote:7', { countInFull: true })).toMatchObject({ probability: 40, countInFull: true, version: 2 });
    expect(store.setLink('quotation-calculator', 'quote:7', { excluded: true })).toMatchObject({ countInFull: true, excluded: true });
    // As before in the backup when it is not chosen, for older versions of the app.
    expect(store.setLink('quotation-calculator', 'quote:7', { countInFull: false })).not.toHaveProperty('countInFull');
  });

  it('opens a database of the first release and adds the store for the choices', async () => {
    const data = initialData('en', '2026-12-09');
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open('linked-upgrade', 1);
      req.onupgradeneeded = () => {
        for (const kind of ['categories', 'scenarios', 'items', 'actuals']) req.result.createObjectStore(kind, { keyPath: 'id' });
        req.result.createObjectStore('meta');
      };
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const tx = req.result.transaction(['scenarios', 'meta'], 'readwrite');
        tx.objectStore('scenarios').put(data.scenarios[0]);
        tx.objectStore('meta').put(data.settings, 'settings');
        tx.oncomplete = () => {
          req.result.close();
          resolve();
        };
      };
    });
    const db = await Database.open('linked-upgrade');
    const loaded = (await db.load())!;
    expect(loaded.links).toEqual([]);
    expect(loaded.scenarios.map((s) => s.id)).toEqual(['base']);
    await db.apply({ put: { links: [newSourceLink('quotation-calculator', 'quote:7')] } });
    expect((await db.load())!.links).toHaveLength(1);
  });
});

describe('the Plan page in server mode', () => {
  const TODAY = '2026-03-10';
  const NOW = '2026-03-01T08:00:00.000Z';
  const plan = (links: SourceLink[] = []) => ({
    settings: { ...sharedSettings(defaultSettings('en', TODAY, NOW)), companyName: 'Shared Company Ltd', openingBalance: 1_000_000 },
    categories: defaultCategories('en', NOW),
    scenarios: [baseScenario('en', NOW)],
    items: [],
    actuals: [],
    links,
  });
  const status = (role: Role) => ({
    user: { name: `Anna ${role}`, email: 'anna@example.com', role },
    sso: { providerName: 'Business Suite' },
    suiteUrl: 'https://suite.example.test',
    ssoAuto: false,
    signedOut: false,
    linkedPayments: true,
  });
  const first = {
    range: { from: '2026-03-01', to: '2027-02-28' },
    signIn: false,
    sources: [
      source({
        items: [
          item({ id: 'quote:7', source: 'quote:7', status: 'sent', amount: 100_000, url: 'https://quotes.example.com/#/quotes/7' }),
          item({ id: 'quote:8', source: 'quote:8', title: 'Website renewal', probability: 100, amount: 50_000, date: '2026-03-25' }),
        ],
      }),
      source({
        app: 'contract-reminder',
        name: 'Contract Reminder',
        state: 'unavailable',
        stale: true,
        fetchedAt: '2026-03-09T08:00:00.000Z',
        items: [item({ id: 'contract:3:2026-03-15', source: 'contract:3', title: 'Office lease', direction: 'out', status: 'active', amount: 120_000, date: '2026-03-15' })],
      }),
    ],
  };
  const second = {
    ...first,
    sources: [source({ items: [item({ id: 'quote:7', source: 'quote:7', status: 'sent', amount: 120_000 })] }), first.sources[1]],
  };

  type Answer = { status: number; body: unknown };
  const ok = (body: unknown): Answer => ({ status: 200, body });
  let calls: { method: string; url: string; body: unknown }[] = [];

  /** This app's server: `linked` answers /api/linked-payments, by whether the person asked to refresh. */
  function server(role: Role, links: SourceLink[], linked: (refresh: boolean) => Answer, linkedPayments = true) {
    calls = [];
    vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ method, url, body });
      let answer: Answer = { status: 404, body: { error: 'not_found', message: 'Not found.' } };
      if (url === CONFIG_URL) answer = ok({ mode: 'server', providerName: 'Business Suite', suiteUrl: 'https://suite.example.test' });
      else if (url === '/api/auth/status') answer = ok({ ...status(role), linkedPayments });
      else if (method === 'GET' && url === '/api/data') answer = ok(plan(links));
      else if (method === 'POST' && url === '/api/changes') answer = ok({ versions: {} });
      else if (url.startsWith('/api/linked-payments')) answer = linked(url.endsWith('?refresh=1'));
      return new Response(JSON.stringify(answer.body), { status: answer.status, headers: { 'Content-Type': 'application/json' } });
    });
  }

  async function start() {
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-GB']);
    const u = userEvent.setup();
    render(<App today={TODAY} />);
    await screen.findByRole('navigation', { name: 'Main' });
    return u;
  }

  const section = () => screen.getByRole('region', { name: 'From other apps' });
  const app = (name: string) => within(section()).getByRole('region', { name });

  beforeEach(() => {
    window.location.hash = '';
    localStorage.clear();
  });

  it('shows the other apps’ payments, takes the person’s choices and keeps them when the apps answer again', async () => {
    server('editor', [], (refresh) => ok(refresh ? second : first));
    const u = await start();
    // The forecast counts the accepted quotation and the last known lease payment, not the sent quotation yet.
    const upcoming = await screen.findByRole('heading', { name: 'Next 30 days' });
    const list = upcoming.parentElement!;
    expect(await within(list).findByText('From Quotation Calculator: Website renewal')).toBeInTheDocument();
    expect(within(list).getByText('From Contract Reminder: Office lease')).toBeInTheDocument();
    expect(within(list).queryByText('From Quotation Calculator: Shop extension')).not.toBeInTheDocument();

    await u.click(screen.getByRole('link', { name: 'Plan' }));
    const quotes = await waitFor(() => app('Quotation Calculator'));
    const shop = within(quotes).getByRole('row', { name: /Shop extension/ });
    expect(shop).toHaveTextContent('Not counted');
    expect(within(shop).getByRole('link', { name: /Shop extension/ })).toHaveAttribute('href', 'https://quotes.example.com/#/quotes/7');
    expect(within(shop).getByText('Not counted until you set a probability.')).toBeInTheDocument();
    expect(within(app('Contract Reminder')).getByText(/Contract Reminder cannot be reached right now\. Shown: the payments known on/)).toBeInTheDocument();

    await u.type(within(shop).getByLabelText('Win probability'), '140{Enter}');
    expect(within(shop).getByText('Enter a whole number from 0 to 100.')).toBeInTheDocument();
    expect(within(shop).getByLabelText('Win probability')).toHaveAttribute('aria-invalid', 'true');
    await u.clear(within(shop).getByLabelText('Win probability'));
    await u.type(within(shop).getByLabelText('Win probability'), '40{Enter}');
    expect(await within(shop).findByText('€400.00 counted')).toBeInTheDocument();
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1));
    expect(calls.find((c) => c.method === 'POST')!.body).toMatchObject({ put: { links: [{ app: 'quotation-calculator', source: 'quote:7', excluded: false, probability: 40 }] } });

    // The lease is left out of the forecast.
    await u.click(within(app('Contract Reminder')).getByRole('checkbox', { name: 'Include: Office lease' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(2));
    expect(calls.filter((c) => c.method === 'POST')[1]!.body).toMatchObject({ put: { links: [{ app: 'contract-reminder', source: 'contract:3', excluded: true }] } });

    // The apps answer again: the quotation's amount has changed and the accepted one has gone.
    await u.click(within(section()).getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/linked-payments?refresh=1')).toBe(true));
    expect(await within(app('Quotation Calculator')).findByText('€480.00 counted')).toBeInTheDocument();
    expect(within(app('Quotation Calculator')).queryByText('Website renewal')).not.toBeInTheDocument();
    expect(within(app('Contract Reminder')).getByRole('checkbox', { name: 'Include: Office lease' })).not.toBeChecked();

    await u.click(screen.getByRole('link', { name: 'Overview' }));
    const again = (await screen.findByRole('heading', { name: 'Next 30 days' })).parentElement!;
    const line = within(again).getByText('From Quotation Calculator: Shop extension').closest('li')!;
    expect(line).toHaveTextContent('40 % counted');
    expect(line).toHaveTextContent('€480.00');
    expect(within(again).queryByText('From Contract Reminder: Office lease')).not.toBeInTheDocument();
  });

  it('tells which invoice has a quotation’s money, and counts the quotation in full on request', async () => {
    const quoted = { app: 'quotation-calculator', source: 'quote:8' };
    const invoiced = {
      ...first,
      sources: [
        first.sources[0],
        source({
          app: 'contract-reminder',
          name: 'Contract Reminder',
          items: [item({ id: 'contract:9', source: 'contract:9', title: 'Shop contract', amount: 100_000, origin: { app: 'quotation-calculator', source: 'quote:7' } })],
        }),
        source({
          app: 'invoicing',
          name: 'Invoicing',
          items: [item({ id: 'invoice:31', source: 'invoice:31', title: 'INV-2026-031', status: 'partially_paid', amount: 10_000, url: 'https://invoices.example.com/invoices/31' })],
          covers: [
            { by: 'invoice:31', ...quoted, item: null, amount: 20_000, date: null, title: null, url: null },
            { by: 'invoice:30', ...quoted, item: null, amount: 5_000, date: '2026-11-30', title: 'INV-2026-030', url: 'https://invoices.example.com/invoices/30' },
            { by: 'invoice:29', ...quoted, item: null, amount: 1_000, date: null, title: null, url: null },
          ],
        }),
      ],
    };
    server('editor', [], () => ok(invoiced));
    const u = await start();
    await u.click(screen.getByRole('link', { name: 'Plan' }));
    const quotes = await waitFor(() => app('Quotation Calculator'));
    const website = within(quotes).getByRole('row', { name: /Website renewal/ });
    expect(website).toHaveTextContent('€200.00 is on the invoice INV-2026-031 (Invoicing).');
    expect(within(website).getByRole('link', { name: /INV-2026-031/ })).toHaveAttribute('href', 'https://invoices.example.com/invoices/31');
    // A paid invoice is not in the forecast any more: its cover has the name and the link, or else its id is told.
    expect(website).toHaveTextContent('€50.00 is on the invoice INV-2026-030 (Invoicing).');
    expect(within(website).getByRole('link', { name: /INV-2026-030/ })).toHaveAttribute('href', 'https://invoices.example.com/invoices/30');
    expect(website).toHaveTextContent('€10.00 is on the invoice 29 (Invoicing).');
    expect(website).toHaveTextContent('€240.00 counted');
    const shop = within(quotes).getByRole('row', { name: /Shop extension/ });
    expect(shop).toHaveTextContent('Not counted: Shop contract (Contract Reminder) was made from this and is counted instead.');
    expect(within(app('Invoicing')).getByRole('row', { name: /INV-2026-031/ })).toHaveTextContent('Partly paid');

    await u.click(within(website).getByRole('checkbox', { name: 'Count in full: Website renewal' }));
    await waitFor(() => expect(calls.filter((c) => c.method === 'POST')).toHaveLength(1));
    expect(calls.find((c) => c.method === 'POST')!.body).toMatchObject({ put: { links: [{ ...quoted, countInFull: true, excluded: false }] } });
    expect(website).not.toHaveTextContent('counted');
    expect(website).toHaveTextContent('Counted in full in spite of that.');
  });

  it('shows viewers the choices stored in the plan without letting them change them', async () => {
    server('viewer', [link('contract-reminder', 'contract:3', { excluded: true }), link('quotation-calculator', 'quote:7', { probability: 25 })], () => ok(first));
    const u = await start();
    await u.click(screen.getByRole('link', { name: 'Plan' }));
    const quotes = await waitFor(() => app('Quotation Calculator'));
    expect(within(quotes).getByRole('row', { name: /Shop extension/ })).toHaveTextContent('€250.00 counted');
    expect(within(quotes).getByLabelText('Win probability')).toBeDisabled();
    expect(within(quotes).getByRole('checkbox', { name: 'Include: Shop extension' })).toBeDisabled();
    expect(within(app('Contract Reminder')).getByRole('checkbox', { name: 'Include: Office lease' })).not.toBeChecked();
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
  });

  it('says so when the payments cannot be loaded, and keeps the plan usable', async () => {
    server('editor', [], () => ({ status: 503, body: { error: 'unavailable', message: 'Try again later.' } }));
    const u = await start();
    await u.click(screen.getByRole('link', { name: 'Plan' }));
    expect(await within(section()).findByText(/The payments of the other apps cannot be loaded right now/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Planned payments' })).toBeInTheDocument();
  });

  it('is not shown without other apps configured', async () => {
    server('editor', [], () => ok(first), false);
    const u = await start();
    await u.click(screen.getByRole('link', { name: 'Plan' }));
    await screen.findByRole('heading', { level: 1, name: 'Planned payments' });
    expect(screen.queryByRole('region', { name: 'From other apps' })).not.toBeInTheDocument();
    expect(calls.some((c) => c.url.startsWith('/api/linked-payments'))).toBe(false);
  });
});
