import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { baseScenario, defaultCategories, defaultSettings, newSourceLink, sharedSettings } from '../src/domain/defaults';
import type { Actual, Language, SourceLink } from '../src/domain/types';
import type { ReceivedAnswer, ReceivedPayment } from '../src/forecast/received';
import { CONFIG_URL, type Role } from '../src/session';
import { actual } from './helpers';

const TODAY = '2026-03-10';
const NOW = '2026-03-01T08:00:00.000Z';
const payment = (no: number, fields: Partial<ReceivedPayment> = {}): ReceivedPayment => ({
  id: `payment:${no}`,
  source: `invoice:${no}`,
  direction: 'in',
  date: '2026-03-05',
  amount: 10_000 * no,
  title: `Invoice ${no}`,
  counterparty: 'Example Oy',
  url: `https://invoices.example.com/invoices/${no}`,
  ...fields,
});
const answerOf = (payments: ReceivedPayment[], fields: Partial<ReceivedAnswer> = {}): ReceivedAnswer => ({
  state: 'ok',
  app: 'invoicing',
  name: 'Invoicing',
  currency: 'EUR',
  range: { from: '2026-03-01', to: TODAY },
  partial: false,
  payments,
  ...fields,
});

interface Change {
  put?: { actuals?: Actual[]; links?: SourceLink[] };
  remove?: { actuals?: string[] };
}
interface Options {
  role?: Role;
  actuals?: Actual[];
  links?: SourceLink[];
  received?: ReceivedAnswer | null;
  /** The status of the answer to a change; 409: someone else was first, and the plan then has `after`. */
  changeStatus?: number;
  after?: Actual[];
  language?: Language;
}

describe('the payments recorded in Invoicing on the Actuals page', () => {
  let calls: { method: string; url: string; body: unknown }[] = [];
  const changes = () => calls.filter((c) => c.method === 'POST').map((c) => c.body as Change);

  async function start({ role = 'editor', actuals = [], links = [], received = answerOf([]), changeStatus = 200, after, language = 'en' }: Options) {
    calls = [];
    let stored = actuals;
    vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = init?.method ?? 'GET';
      calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      let status = 200;
      let body: unknown;
      if (url === CONFIG_URL) body = { mode: 'server', providerName: 'Business Suite' };
      else if (url === '/api/auth/status') body = { user: { name: 'Anna', email: 'anna@example.com', role }, sso: { providerName: 'Business Suite' }, suiteUrl: null, ssoAuto: false, signedOut: false, receivedPayments: true };
      else if (method === 'GET' && url === '/api/data') {
        body = { settings: { ...sharedSettings(defaultSettings(language, TODAY, NOW)), openingBalance: 100_000 }, categories: defaultCategories(language, NOW), scenarios: [baseScenario(language, NOW)], items: [], actuals: stored, links };
      } else if (url === '/api/changes') {
        status = changeStatus;
        body = status === 200 ? { versions: {} } : { error: 'conflict', message: 'x' };
        if (status === 409) stored = after ?? stored;
      } else if (url.startsWith('/api/received-payments') && received) body = received;
      else [status, body] = [404, { error: 'not_found', message: 'x' }];
      return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
    });
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue([language === 'fi' ? 'fi-FI' : 'en-GB']);
    const u = userEvent.setup();
    render(<App today={TODAY} />);
    await screen.findByRole('navigation', { name: language === 'fi' ? 'Päävalikko' : 'Main' });
    return u;
  }
  const section = () => screen.findByRole('region', { name: 'Payments recorded in Invoicing' });
  const open = async (u: ReturnType<typeof userEvent.setup>) => {
    await u.click(screen.getByRole('link', { name: 'Actuals' }));
    return section();
  };

  beforeEach(() => {
    window.location.hash = '#/forecast';
    localStorage.clear();
  });

  it('are taken into the plan as a person chooses: new, the same as an entry, or not at all', async () => {
    const statement = actual({ name: 'TRANSFER 4711', date: '2026-03-06', direction: 'in', amount: 20_000, source: 'csv' });
    const u = await start({ actuals: [statement], received: answerOf([payment(1), payment(2), payment(3)]) });
    expect(await screen.findByText('3 payments recorded in Invoicing are not in the plan yet.')).toBeInTheDocument();
    await u.click(screen.getByRole('link', { name: 'Open actuals' }));
    const list = await section();
    const choice = (no: number) => within(list).getByLabelText(`In the plan: Invoice ${no}`);
    expect(choice(1)).toHaveDisplayValue('Add as an actual payment');
    expect(choice(2)).toHaveDisplayValue('Same as “TRANSFER 4711” 6 Mar 2026');
    expect(within(list).getByRole('link', { name: /Invoice 1/ })).toHaveAttribute('href', 'https://invoices.example.com/invoices/1');
    await u.selectOptions(choice(3), 'Do not add');
    expect(changes()).toHaveLength(0);

    await u.click(within(list).getByRole('button', { name: 'Save choices' }));
    expect(await screen.findByText('The choices were saved.')).toBeInTheDocument();
    expect(changes()).toHaveLength(1);
    const { put } = changes()[0]!;
    expect(put!.actuals).toHaveLength(2);
    expect(put!.actuals![0]).toMatchObject({ id: statement.id, name: 'TRANSFER 4711', date: '2026-03-06', source: 'csv', payment: { app: 'invoicing', id: 'payment:2', source: 'invoice:2', date: '2026-03-05' } });
    expect(put!.actuals![1]).toMatchObject({ name: 'Invoice 1, Example Oy', date: '2026-03-05', direction: 'in', amount: 10_000, source: 'suite', payment: { app: 'invoicing', id: 'payment:1' } });
    expect(put!.links).toEqual([expect.objectContaining({ app: 'invoicing', source: 'payment:3', excluded: true })]);

    // Nothing waits any more, and the one that was left out can be chosen again.
    expect(within(list).getByText('No new payments since 1 Mar 2026.')).toBeInTheDocument();
    await u.click(within(list).getByText('Not added (1)'));
    await u.click(within(list).getByRole('button', { name: 'Choose again: Invoice 3' }));
    expect(await within(list).findByLabelText('In the plan: Invoice 3')).toHaveDisplayValue('Add as an actual payment');
  });

  it('can be left to wait while the others are saved', async () => {
    const u = await start({ received: answerOf([payment(1), payment(2)]) });
    const list = await open(u);
    const choice = (no: number) => within(list).getByLabelText(`In the plan: Invoice ${no}`);
    const save = within(list).getByRole('button', { name: 'Save choices' });
    await u.selectOptions(choice(1), 'Decide later');
    await u.selectOptions(choice(2), 'Decide later');
    expect(save).toBeDisabled();
    await u.selectOptions(choice(2), 'Add as an actual payment');
    await u.click(save);
    expect(await screen.findByText('The choices were saved.')).toBeInTheDocument();
    expect(changes()[0]!.put!.actuals!.map((a) => a.payment!.id)).toEqual(['payment:2']);
    expect(changes()[0]!.put!.links ?? []).toHaveLength(0);
    // It still waits, and saving again would not add it by accident.
    expect(choice(1)).toHaveDisplayValue('Decide later');
    expect(save).toBeDisabled();
  });

  it('cannot use one entry for two payments', async () => {
    const entry = actual({ name: 'Transfer', date: '2026-03-05', direction: 'in', amount: 10_000 });
    const u = await start({ actuals: [entry], received: answerOf([payment(1), payment(2, { amount: 10_000 })]) });
    const list = await open(u);
    const [one, two] = [within(list).getByLabelText('In the plan: Invoice 1'), within(list).getByLabelText('In the plan: Invoice 2')];
    expect(one).toHaveDisplayValue(/^Same as “Transfer”/);
    expect(two).toHaveDisplayValue('Add as an actual payment');
    expect(within(two).getByRole('option', { name: /^Same as/ })).toBeDisabled();
    await u.selectOptions(one, 'Do not add');
    await u.selectOptions(two, entry.id);
    expect(two).toHaveDisplayValue(/^Same as “Transfer”/);
    expect(within(one).getByRole('option', { name: /^Same as/ })).toBeDisabled();
  });

  it('tells when someone else was first, and does not record the payment again', async () => {
    const theirs = actual({ name: 'Invoice 1, Example Oy', date: '2026-03-05', direction: 'in', amount: 10_000, source: 'suite', payment: { app: 'invoicing', id: 'payment:1', source: 'invoice:1', date: '2026-03-05' } });
    const u = await start({ received: answerOf([payment(1)]), changeStatus: 409, after: [theirs] });
    const list = await open(u);
    await u.click(within(list).getByRole('button', { name: 'Save choices' }));
    expect(await screen.findByText(/changed the plan at the same time|Someone else/i)).toBeInTheDocument();
    expect(screen.queryByText('The choices were saved.')).not.toBeInTheDocument();
    expect(await within(list).findByText('No new payments since 1 Mar 2026.')).toBeInTheDocument();
  });

  it('that have been removed in Invoicing are deleted from the plan or kept as own ones', async () => {
    const ref = (no: number) => ({ app: 'invoicing', id: `payment:${no}`, source: `invoice:${no}`, date: '2026-03-05' });
    const added = actual({ name: 'Invoice 8', date: '2026-03-05', direction: 'in', amount: 8000, source: 'suite', payment: ref(8) });
    const statement = actual({ name: 'TRANSFER 9', date: '2026-03-05', direction: 'in', amount: 9000, source: 'csv', payment: ref(9) });
    const u = await start({ actuals: [added, statement] });
    expect(await screen.findByText('2 payments of the plan have been removed in Invoicing.')).toBeInTheDocument();
    const list = await open(u);
    await u.click(within(list).getByRole('button', { name: 'Delete from the plan: Invoice 8' }));
    await u.click(within(list).getByRole('button', { name: 'Keep as own payment: TRANSFER 9' }));
    await waitFor(() => expect(changes()).toHaveLength(2));
    expect(changes()[0]!.remove!.actuals).toEqual([added.id]);
    const kept = changes()[1]!.put!.actuals![0]!;
    expect(kept).toMatchObject({ id: statement.id, source: 'csv', amount: 9000 });
    expect(kept).not.toHaveProperty('payment');
    expect(within(list).queryByText('Removed in Invoicing')).not.toBeInTheDocument();
  });

  it.each([
    ['unavailable', 'Invoicing cannot be reached right now. You can still add actual payments yourself.'],
    ['forbidden', 'You have no access to Invoicing, so its payments are not shown.'],
    ['unsupported', 'This version of Invoicing does not tell the recorded payments yet.'],
    ['sign_in', 'Sign in again to see the payments of Invoicing.'],
    ['currency', 'Invoicing uses SEK, not the plan’s currency, so its payments cannot be added.'],
  ] as const)('tells why there are none: %s', async (state, text) => {
    const known = actual({ date: '2026-03-05', direction: 'in', amount: 1, payment: { app: 'invoicing', id: 'payment:1', source: 'invoice:1', date: '2026-03-05' } });
    const u = await start({ actuals: [known], received: answerOf([], { state, currency: state === 'currency' ? 'SEK' : null, app: state === 'currency' ? 'invoicing' : null }) });
    const list = await open(u);
    expect(await within(list).findByText(text)).toBeInTheDocument();
    expect(within(list).queryByText('Removed in Invoicing')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Add actual payment' })).toBeEnabled();
  });

  it('are not asked for a person who only reads', async () => {
    const u = await start({ role: 'viewer', links: [newSourceLink('invoicing', 'payment:1')] });
    await u.click(screen.getByRole('link', { name: 'Actuals' }));
    await screen.findByRole('heading', { name: 'Actuals' });
    expect(screen.queryByText('Payments recorded in Invoicing')).not.toBeInTheDocument();
    expect(calls.some((c) => c.url.startsWith('/api/received-payments'))).toBe(false);
  });

  it('can be missing: the page works when the app’s server does not answer', async () => {
    const u = await start({ received: null });
    expect(await within(await open(u)).findByText(/The recorded payments cannot be loaded right now/)).toBeInTheDocument();
  });

  it('are told in Finnish', async () => {
    const u = await start({ language: 'fi', received: answerOf([payment(1)]) });
    expect(await screen.findByText('Yksi sovellukseen Laskutus kirjattu maksu ei ole vielä suunnitelmassa.')).toBeInTheDocument();
    await u.click(screen.getByRole('link', { name: 'Avaa toteuma' }));
    const list = await screen.findByRole('region', { name: 'Laskutukseen kirjatut maksut' });
    expect(within(list).getByLabelText('Suunnitelmassa: Invoice 1')).toHaveDisplayValue('Lisää toteutuneeksi maksuksi');
  });
});
