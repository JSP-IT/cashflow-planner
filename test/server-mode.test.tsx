import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { baseScenario, defaultCategories, defaultSettings, newPlannedItem, sharedSettings } from '../src/domain/defaults';
import type { PlannedItem } from '../src/domain/types';
import { browser, CONFIG_URL, detectServerMode, SERVER_MODE_KEY, type Role } from '../src/session';
import { Database } from '../src/storage/db';
import { PREFS_KEY } from '../src/storage/remote';
import { AppStore } from '../src/storage/store';

type Answer = { status?: number; body?: unknown };

const TODAY = '2026-03-10';
const NOW = '2026-03-01T08:00:00.000Z';
const rent = { ...newPlannedItem({ name: 'Workshop rent', direction: 'out', amount: 215_000, date: '2026-03-15', categoryId: 'premises' }), createdAt: NOW, updatedAt: NOW };
const plan = () => ({
  settings: { ...sharedSettings(defaultSettings('en', TODAY, NOW)), companyName: 'Shared Company Ltd', openingBalance: 1_000_000 },
  categories: defaultCategories('en', NOW),
  scenarios: [baseScenario('en', NOW)],
  items: [rent],
  actuals: [],
});
const person = (role: Role) => ({ name: `Anna ${role}`, email: 'anna@example.com', role });
const status = (role: Role | null, extra: Record<string, unknown> = {}) => ({
  user: role ? person(role) : null,
  sso: { providerName: 'JSP-IT Business Suite' },
  suiteUrl: 'https://suite.example.test',
  ssoAuto: false,
  signedOut: false,
  ...extra,
});

let calls: { method: string; url: string; body: unknown }[] = [];

/** A server in server mode: answers by method and address. */
function server(answer: (method: string, url: string, body: unknown) => Answer | undefined) {
  calls = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ method, url, body });
    const a = (url === CONFIG_URL ? { body: { mode: 'server', providerName: 'JSP-IT Business Suite', suiteUrl: 'https://suite.example.test' } } : answer(method, url, body)) ?? {
      status: 404,
      body: { error: 'not_found' },
    };
    return new Response(a.status === 204 ? null : JSON.stringify(a.body ?? {}), { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  });
}

const signedIn = (role: Role, more: (method: string, url: string, body: unknown) => Answer | undefined = () => undefined) =>
  server((method, url, body) => {
    if (url === '/api/auth/status') return { body: status(role) };
    if (method === 'GET' && url === '/api/data') return { body: plan() };
    return more(method, url, body);
  });

const writes = () => calls.filter((c) => c.method !== 'GET');

async function start() {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-GB']);
  const u = userEvent.setup();
  render(<App today={TODAY} />);
  await screen.findByRole('navigation', { name: 'Main' });
  return u;
}

beforeEach(() => {
  window.location.hash = '';
  localStorage.clear();
});

describe('server mode', () => {
  it('goes straight to single sign-on and comes back to the page the person wanted', async () => {
    const assign = vi.spyOn(browser, 'assign').mockImplementation(() => undefined);
    window.location.hash = '#/forecast';
    server((_m, url) => (url === '/api/auth/status' ? { body: status(null, { ssoAuto: true }) } : undefined));
    render(<App today={TODAY} />);
    await waitFor(() => expect(assign).toHaveBeenCalledWith(`/auth/oidc/login?next=${encodeURIComponent('/#/forecast')}`));
    expect(calls.some((c) => c.url === '/api/data')).toBe(false);
    expect(localStorage.getItem(SERVER_MODE_KEY)).toBe('1');
  });

  it('shows the notice after signing out, and waits within the loop guard', async () => {
    const assign = vi.spyOn(browser, 'assign').mockImplementation(() => undefined);
    server((_m, url) => (url === '/api/auth/status' ? { body: status(null, { signedOut: true }) } : undefined));
    const { unmount } = render(<App today={TODAY} />);
    expect(await screen.findByText('You have signed out.')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in with JSP-IT Business Suite' })).toHaveAttribute('href', '/auth/oidc/login?next=%2F');
    unmount();
    server((_m, url) => (url === '/api/auth/status' ? { body: status(null) } : undefined));
    render(<App today={TODAY} />);
    expect(await screen.findByRole('link', { name: 'Sign in with JSP-IT Business Suite' })).toBeInTheDocument();
    expect(screen.queryByText('You have signed out.')).not.toBeInTheDocument();
    expect(assign).not.toHaveBeenCalled();
  });

  it('opens and closes the menu of narrow screens', async () => {
    signedIn('viewer');
    const u = await start();
    const button = screen.getByRole('button', { name: 'Menu' });
    const nav = screen.getByRole('navigation', { name: 'Main' });
    expect(button).toHaveAttribute('aria-controls', nav.id);
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await u.click(button);
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(nav).toHaveClass('open');
    await u.tab();
    await u.keyboard('{Escape}');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    expect(button).toHaveFocus();
    // Choosing a page closes it too.
    await u.click(button);
    await u.click(within(nav).getByRole('link', { name: 'Settings' }));
    expect(nav).not.toHaveClass('open');
  });

  it('shows viewers the shared plan read-only, with personal settings kept in the browser', async () => {
    signedIn('viewer');
    const u = await start();
    expect(screen.getByText(/You can view the plan but not change it/)).toBeInTheDocument();
    expect(screen.getByText('Anna viewer (viewer)')).toBeInTheDocument();
    // The link back to the suite is right after the menu button and before the app's name, and only there.
    const suiteLink = screen.getByRole('link', { name: 'JSP-IT Business Suite' });
    expect(suiteLink).toHaveAttribute('href', 'https://suite.example.test/');
    expect(suiteLink.previousElementSibling).toBe(screen.getByRole('button', { name: 'Menu' }));
    expect(suiteLink.nextElementSibling).toHaveClass('brand');
    expect(screen.getByText('Saved on the server')).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 1, name: 'Shared Company Ltd' })).toBeInTheDocument();

    await u.click(screen.getByRole('link', { name: 'Plan' }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Planned payments' })).toBeInTheDocument();
    expect(screen.getByText('Workshop rent')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add income' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Import CSV' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Edit: Workshop rent' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export CSV' })).toBeEnabled();

    await u.click(screen.getByRole('link', { name: 'Actuals' }));
    expect(await screen.findByLabelText('Actuals recorded through')).toHaveAttribute('readonly');
    expect(screen.queryByRole('button', { name: 'Add actual payment' })).not.toBeInTheDocument();

    await u.click(screen.getByRole('link', { name: 'Settings' }));
    expect(await screen.findByLabelText('Company name')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Save' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Add category' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Export backup (JSON)' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Restore from backup' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete all data' })).not.toBeInTheDocument();
    expect(screen.getByText(/Only an administrator can restore a backup/)).toBeInTheDocument();

    // The language is personal: a viewer may change it, and nothing is sent to the server.
    await u.selectOptions(screen.getByLabelText('Language', { selector: '#app-language' }), 'fi');
    expect(await screen.findByRole('heading', { level: 1, name: 'Asetukset' })).toBeInTheDocument();
    await new Promise((r) => setTimeout(r, 100));
    expect(writes()).toEqual([]);
    expect(JSON.parse(localStorage.getItem(PREFS_KEY)!)).toEqual({ language: 'fi', activeScenarioId: 'base', granularity: 'month' });
  });

  it('lets editors change the plan, sending each change with the versions it is based on', async () => {
    signedIn('editor', (method, url, body) => {
      if (method !== 'POST' || url !== '/api/changes') return undefined;
      const b = body as { settings?: unknown; remove?: unknown };
      return { body: { versions: b.settings ? { 'settings:default': 2 } : {} } };
    });
    const u = await start();
    expect(screen.queryByText(/You can view the plan but not change it/)).not.toBeInTheDocument();

    await u.click(screen.getByRole('link', { name: 'Settings' }));
    const name = await screen.findByLabelText('Company name');
    await u.clear(name);
    await u.type(name, 'Our Company Ltd');
    await u.click(screen.getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    const change = writes()[0]!;
    expect(change.url).toBe('/api/changes');
    expect(change.body).toMatchObject({ settings: { companyName: 'Our Company Ltd' }, base: { 'settings:default': 1 } });
    expect((change.body as { settings: object }).settings).not.toHaveProperty('language');
    // Editors do not replace the whole plan.
    expect(screen.queryByRole('button', { name: 'Restore from backup' })).not.toBeInTheDocument();

    await u.click(screen.getByRole('link', { name: 'Plan' }));
    await u.click(await screen.findByRole('button', { name: 'Delete: Workshop rent' }));
    await u.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes()[1]!.body).toEqual({ remove: { items: [rent.id] }, base: {} });
    expect(await screen.findByText('Saved on the server')).toBeInTheDocument();
  });

  it('loads the plan again and says so when someone else changed it at the same time', async () => {
    signedIn('editor', (method) => (method === 'POST' ? { status: 409, body: { error: 'conflict', key: 'settings:default' } } : undefined));
    const u = await start();
    await u.click(screen.getByRole('link', { name: 'Settings' }));
    const name = await screen.findByLabelText('Company name');
    await u.type(name, ' Oy');
    await u.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText(/Someone else changed the plan at the same time/)).toBeInTheDocument();
    await waitFor(() => expect(screen.getByLabelText('Company name')).toHaveValue('Shared Company Ltd'));
    expect(calls.filter((c) => c.url === '/api/data')).toHaveLength(2);
  });

  it('explains when the session has ended and keeps the change visible', async () => {
    signedIn('editor', (method) => (method === 'POST' ? { status: 401, body: { error: 'unauthenticated' } } : undefined));
    const u = await start();
    await u.click(screen.getByRole('link', { name: 'Settings' }));
    const name = await screen.findByLabelText('Company name');
    await u.clear(name);
    await u.type(name, 'Not saved yet');
    await u.click(screen.getByRole('button', { name: 'Save' }));
    const alert = await screen.findByText('Your session has ended. Sign in again to save your changes.');
    expect(within(alert.closest('[role="alert"]') as HTMLElement).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', expect.stringMatching(/^\/auth\/oidc\/login\?next=/));
    expect(screen.getByRole('heading', { level: 1, name: 'Settings' })).toBeInTheDocument();
  });

  it('lets administrators replace the whole plan, for example with a backup from a browser', async () => {
    signedIn('admin', (method, url) => (method === 'POST' && url === '/api/backup' ? { body: { ...plan(), items: [] } } : undefined));
    const u = await start();
    await u.click(screen.getByRole('link', { name: 'Settings' }));
    expect(await screen.findByRole('button', { name: 'Restore from backup' })).toBeInTheDocument();
    expect(screen.getByText(/To move a plan kept in a browser here/)).toBeInTheDocument();
    await u.click(screen.getByRole('button', { name: 'Delete all data' }));
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent('of the shared plan, for everyone?');
    await u.click(within(dialog).getByRole('button', { name: 'Delete all data' }));
    await waitFor(() => expect(writes()).toHaveLength(1));
    expect(writes()[0]!.body).toMatchObject({ format: 'cashflow-planner-backup', items: [], actuals: [] });
    expect(await screen.findByText('All data deleted.')).toBeInTheDocument();
  });

  it('imports Expense Calculator’s file into the shared plan, updating the earlier import in the same change', async () => {
    const monthly = { frequency: 'monthly' as const, interval: 1, until: '', count: 0, weekend: 'none' as const };
    const earlier = {
      ...newPlannedItem({ name: 'Workshop rent', direction: 'out', amount: 215_000, date: '2026-03-15', recurrence: monthly, categoryId: 'premises', source: 'expense-calculator', sourceRef: 'Workshop rent' }),
      version: 3,
      createdAt: NOW,
      updatedAt: NOW,
    };
    server((method, url) => {
      if (url === '/api/auth/status') return { body: status('editor') };
      if (method === 'GET' && url === '/api/data') return { body: { ...plan(), items: [rent, earlier] } };
      if (method === 'POST' && url === '/api/changes') return { body: { versions: {} } };
      return undefined;
    });
    const u = await start();
    await u.click(screen.getByRole('link', { name: 'Plan' }));
    await u.click(await screen.findByRole('button', { name: 'From Expense Calculator' }));
    const dialog = await screen.findByRole('dialog', { name: 'Import from Expense Calculator' });
    const file = 'expense-calculator-updated-en.csv';
    await u.upload(within(dialog).getByLabelText('CSV file'), new File([readFileSync(resolve('samples', file), 'utf8')], file, { type: 'text/csv' }));
    const rows = within(await within(dialog).findByRole('table', { name: 'Payments from the file' })).getAllByRole('row', { name: /Workshop rent/ });
    // The payment entered by hand with the same name is not touched.
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('Updated: amount, notes');
    await u.click(within(dialog).getByRole('button', { name: 'Import and update (6)' }));
    expect(await screen.findByText('Imported from Expense Calculator: 5 new, 1 updated, 0 removed.')).toBeInTheDocument();

    type Body = { put?: { items?: PlannedItem[]; categories?: unknown[] }; base: Record<string, number> };
    await waitFor(() => expect(writes().some((w) => (w.body as Body).put?.items)).toBe(true));
    const change = writes().find((w) => (w.body as Body).put?.items)!.body as Body;
    expect(change.put!.items).toHaveLength(6);
    expect(change.put!.items!.find((i) => i.id === earlier.id)).toMatchObject({ amount: 225_000, notes: 'New lease from January', source: 'expense-calculator' });
    expect(change.put!.items!.some((i) => i.id === rent.id)).toBe(false);
    expect(change.base).toEqual({ [`items:${earlier.id}`]: 3 });
  });

  it('signs out at the provider', async () => {
    const assign = vi.spyOn(browser, 'assign').mockImplementation(() => undefined);
    signedIn('viewer', (method, url) => (method === 'POST' && url === '/api/auth/logout' ? { body: { ok: true, logoutUrl: 'https://auth.example.test/logout?id_token_hint=x' } } : undefined));
    const u = await start();
    await u.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith('https://auth.example.test/logout?id_token_hint=x'));
  });

  it('says so when the server does not answer, instead of starting an empty plan in the browser', async () => {
    server((_m, url) => (url === '/api/auth/status' ? { status: 502, body: {} } : undefined));
    const { unmount } = render(<App today={TODAY} />);
    expect(await screen.findByRole('heading', { name: 'The server cannot be reached' })).toBeInTheDocument();
    unmount();
    // A browser that has used the server does not fall back to local mode when the network is down.
    localStorage.setItem(SERVER_MODE_KEY, '1');
    const open = vi.fn();
    vi.spyOn(window, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    render(<App today={TODAY} open={open} />);
    expect(await screen.findByRole('heading', { name: 'The server cannot be reached' })).toBeInTheDocument();
    expect(open).not.toHaveBeenCalled();
  });
});

describe('local mode', () => {
  it('is used when the site has no server (404) and works as before', async () => {
    localStorage.setItem(SERVER_MODE_KEY, '1');
    vi.spyOn(window, 'fetch').mockResolvedValue(new Response('Not found', { status: 404 }));
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-GB']);
    const factory = new IDBFactory();
    render(<App today={TODAY} open={async (language) => AppStore.open(language, await Database.open('local', factory), TODAY)} />);
    await screen.findByRole('navigation', { name: 'Main' });
    expect(screen.getByText('Saved on this device')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Load the example company' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Sign out' })).not.toBeInTheDocument();
    expect(localStorage.getItem(SERVER_MODE_KEY)).toBeNull();
  });

  it('is used on a static host that serves the build file api/config, asked relative to the page', async () => {
    localStorage.setItem(SERVER_MODE_KEY, '1');
    const fetch = vi.spyOn(window, 'fetch').mockResolvedValue(new Response('{"mode":"local"}\n', { status: 200 }));
    await expect(detectServerMode()).resolves.toBeNull();
    expect(fetch.mock.calls[0]![0]).toBe(CONFIG_URL);
    expect(CONFIG_URL).toBe('./api/config');
    expect(localStorage.getItem(SERVER_MODE_KEY)).toBeNull();
  });
});
