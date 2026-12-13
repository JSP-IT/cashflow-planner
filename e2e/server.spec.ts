// Server mode in the browser. The browser answers the server's API itself (the configuration, the signed-in person and
// the shared plan), so these tests need no single sign-on provider; the server's own tests are in server/test.
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const BACKUP = JSON.parse(readFileSync(new URL('../samples/sample-backup.json', import.meta.url), 'utf8'));
const PLAN = { settings: BACKUP.settings, categories: BACKUP.categories, scenarios: BACKUP.scenarios, items: BACKUP.items, actuals: BACKUP.actuals };
const SUITE = 'https://suite.example.com';

type Role = 'viewer' | 'editor' | 'admin';

/** Plays the server for a browser context; returns the bodies of the changes the page sends. */
async function playServer(context: BrowserContext, role: Role | null, { signedOut = false, bar = null as unknown } = {}) {
  const changes: { body: unknown; headers: Record<string, string> }[] = [];
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  const user = role && { name: 'Sanna Lehtonen', email: 'sanna@example.com', role };
  await context.route('**/api/config', (route) => route.fulfill(json({ mode: 'server', providerName: 'Example SSO', suiteUrl: SUITE })));
  await context.route('**/api/auth/status', (route) =>
    route.fulfill(json({ user, sso: { providerName: 'Example SSO' }, suiteUrl: SUITE, ...(bar ? { suiteBar: true } : {}), ssoAuto: !signedOut, signedOut })),
  );
  if (bar) {
    // The suite bar: this app's server answers with what the dashboard said, and takes dismissals.
    await context.route('**/api/suite-bar', (route) => route.fulfill(json(bar)));
    await context.route('**/api/suite-bar/messages/*/dismiss', (route) => {
      changes.push({ body: route.request().url(), headers: route.request().headers() });
      return route.fulfill({ status: 204 });
    });
  }
  await context.route('**/api/data', (route) => route.fulfill(json(PLAN)));
  await context.route('**/api/changes', (route) => {
    changes.push({ body: route.request().postDataJSON(), headers: route.request().headers() });
    return route.fulfill(json({ versions: {} }));
  });
  return changes;
}

async function axe(page: Page, name: string) {
  await page.addScriptTag({ content: AXE });
  const result = await page.evaluate(async () => {
    const run = (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: { id: string; nodes: { target: string[]; failureSummary: string }[] }[] }> } }).axe;
    return run.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
  });
  expect(result.violations.map((v) => `${name}: ${v.id} ${v.nodes.map((n) => `${n.target.join(' ')} (${n.failureSummary})`).join('; ')}`)).toEqual([]);
}

test('an editor changes the shared plan; the change goes to the server with the CSRF header', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  const changes = await playServer(context, 'editor');
  const page = await context.newPage();
  await page.goto('./#/plan');
  await expect(page.getByRole('link', { name: 'Back to JSP-IT Business Suite' })).toHaveAttribute('href', SUITE);
  // The name gives way to the navigation on narrower screens; the email address is its title.
  await expect(page.locator('.user-name')).toHaveText('Sanna Lehtonen (editor)');
  await page.getByRole('button', { name: 'Add payment' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Name').fill('Office cleaning');
  await dialog.getByLabel('Amount').fill('450');
  await dialog.getByRole('button', { name: 'Save', exact: true }).click();
  await expect.poll(() => changes.length).toBe(1);
  expect(changes[0]!.headers['x-requested-with']).toBe('cashflow-planner');
  expect(changes[0]!.body).toMatchObject({ put: { items: [{ name: 'Office cleaning', amount: 45000 }] } });
  // Restoring a backup and deleting everything are for administrators.
  await page.goto('./#/settings');
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Delete all/ })).toHaveCount(0);
  await context.close();
});

test('a viewer sees the plan read-only', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await playServer(context, 'viewer');
  const page = await context.newPage();
  await page.goto('./#/plan');
  await expect(page.getByText('You can view the plan but not change it.', { exact: false })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add payment' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Export CSV' })).toBeVisible();
  await context.close();
});

const BAR = {
  unread: 3,
  unreadText: '3 unread',
  complete: true,
  panelUrl: `${SUITE}/notifications`,
  messages: [
    { id: 7, severity: 'warning', text: 'Service break on Saturday from 8 to 10.', link: 'https://status.example.com/' },
    { id: 8, severity: 'info', text: 'The new price list is in use from Monday.', link: null },
  ],
};

for (const scheme of ['light', 'dark'] as const) {
  test(`shows the suite's bell and messages, readable and accessible (${scheme})`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: scheme, bypassCSP: true, serviceWorkers: 'block' });
    const changes = await playServer(context, 'editor', { bar: BAR });
    const page = await context.newPage();
    await page.goto('./#/');
    const bell = page.getByRole('link', { name: 'Notifications, 3 unread' });
    await expect(bell).toHaveAttribute('href', `${SUITE}/notifications`);
    await expect(page.getByRole('link', { name: 'Back to JSP-IT Business Suite' })).toBeVisible();
    await expect(page.getByText('Warning:', { exact: true })).toBeVisible();
    await expect(page.getByText('Notice:', { exact: true })).toBeVisible();
    await axe(page, `suite bar ${scheme}`);
    await page.getByRole('button', { name: 'Dismiss' }).first().click();
    await expect(page.getByText('Warning:', { exact: true })).toHaveCount(0);
    await expect(page.locator('main')).toBeFocused();
    await expect.poll(() => changes.length).toBe(1);
    expect(changes[0]!.body).toMatch(/\/api\/suite-bar\/messages\/7\/dismiss$/);
    expect(changes[0]!.headers['x-requested-with']).toBe('cashflow-planner');
    await context.close();
  });
}

test('shows no bell when the server has no suite bar', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await playServer(context, 'editor');
  const page = await context.newPage();
  await page.goto('./#/');
  await expect(page.getByRole('link', { name: 'Back to JSP-IT Business Suite' })).toBeVisible();
  await expect(page.locator('main h1')).toHaveCount(1);
  await expect(page.locator('.suite-bell')).toHaveCount(0);
  await expect(page.locator('.suite-banners')).toHaveCount(0);
  await context.close();
});

for (const scheme of ['light', 'dark'] as const) {
  for (const language of ['en-GB', 'fi-FI']) {
    test(`has no accessibility violations in server mode (${scheme}, ${language})`, async ({ browser }) => {
      // axe is injected as a script, which the page's Content-Security-Policy would refuse.
      const context = await browser.newContext({ colorScheme: scheme, locale: language, bypassCSP: true, serviceWorkers: 'block' });
      await playServer(context, 'admin');
      const page = await context.newPage();
      for (const path of ['', 'plan', 'settings']) {
        await page.goto(`./#/${path}`);
        await expect(page.locator('main h1')).toHaveCount(1);
        await expect(page.locator('.user-tools')).toBeVisible();
        await axe(page, path || 'overview');
      }
      await context.close();

      const viewerContext = await browser.newContext({ colorScheme: scheme, locale: language, bypassCSP: true, serviceWorkers: 'block' });
      await playServer(viewerContext, 'viewer');
      const viewer = await viewerContext.newPage();
      for (const path of ['plan', 'actuals', 'settings']) {
        await viewer.goto(`./#/${path}`);
        await expect(viewer.locator('.access-note')).toBeVisible();
        await axe(viewer, `viewer ${path}`);
      }
      await viewerContext.close();

      const signedOut = await browser.newContext({ colorScheme: scheme, locale: language, bypassCSP: true, serviceWorkers: 'block' });
      await playServer(signedOut, null, { signedOut: true });
      const signIn = await signedOut.newPage();
      await signIn.goto('./');
      await expect(signIn.locator('.sign-in-card')).toBeVisible();
      await axe(signIn, 'sign-in');
      await signedOut.close();
    });
  }
}
