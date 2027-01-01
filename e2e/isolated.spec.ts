// The application's own server in a real browser with a profile on the disk, which is closed and started again while the
// server is down. An isolated server gives a local mode that works offline and connects nowhere; in server mode the
// offline copy holds nothing of the shared plan and is no way around the sign-in.
import { readdirSync } from 'node:fs';
import { chromium, expect, test, type Page, type TestInfo } from '@playwright/test';
import { person, startProvider, type FakeProvider } from '../server/test/oidc-provider.ts';
import { freePort, otherSystem, startApp } from './app-server';
import { watchRequests } from './static-site';

// E2E_BASE_URL tests a running site instead, without a build here.
test.skip(!!process.env.E2E_BASE_URL, 'needs the build in dist/');

/** Starts the browser with the test's own profile, as after the computer has been restarted. */
async function startBrowser(testInfo: TestInfo) {
  const { channel, locale, timezoneId } = testInfo.project.use;
  const context = await chromium.launchPersistentContext(testInfo.outputPath('profile'), { channel, locale, timezoneId });
  return { context, page: context.pages()[0] ?? (await context.newPage()) };
}

async function addPayment(page: Page, name: string) {
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Plan' }).click();
  await page.getByRole('button', { name: 'Add payment' }).click();
  const dialog = page.getByRole('dialog', { name: 'New payment' });
  await dialog.getByLabel('Name').fill(name);
  await dialog.getByLabel('Amount').fill('450');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('rowheader', { name })).toBeVisible();
}

/** Waits until the browser has all the files of a version. */
const readyOffline = (page: Page) => page.evaluate(async () => void (await navigator.serviceWorker.ready));

/** Everything in the browser's caches: the cache, the path and the content. */
const cached = (page: Page) =>
  page.evaluate(async () => {
    const all: { name: string; path: string; content: string }[] = [];
    for (const name of await caches.keys()) {
      const cache = await caches.open(name);
      for (const request of await cache.keys()) {
        all.push({ name, path: new URL(request.url).pathname, content: await (await cache.match(request))!.text() });
      }
    }
    return all;
  });

/** The files of the build as the browser asks for them. */
const buildFiles = () =>
  readdirSync('dist', { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => `${f.parentPath}/${f.name}`.replace(/\\/g, '/').slice('dist'.length))
    .filter((path) => path !== '/api/config' && path !== '/sw.js')
    // The page under both of its addresses.
    .concat('/')
    .sort();

test('an isolated server gives a local mode that connects nowhere and opens without the server', async () => {
  test.slow();
  const testInfo = test.info();
  const port = await freePort();
  const other = await otherSystem();
  const elsewhere = `http://127.0.0.1:${other.port}`;
  // Settings of connections that an isolated server must leave alone.
  const app = await startApp(port, { ISOLATED_MODE: 'true', SUITE_URL: elsewhere, SUITE_INTERNAL_URL: elsewhere, SUITE_CASHFLOW_URLS: elsewhere, SUITE_RECORDED_PAYMENTS_URL: elsewhere });
  let { context, page } = await startBrowser(testInfo);
  let forbidden = await watchRequests(context, app.origin);
  await page.goto(app.origin);
  await addPayment(page, 'Office cleaning');
  await expect(page.locator('.save-status')).toHaveText('Saved on this device');
  await readyOffline(page);
  expect(forbidden).toEqual([]);

  // No server, no network and a new browser.
  await context.close();
  await app.stop();
  ({ context, page } = await startBrowser(testInfo));
  forbidden = await watchRequests(context, app.origin);
  await context.setOffline(true);
  await page.goto(app.origin);
  await addPayment(page, 'Fire inspection');
  await expect(page.getByRole('rowheader', { name: 'Office cleaning' })).toBeVisible();
  expect(forbidden).toEqual([]);
  expect(other.requests).toEqual([]);
  await context.close();
  await other.close();
});

test('in server mode the browser stores no shared record, and shows none without the server', async () => {
  test.slow();
  const testInfo = test.info();
  const SECRET = 'Confidential shared payment';
  const provider = await startProvider();
  const port = await freePort();
  const settings = {
    OIDC_ISSUER: provider.issuer,
    OIDC_CLIENT_SECRET: 'test-secret',
    PUBLIC_URL: `http://127.0.0.1:${port}`,
    DATABASE_PATH: testInfo.outputPath('shared.db'),
  };
  let app = await startApp(port, settings);
  let { context, page } = await startBrowser(testInfo);
  await context.addCookies([await signIn(app.origin, provider)]);
  await page.goto(app.origin);
  await addPayment(page, SECRET);
  await expect(page.locator('.save-status')).toHaveText('Saved on the server');
  await readyOffline(page);
  // Once more, now through the service worker.
  await page.reload();
  await expect(page.getByRole('rowheader', { name: SECRET })).toBeVisible();
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);

  /** The browser has the files of the build and the person's own settings; nothing of the plan. */
  const expectNothingShared = async () => {
    const files = await cached(page);
    expect(files.map((f) => f.path).sort()).toEqual(buildFiles());
    expect(files.filter((f) => f.content.includes(SECRET))).toEqual([]);
    expect(await page.evaluate(async () => (await indexedDB.databases()).map((d) => d.name))).toEqual([]);
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).not.toContain(SECRET);
  };
  await expectNothingShared();

  // Without the server the page opens, but it says so instead of showing the shared plan or an empty local one.
  await context.close();
  await app.stop();
  ({ context, page } = await startBrowser(testInfo));
  await page.goto(app.origin);
  await expect(page.getByText('The plan is kept on your organisation’s server, which does not answer right now.')).toBeVisible();
  await expect(page.locator('body')).not.toContainText(SECRET);
  await expect(page.getByRole('button', { name: 'Add payment' })).toHaveCount(0);
  for (const path of ['/api/data', '/api/backup', '/api/auth/status', '/api/config']) {
    expect(await page.evaluate((p) => fetch(p).then(() => 'answered', () => 'failed'), path), path).toBe('failed');
  }
  await expectNothingShared();
  // Sign-in is the server's: the stored page never stands in for it.
  await expect(page.goto(`${app.origin}/auth/oidc/login`)).rejects.toThrow(/ERR_CONNECTION_REFUSED/);

  // The server is back, but the session is not: the stored page gives no way around the sign-in.
  app = await startApp(port, settings);
  await context.clearCookies();
  const answers: number[] = [];
  page.on('response', (r) => r.url().includes('/api/data') && answers.push(r.status()));
  await page.route('**/auth/oidc/login*', (route) => route.fulfill({ status: 200, contentType: 'text/plain', body: 'The sign-in page' }));
  await page.goto(app.origin);
  await expect(page.getByText('The sign-in page')).toBeVisible();
  expect(answers).toEqual([]);
  expect((await fetch(`${app.origin}/api/data`)).status).toBe(401);

  await context.close();
  await app.stop();
  await provider.close();
});

/** Signs an editor in through the stand-in provider, as the browser would, and returns the session's cookie. */
async function signIn(origin: string, provider: FakeProvider) {
  const start = await fetch(`${origin}/auth/oidc/login?next=/`, { redirect: 'manual' });
  const query = new URL(start.headers.get('location')!).searchParams;
  const claims = { ...person('sub-editor', 'editor@example.com', 'cashflow-planner', 'editor'), nonce: query.get('nonce') };
  provider.expectCode('code-1', await provider.sign(claims), query.get('code_challenge')!);
  const callback = await fetch(`${origin}/auth/oidc/callback?code=code-1&state=${encodeURIComponent(query.get('state')!)}`, {
    redirect: 'manual',
    headers: { cookie: start.headers.getSetCookie()[0]!.split(';')[0]! },
  });
  const [name, value] = callback.headers.getSetCookie().find((c) => /^\w+_session=./.test(c))!.split(';')[0]!.split('=') as [string, string];
  return { name, value, url: origin, httpOnly: true, sameSite: 'Strict' as const };
}
