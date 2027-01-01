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
async function playServer(context: BrowserContext, role: Role | null, { signedOut = false, bar = null as unknown, linked = null as unknown, received = null as unknown } = {}) {
  const changes: { body: unknown; headers: Record<string, string> }[] = [];
  const json = (body: unknown) => ({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
  const user = role && { name: 'Sanna Lehtonen', email: 'sanna@example.com', role };
  await context.route('**/api/config', (route) => route.fulfill(json({ mode: 'server', providerName: 'Example SSO', suiteUrl: SUITE })));
  await context.route('**/api/auth/status', (route) =>
    route.fulfill(
      json({ user, sso: { providerName: 'Example SSO' }, suiteUrl: SUITE, ...(bar ? { suiteBar: true } : {}), ...(linked ? { linkedPayments: true } : {}), ...(received ? { receivedPayments: true } : {}), ssoAuto: !signedOut, signedOut }),
    ),
  );
  if (linked) {
    // The expected payments of other apps: this app's server answers with what the apps gave.
    await context.route('**/api/linked-payments*', (route) => route.fulfill(json(linked)));
  }
  // The payments recorded in Invoicing.
  if (received) await context.route('**/api/received-payments*', (route) => route.fulfill(json(received)));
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
  await expect(page.getByRole('link', { name: 'Business Suite' })).toHaveAttribute('href', `${SUITE}/`);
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
    await expect(page.getByRole('link', { name: 'Business Suite' })).toBeVisible();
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

const payment = (no: number, fields: object) => ({ id: `payment:${no}`, source: `invoice:${no}`, direction: 'in', date: '2026-12-10', amount: 125_550, title: `2026-00${no} Website`, counterparty: 'Example Media Oy', url: `https://invoices.example.com/invoices/${no}`, ...fields });
const RECEIVED = { state: 'ok', app: 'invoicing', name: 'Invoicing', currency: 'EUR', range: { from: '2026-12-01', to: '2026-12-13' }, partial: false, payments: [payment(31, {}), payment(32, { amount: 99_000 })] };

for (const [scheme, width] of [
  ['light', 1280],
  ['dark', 390],
] as const) {
  test(`takes the payments recorded in Invoicing into the actuals, readable and accessible (${scheme}, ${width} px)`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: scheme, viewport: { width, height: 900 }, bypassCSP: true, serviceWorkers: 'block' });
    const changes = await playServer(context, 'editor', { received: RECEIVED });
    const page = await context.newPage();
    await page.goto('./#/forecast');
    await expect(page.getByText('2 payments recorded in Invoicing are not in the plan yet.')).toBeVisible();
    await page.getByRole('link', { name: 'Open actuals' }).click();
    const section = page.getByRole('region', { name: 'Payments recorded in Invoicing' });
    await expect(section.getByRole('link', { name: /2026-0031 Website/ })).toHaveAttribute('href', 'https://invoices.example.com/invoices/31');
    await axe(page, `recorded payments ${scheme}`);
    // Nothing is wider than the page.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await section.getByLabel('In the plan: 2026-0032 Website').selectOption({ label: 'Do not add' });
    await section.getByRole('button', { name: 'Save choices' }).click();
    await expect(page.getByText('The choices were saved.')).toBeVisible();
    expect(changes).toHaveLength(1);
    expect(changes[0]!.body).toMatchObject({
      put: { actuals: [{ name: '2026-0031 Website, Example Media Oy', amount: 125_550, source: 'suite', payment: { app: 'invoicing', id: 'payment:31' } }], links: [{ source: 'payment:32', excluded: true }] },
    });
    await section.getByText('Not added (1)').click();
    await axe(page, `recorded payments after ${scheme}`);
    await context.close();
  });
}

const LINKED = {
  range: { from: '2026-12-01', to: '2027-09-30' },
  signIn: false,
  sources: [
    {
      app: 'quotation-calculator',
      name: 'Quotation Calculator',
      state: 'ok',
      currency: 'EUR',
      fetchedAt: '2026-12-13T08:00:00.000Z',
      stale: false,
      items: [
        { id: 'quote:41', source: 'quote:41', direction: 'in', date: '2027-01-20', amount: 1240000, vat: 0, title: 'Shop extension', counterparty: 'Example Builders Ltd', status: 'sent', probability: null, url: 'https://quotes.example.com/#/quotes/41' },
        { id: 'quote:38', source: 'quote:38', direction: 'in', date: '2027-01-05', amount: 560000, vat: 0, title: 'Website renewal', counterparty: 'Example Media Oy', status: 'accepted', probability: 100, url: 'https://quotes.example.com/#/quotes/38' },
      ],
    },
    {
      app: 'contract-reminder',
      name: 'Contract Reminder',
      state: 'unavailable',
      currency: 'EUR',
      fetchedAt: '2026-12-12T16:30:00.000Z',
      stale: true,
      items: ['2027-01-01', '2027-02-01', '2027-03-01'].map((date) => ({
        id: `contract:3:${date}`,
        source: 'contract:3',
        direction: 'out',
        date,
        amount: 189000,
        vat: 36580,
        title: 'Warehouse lease',
        counterparty: 'Example Properties Ltd',
        status: 'active',
        probability: null,
        url: 'https://contracts.example.com/#/contracts/3',
      })),
    },
    {
      app: 'invoicing',
      name: 'Invoicing',
      state: 'ok',
      currency: 'EUR',
      fetchedAt: '2026-12-13T08:00:00.000Z',
      stale: false,
      items: [
        { id: 'invoice:3', source: 'invoice:3', direction: 'in', date: '2027-01-12', amount: 280000, vat: 0, title: 'INV-2027-003', counterparty: 'Example Media Oy', status: 'issued', probability: null, url: 'https://invoices.example.com/invoices/3' },
      ],
      covers: [{ by: 'invoice:3', app: 'quotation-calculator', source: 'quote:38', item: null, amount: 280000 }],
    },
  ],
};

for (const scheme of ['light', 'dark'] as const) {
  test(`shows the expected payments of other apps and takes the person's choices (${scheme})`, async ({ browser }) => {
    const context = await browser.newContext({ colorScheme: scheme, bypassCSP: true, serviceWorkers: 'block' });
    const changes = await playServer(context, 'editor', { linked: LINKED });
    const page = await context.newPage();
    await page.goto('./#/plan');
    const section = page.getByRole('region', { name: 'From other apps' });
    await expect(section.getByRole('row', { name: /Shop extension/ })).toContainText('Not counted');
    await expect(section.getByRole('row', { name: /Warehouse lease/ })).toContainText('3 payments');
    await expect(section.getByText(/Contract Reminder cannot be reached right now/)).toBeVisible();
    // Half of the accepted quotation is on an invoice: it is counted there and not twice.
    await expect(section.getByRole('row', { name: /Website renewal/ })).toContainText('€2,800.00 is on the invoice INV-2027-003 (Invoicing).');
    await expect(section.getByRole('row', { name: /Website renewal/ })).toContainText('€2,800.00 counted');
    await axe(page, `linked payments ${scheme}`);
    await section.getByLabel('Win probability').fill('40');
    await section.getByLabel('Win probability').press('Enter');
    await expect(section.getByRole('row', { name: /Shop extension/ })).toContainText('counted');
    await expect.poll(() => changes.length).toBe(1);
    expect(changes[0]!.body).toMatchObject({ put: { links: [{ app: 'quotation-calculator', source: 'quote:41', probability: 40, excluded: false }] } });
    await page.goto('./#/forecast');
    await page.getByRole('button', { name: /^Show the payments of .*Jan.*2027/ }).click();
    const details = page.locator('#period-details');
    await expect(details.getByRole('listitem').filter({ hasText: 'From Quotation Calculator: Shop extension' })).toContainText('40 % counted');
    await expect(details.getByRole('link', { name: /From Quotation Calculator: Website renewal/ })).toHaveAttribute('href', 'https://quotes.example.com/#/quotes/38');
    await expect(details.getByRole('listitem').filter({ hasText: 'Warehouse lease' })).toContainText('last known');
    await axe(page, `forecast with linked payments ${scheme}`);
    await context.close();
  });
}

test('shows no bell when the server has no suite bar', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'block' });
  await playServer(context, 'editor');
  const page = await context.newPage();
  await page.goto('./#/');
  await expect(page.getByRole('link', { name: 'Business Suite' })).toBeVisible();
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

// The header is fullest for an administrator with many unread notifications.
const FULL_BAR = { ...BAR, unread: 120, unreadText: '120 unread', messages: [] };

/**
 * What is wrong with the header at the page's width: a part that is cut or outside the screen, two parts on top of each
 * other, more rows than two and the thin one of the link to the suite, or a page that scrolls sideways.
 */
const headerProblems = (page: Page) =>
  page.evaluate(() => {
    const problems: string[] = [];
    const shown = (e: HTMLElement) => e.checkVisibility() && e.getBoundingClientRect().width > 2;
    const name = (e: HTMLElement) => `"${(e.textContent || e.getAttribute('aria-label') || e.className).trim()}"`;
    const items = [...document.querySelectorAll<HTMLElement>('header a, header button, header select, header .save-status, header .user-name, header .suite-bell-badge')].filter(shown);
    items.forEach((item, i) => {
      const a = item.getBoundingClientRect();
      if (a.left < 0 || a.right > innerWidth + 1) problems.push(`${name(item)} is outside the screen`);
      if (item.scrollWidth > item.clientWidth + 6 && !item.matches('.suite-bell')) problems.push(`${name(item)} is cut`);
      for (const other of items.slice(i + 1)) {
        if (item.contains(other)) continue;
        const b = other.getBoundingClientRect();
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) problems.push(`${name(item)} is on top of ${name(other)}`);
      }
    });
    const height = document.querySelector('header')!.getBoundingClientRect().height;
    if (height > 110) problems.push(`the header is ${height} px high`);
    if (document.documentElement.scrollWidth > innerWidth) problems.push(`the page is ${document.documentElement.scrollWidth} px wide`);
    return problems;
  });

const WIDTHS = [320, 360, 390, 480, 560, 640, 700, 768, 820, 900, 1024, 1100, 1200, 1280, 1366, 1500, 1680, 1920];

for (const [locale, name] of [['fi-FI', 'Kassavirtasuunnittelu'], ['en-GB', 'Cashflow Planner']] as const) {
  test(`the header fits at every width for an administrator, the link to the suite first (${locale})`, async ({ browser }) => {
    const context = await browser.newContext({ locale, serviceWorkers: 'block' });
    await playServer(context, 'admin', { bar: FULL_BAR });
    const page = await context.newPage();
    await page.goto('./#/');
    await expect(page.locator('.suite-bell-badge')).toHaveText('99+');
    const problems: Record<number, string[]> = {};
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 800 });
      const found = await headerProblems(page);
      if (found.length) problems[width] = found;
      // Visible at every width without opening a menu, before the app's name.
      const link = page.getByRole('link', { name: 'Business Suite', exact: true });
      await expect(link).toBeVisible();
      const [suite, brand] = [await link.boundingBox(), await page.getByRole('link', { name, exact: true }).boundingBox()];
      // On the same row, or on a thin row of its own above it.
      expect(suite!.x + suite!.width < brand!.x || suite!.y + suite!.height <= brand!.y, `${width} px`).toBe(true);
      expect(suite!.height, `${width} px`).toBeGreaterThanOrEqual(24);
      await expect(link).toHaveText('Business Suite');
      if (process.env.HEADER_PICTURES) await page.screenshot({ path: `${process.env.HEADER_PICTURES}/${locale}-${width}.png`, clip: { x: 0, y: 0, width, height: 200 } });
    }
    expect(problems).toEqual({});
    await context.close();
  });
}

for (const locale of ['fi-FI', 'en-GB']) {
  test(`no page is wider than the screen (${locale})`, async ({ browser }) => {
    const context = await browser.newContext({ locale, serviceWorkers: 'block' });
    await playServer(context, 'admin', { bar: FULL_BAR });
    const page = await context.newPage();
    const tooWide: string[] = [];
    for (const path of ['/', '/plan', '/forecast', '/scenarios', '/actuals', '/report', '/settings']) {
      await page.goto(`./#${path}`);
      await expect(page.locator(`header nav a[href="#${path}"]`)).toHaveAttribute('aria-current', 'page');
      for (const width of [320, 390, 768]) {
        await page.setViewportSize({ width, height: 800 });
        const pageWidth = await page.evaluate(() => document.documentElement.scrollWidth);
        if (pageWidth > width) tooWide.push(`${path} is ${pageWidth} px wide at ${width} px`);
      }
    }
    expect(tooWide).toEqual([]);
    await context.close();
  });
}

test('on a phone the menu is behind a button, with the keyboard too', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 800 }, serviceWorkers: 'block' });
  await playServer(context, 'admin', { bar: FULL_BAR });
  const page = await context.newPage();
  await page.goto('./#/');
  const nav = page.getByRole('navigation', { name: 'Main' });
  const button = page.getByRole('button', { name: 'Menu', exact: true });
  await expect(nav).toBeHidden();
  await button.press('Enter');
  await expect(button).toHaveAttribute('aria-expanded', 'true');
  await expect(nav.getByRole('link')).toHaveCount(7);
  for (const link of await nav.getByRole('link').all()) await expect(link).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(nav).toBeHidden();
  await expect(button).toBeFocused();
  await button.click();
  await nav.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();
  await expect(nav).toBeHidden();
  await context.close();
});
