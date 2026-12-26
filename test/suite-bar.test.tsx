// The suite bar in server mode: the bell next to the link back to the dashboard and the administrators' messages under
// the header, from this app's own /api/suite-bar. The server is played by a fake fetch.
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App';
import { loadSuiteBar, SUITE_BAR_REFRESH_MS, SUITE_BAR_TIMEOUT_MS } from '../src/components/SuiteBar';
import { baseScenario, defaultCategories, defaultSettings, sharedSettings } from '../src/domain/defaults';
import { CONFIG_URL } from '../src/session';
import { PREFS_KEY } from '../src/storage/remote';

const SUITE_URL = 'https://suite.example.test';
const TODAY = '2026-03-10';
const NOW = '2026-03-01T08:00:00.000Z';
const plan = () => ({
  settings: { ...sharedSettings(defaultSettings('en', TODAY, NOW)), companyName: 'Shared Company Ltd' },
  categories: defaultCategories('en', NOW),
  scenarios: [baseScenario('en', NOW)],
  items: [],
  actuals: [],
});
const bar = {
  unread: 3,
  unreadText: '3 unread',
  complete: true,
  panelUrl: `${SUITE_URL}/notifications?from=app`,
  messages: [
    { id: 7, severity: 'warning', text: 'Service break on Saturday from 8 to 10.', link: 'https://status.example.test/' },
    { id: 8, severity: 'info', text: '<img src=x onerror="alert(1)"> New price list', link: null },
  ],
};

type Answer = { status?: number; body?: unknown; raw?: string };
let calls: { method: string; url: string; init: RequestInit | undefined }[] = [];

/** The app's server in server mode with SUITE_URL: `answer` gives the answer of /api/suite-bar. */
function server(answer: () => Answer, status: Record<string, unknown> = {}, put: Answer = { status: 204 }) {
  calls = [];
  vi.spyOn(window, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ method, url, init });
    let a: Answer | undefined;
    if (url === CONFIG_URL) a = { body: { mode: 'server', suiteUrl: SUITE_URL } };
    else if (url === '/api/auth/status')
      a = {
        body: {
          user: { name: 'Anna Editor', email: 'anna@example.com', role: 'editor' },
          sso: { providerName: 'Business Suite' },
          suiteUrl: SUITE_URL,
          suiteBar: true,
          ssoAuto: false,
          signedOut: false,
          ...status,
        },
      };
    else if (method === 'GET' && url === '/api/data') a = { body: plan() };
    else if (url === '/api/suite-bar') a = answer();
    else if (url.startsWith('/api/suite-bar/messages/')) a = { status: 204 };
    else if (method === 'PUT' && url === '/api/suite-bar/language') a = put;
    a ??= { status: 404, body: { error: 'not_found' } };
    const body = a.status === 204 ? null : (a.raw ?? JSON.stringify(a.body ?? {}));
    return new Response(body, { status: a.status ?? 200, headers: { 'Content-Type': 'application/json' } });
  });
}

const barCalls = () => calls.filter((c) => c.url === '/api/suite-bar');

async function start(languages = ['en-GB']) {
  vi.spyOn(navigator, 'languages', 'get').mockReturnValue(languages);
  const view = render(<App today={TODAY} />);
  await screen.findByRole('navigation', { name: languages[0]!.startsWith('fi') ? 'Päävalikko' : 'Main' });
  return view;
}

beforeEach(() => {
  window.location.hash = '';
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('suite bar', () => {
  it('shows the bell with the unread count and the messages as banners, texts as plain text', async () => {
    server(() => ({ body: bar }));
    const { container } = await start();
    const bell = await screen.findByRole('link', { name: 'Notifications, 3 unread' });
    expect(bell).toHaveAttribute('href', `${SUITE_URL}/notifications?from=app`);
    expect(within(bell).getByText('3')).toHaveAttribute('aria-hidden', 'true');
    expect(bell.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    // The link back to the dashboard stays.
    expect(screen.getByRole('link', { name: 'Business Suite' })).toHaveAttribute('href', `${SUITE_URL}/`);
    // The severity in words, the text as plain text and "Read more".
    expect(screen.getByText('Warning:')).toBeInTheDocument();
    expect(screen.getByText('Service break on Saturday from 8 to 10.', { exact: false })).toBeInTheDocument();
    const more = screen.getByRole('link', { name: /^Read more/ });
    expect(more).toHaveAttribute('href', 'https://status.example.test/');
    expect(more).toHaveAttribute('target', '_blank');
    expect(more).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByText('Notice:')).toBeInTheDocument();
    expect(screen.getByText('<img src=x onerror="alert(1)"> New price list', { exact: false })).toBeInTheDocument();
    expect(container.querySelector('img')).toBeNull();
    // Asked once, after the page appeared, with the session cookie and the page's language.
    expect(barCalls()).toHaveLength(1);
    expect(barCalls()[0]!.init?.credentials).toBe('same-origin');
    expect((barCalls()[0]!.init?.headers as Record<string, string>)['Accept-Language']).toBe('en');
  });

  it('dismisses a message: forwards it with the CSRF header, removes the banner and moves focus to the main content', async () => {
    server(() => ({ body: bar }));
    await start();
    const dismiss = await screen.findAllByRole('button', { name: 'Dismiss' });
    expect(dismiss).toHaveLength(2);
    await userEvent.click(dismiss[0]!);
    await waitFor(() => expect(screen.queryByText('Warning:')).not.toBeInTheDocument());
    expect(screen.getByText('Notice:')).toBeInTheDocument();
    expect(document.activeElement).toBe(document.getElementById('main'));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/suite-bar/messages/7/dismiss')).toBe(true));
    const post = calls.find((c) => c.url === '/api/suite-bar/messages/7/dismiss')!;
    expect(post.method).toBe('POST');
    expect((post.init?.headers as Record<string, string>)['X-Requested-With']).toBe('cashflow-planner');
  });

  it('shows nothing but the link back to the dashboard when there is no bar', async () => {
    const answers: Answer[] = [
      { status: 204 },
      { status: 404, body: { error: 'not_found' } },
      { status: 401, body: { error: 'unauthenticated', message: 'x' } },
      { status: 500, body: {} },
      { body: { unread: 'many' } },
      { raw: '<!doctype html><title>Not the API</title>' },
    ];
    for (const answer of answers) {
      server(() => answer);
      const view = await start();
      await waitFor(() => expect(barCalls()).toHaveLength(1));
      await act(async () => undefined);
      expect(screen.getByRole('link', { name: 'Business Suite' })).toBeInTheDocument();
      expect(screen.queryByRole('link', { name: /^Notifications/ })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Dismiss' })).not.toBeInTheDocument();
      // The page itself works, and a 401 of the bar does not end the session.
      expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
      view.unmount();
    }
  });

  it('does not ask without the suite bar (no SUITE_URL, or an older server)', async () => {
    for (const status of [{ suiteBar: false }, { suiteBar: undefined }, { suiteUrl: null }]) {
      server(() => ({ body: bar }), status);
      const view = await start();
      await act(async () => undefined);
      expect(barCalls()).toHaveLength(0);
      expect(screen.queryByRole('link', { name: /^Notifications/ })).not.toBeInTheDocument();
      view.unmount();
    }
  });

  it('shows 99+ above 99 and no badge at zero, in Finnish', async () => {
    server(() => ({ body: { ...bar, unread: 120, unreadText: '120 lukematonta', messages: [{ id: 9, severity: 'warning', text: 'Huoltokatko', link: null }] } }));
    const view = await start(['fi-FI']);
    const bell = await screen.findByRole('link', { name: 'Ilmoitukset, 120 lukematonta' });
    expect(within(bell).getByText('99+')).toBeInTheDocument();
    expect(screen.getByText('Varoitus:')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sulje' })).toBeInTheDocument();
    expect((barCalls()[0]!.init?.headers as Record<string, string>)['Accept-Language']).toBe('fi');
    view.unmount();

    server(() => ({ body: { ...bar, unread: 0, unreadText: '0 lukematonta', messages: [] } }));
    const { container } = await start(['fi-FI']);
    expect(await screen.findByRole('link', { name: 'Ilmoitukset' })).toBeInTheDocument();
    expect(container.querySelector('.suite-bell-badge')).toBeNull();
  });

  it('asks again every five minutes and announces only a growing count', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let unread = 3;
    server(() => ({ body: { ...bar, unread, unreadText: `${unread} unread`, messages: [] } }));
    await start();
    await screen.findByRole('link', { name: 'Notifications, 3 unread' });
    const live = document.querySelector('.suite-bar-live')!;
    expect(live).toHaveAttribute('aria-live', 'polite');
    expect(live).toHaveTextContent('');

    unread = 5;
    await act(() => vi.advanceTimersByTimeAsync(SUITE_BAR_REFRESH_MS));
    await screen.findByRole('link', { name: 'Notifications, 5 unread' });
    expect(live).toHaveTextContent('5 unread');

    unread = 2;
    await act(() => vi.advanceTimersByTimeAsync(SUITE_BAR_REFRESH_MS));
    await screen.findByRole('link', { name: 'Notifications, 2 unread' });
    expect(live).toHaveTextContent('5 unread');
    expect(barCalls()).toHaveLength(3);
  });

  it('gives up after three seconds', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | undefined;
    vi.spyOn(window, 'fetch').mockImplementation(
      (_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          signal = init?.signal ?? undefined;
          signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        }),
    );
    const answer = loadSuiteBar('en');
    await vi.advanceTimersByTimeAsync(SUITE_BAR_TIMEOUT_MS - 1);
    expect(signal?.aborted).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(signal?.aborted).toBe(true);
    expect(await answer).toBeNull();
  });
});

describe('the language of the suite', () => {
  const puts = () => calls.filter((c) => c.method === 'PUT').map((c) => c.init);
  const asked = () => barCalls().map((c) => (c.init?.headers as Record<string, string>)['Accept-Language']);
  const suite = (language?: string) => () => ({ body: { ...bar, language } });
  const saved = () => (JSON.parse(localStorage.getItem(PREFS_KEY) ?? '{}') as { language?: string }).language;

  it('is taken into use and saved like a choice in the app, and not told back', async () => {
    server(suite('fi'));
    await start();
    expect(await screen.findByRole('navigation', { name: 'Päävalikko' })).toBeInTheDocument();
    await waitFor(() => expect(saved()).toBe('fi'));
    // Asked once more, for the bar's texts in the new language.
    await waitFor(() => expect(asked()).toEqual(['en', 'fi']));
    // Only this browser: nothing goes to the shared plan.
    expect(puts()).toEqual([]);
  });

  it('changes nothing when it is missing or unknown', async () => {
    for (const language of [undefined, 'sv', 'en']) {
      server(suite(language));
      await start();
      await screen.findByRole('link', { name: 'Notifications, 3 unread' });
      expect(document.documentElement.lang).toBe('en');
      expect(saved()).toBeUndefined();
      expect(barCalls()).toHaveLength(1);
      cleanup();
    }
  });

  it('never goes back and forth', async () => {
    let n = 0;
    server(() => ({ body: { ...bar, language: n++ % 2 ? 'en' : 'fi' } }));
    await start();
    await waitFor(() => expect(barCalls()).toHaveLength(2));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(barCalls()).toHaveLength(2);
    expect(document.documentElement.lang).toBe('fi');
  });

  it('is told to the suite when the person changes it, also when the suite does not answer', async () => {
    for (const put of [{ status: 204 }, { status: 502, body: {} }]) {
      localStorage.clear();
      // The suite's old answer does not turn the choice back.
      server(suite('en'), {}, put);
      await start();
      const u = userEvent.setup();
      await screen.findByRole('link', { name: 'Notifications, 3 unread' });
      await u.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'fi');
      expect(document.documentElement.lang).toBe('fi');
      await waitFor(() => expect(barCalls()).toHaveLength(2));
      expect(calls.slice(-2).map((c) => `${c.method} ${c.url}`)).toEqual(['PUT /api/suite-bar/language', 'GET /api/suite-bar']);
      expect(puts()).toMatchObject([{ body: '{"language":"fi"}', headers: { 'X-Requested-With': 'cashflow-planner' } }]);
      await waitFor(() => expect(saved()).toBe('fi'));
      expect(document.documentElement.lang).toBe('fi');
      cleanup();
    }
  });

  it('is the app’s own without the suite', async () => {
    server(suite('en'), { suiteBar: false });
    await start();
    const u = userEvent.setup();
    await u.selectOptions(screen.getByRole('combobox', { name: 'Language' }), 'fi');
    await waitFor(() => expect(saved()).toBe('fi'));
    expect(barCalls()).toEqual([]);
  });

  it('of the sign-in is used from the first page on, whatever this browser had saved', async () => {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ language: 'en', granularity: 'week' }));
    server(suite('fi'), { language: 'fi' });
    vi.spyOn(navigator, 'languages', 'get').mockReturnValue(['en-GB']);
    render(<App today={TODAY} />);
    await screen.findByRole('navigation', { name: 'Päävalikko' });
    // The other personal settings stay.
    expect(JSON.parse(localStorage.getItem(PREFS_KEY)!)).toMatchObject({ language: 'fi', granularity: 'week' });
    await waitFor(() => expect(asked()).toEqual(['fi']));
  });

  it('does not clear what the person has typed in the settings', async () => {
    window.location.hash = '#/settings';
    let language = 'en';
    vi.useFakeTimers({ shouldAdvanceTime: true });
    server(() => ({ body: { ...bar, language } }));
    await start();
    const u = userEvent.setup({ advanceTimers: vi.advanceTimersByTimeAsync });
    const name = await screen.findByLabelText('Company name');
    await u.clear(name);
    await u.type(name, 'Half-written');
    language = 'fi';
    await act(() => vi.advanceTimersByTimeAsync(SUITE_BAR_REFRESH_MS));
    await screen.findByRole('navigation', { name: 'Päävalikko' });
    expect(screen.getByDisplayValue('Half-written')).toBe(name);
  });
});
