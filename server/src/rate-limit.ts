// Rate limits of the routes that check a sign-in or a bearer access token, or call the Business Suite dashboard:
// they call the single sign-on provider or the dashboard, verify signatures and write to the database, so a flood of
// requests must not tie up the server, the provider or the dashboard.
//
// The limits count requests per client address (the address the server sees). Behind a reverse proxy, such as the
// one of Business Suite, every person and the suite dashboard share the proxy's address, so the limits are
// sized for a whole organisation and its dashboard, not for one browser.
import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import { HttpError } from './http.ts';

const MINUTE = 60_000;

/** Single sign-on: starting it and the provider's callback. A person signing in makes one request of each. */
export const SIGN_IN_LIMIT = { max: 120, timeWindow: MINUTE };

/**
 * The Business Suite endpoints. The dashboard asks the summary and the feed when a person opens it (and keeps
 * the answers for a while), and the calendars ask the agenda every few minutes for each person.
 */
export const SUITE_LIMIT = { max: 600, timeWindow: MINUTE };

/**
 * The suite bar's routes for the web client: they may call the provider (a token refresh) and the dashboard. Every
 * open page asks once when it is opened and then every five minutes; the server keeps the dashboard's answer for a
 * minute per session.
 */
export const SUITE_BAR_LIMIT = { max: 600, timeWindow: MINUTE };

/**
 * The other apps' expected payments for the web client: the route may call the provider (a token refresh) and the
 * other apps. Every open page asks when the plan is opened or shown again and on refresh; the server asks each app at
 * most every 5 minutes per person (every 10 seconds on refresh). The recorded payments of Invoicing have the same limit.
 */
export const LINKED_LIMIT = { max: 300, timeWindow: MINUTE };

/** Registers the rate limiter; only the routes that name a limit in their `config.rateLimit` are limited. */
export async function registerRateLimit(app: FastifyInstance): Promise<void> {
  await app.register(rateLimit, {
    global: false,
    // Thrown to the error handler, which answers with the API's usual error body; the Retry-After header stays.
    errorResponseBuilder: (_req, context) =>
      new HttpError(429, `Too many requests. Try again in ${context.after}.`, 'rate_limited'),
  });
}
