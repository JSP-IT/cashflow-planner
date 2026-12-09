// Hash-based routing (#/forecast), so the built site works on any static web server and in any subfolder without
// server-side rewrite rules.

import { useSyncExternalStore } from 'react';

export const PAGES = ['overview', 'plan', 'forecast', 'scenarios', 'actuals', 'report', 'settings'] as const;
export type Page = (typeof PAGES)[number] | 'notFound';

export function parseRoute(hash: string): Page {
  const path = hash.replace(/^#\/?/, '');
  if (path === '') return 'overview';
  return (PAGES as readonly string[]).includes(path) ? (path as Page) : 'notFound';
}

export function href(page: Page): string {
  return page === 'overview' ? '#/' : `#/${page}`;
}

export function navigate(page: Page): void {
  window.location.hash = href(page).slice(1);
}

function subscribe(listener: () => void): () => void {
  window.addEventListener('hashchange', listener);
  return () => window.removeEventListener('hashchange', listener);
}

export function useRoute(): Page {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  return parseRoute(hash);
}
