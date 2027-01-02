import type { OutgoingHttpHeaders } from 'node:http';
import { newPlannedItem } from '../../src/domain/defaults.ts';

/** What organizations.test.ts needs to know of this application. The tests themselves are the same in every app. */
type Send = (method: string, path: string, options?: { body?: unknown; headers?: OutgoingHttpHeaders }) => Promise<{ status: number; body: string }>;

export const CLIENT_ID = 'cashflow-planner';
/** What the page that makes the first administrator sends, or null when the app has no passwords. */
export const SETUP: { name: string; email: string; password: string; organizationName: string } | null = null;
/** A file for Acme needs these too, and this is what comes of it. */
export const EXAMPLE = {
  file: {},
  settings: { DATABASE_PATH: '/srv/acme/cashflow-planner.db' },
  identity: '/srv/acme/cashflow-planner.db',
  database: 'cashflow-planner.db',
};

export async function addRecord(send: Send, cookie: string, name: string): Promise<void> {
  const answer = await send('POST', '/api/changes', {
    body: { put: { items: [newPlannedItem({ name, direction: 'out', amount: 200_000, date: '2026-12-15', categoryId: 'premises' })] } },
    headers: { cookie },
  });
  if (answer.status >= 300) throw new Error(`${answer.status} ${answer.body}`);
}

export const records = (send: Send, cookie: string) => send('GET', '/api/data', { headers: { cookie } });
