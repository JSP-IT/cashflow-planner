// The server: the built web client with the security headers of the static site's nginx.conf, and in server mode the
// API, single sign-on and the Business Suite endpoints.
import Fastify, { type FastifyInstance, type FastifyReply, type FastifyRequest } from 'fastify';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ZodError } from 'zod';
import type { Config } from './config.ts';
import type { Db } from './db/database.ts';
import { OidcClient, PendingLogins } from './auth/oidc.ts';
import { fillSessionSids, resolveSession, SESSION_COOKIE } from './auth/sessions.ts';
import { CSRF_HEADER, CSRF_VALUE, HttpError, parseCookies, type AppContext } from './http.ts';
import { registerAuthRoutes } from './routes/auth.ts';
import { registerDataRoutes } from './routes/data.ts';
import { registerReceivedPaymentsRoutes } from './routes/received-payments.ts';
import { registerSsoRoutes } from './routes/sso.ts';
import { registerSuiteBarRoutes } from './routes/suite-bar.ts';
import { registerSuiteCashflowRoutes } from './routes/suite-cashflow.ts';
import { registerRateLimit } from './rate-limit.ts';
import { ReceivedPayments } from './services/received-payments.ts';
import { RecordStore } from './services/records.ts';
import { SuiteBar } from './services/suite-bar.ts';
import { SuiteCalls } from './services/suite-calls.ts';
import { SuiteCashflow } from './services/suite-cashflow.ts';

export interface AppDeps {
  config: Config;
  /** The database of server mode; not used in local mode. */
  db: Db | null;
  /** Injected clock, so tests can control "today". */
  now?: () => Date;
  logger?: boolean | object;
  /** The fetch of the calls to the Business Suite dashboard; tests give a fake. */
  fetch?: typeof fetch;
}

/**
 * The same policy as the static site's nginx.conf: everything from this site only; images may also be data: and
 * blob: URLs (the charts' downloads), and the service worker and web app manifest come from this site. The API is on
 * the same site, so connect-src 'self' covers it.
 */
export const CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'";

export const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': CONTENT_SECURITY_POLICY,
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
  'Cross-Origin-Opener-Policy': 'same-origin',
};

const pathOf = (url: string) => url.split('?')[0] ?? '';

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const { config } = deps;
  const now = deps.now ?? (() => new Date());
  const serverMode = config.oidc !== null;
  if (serverMode && !deps.db) throw new Error('Server mode needs a database');

  const app = Fastify({ logger: deps.logger ?? false, bodyLimit: 1024 * 1024 });
  app.decorateRequest('user', null);
  app.decorateRequest('sessionToken', null);

  app.addHook('onSend', async (req, reply, payload) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) reply.header(k, v);
    const path = pathOf(req.url);
    if (path.startsWith('/api/') || path.startsWith('/auth/')) reply.header('Cache-Control', 'no-store');
    return payload;
  });

  app.setErrorHandler((err: unknown, req: FastifyRequest, reply: FastifyReply) => {
    if (err instanceof ZodError) {
      return reply.status(400).send({
        error: 'validation',
        message: 'Some fields are invalid',
        issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      });
    }
    if (err instanceof HttpError) return reply.status(err.statusCode).send({ error: err.code, message: err.message, ...err.extra });
    const e = err as { statusCode?: number; message?: string };
    if (e.statusCode && e.statusCode >= 400 && e.statusCode < 500) {
      return reply.status(e.statusCode).send({ error: 'bad_request', message: e.message ?? 'Bad request' });
    }
    req.log.error(err);
    return reply.status(500).send({ error: 'internal', message: 'Internal server error' });
  });

  app.get('/healthz', async () => ({ status: 'ok' }));

  /**
   * Tells the web client which mode it runs in. On a plain static host the build's own file api/config answers
   * local mode instead (a host without it answers 404, which the client also takes as local mode).
   */
  app.get('/api/config', async () =>
    serverMode
      ? {
          mode: 'server',
          ...(config.oidc!.providerName ? { providerName: config.oidc!.providerName } : {}),
          ...(config.suiteUrl ? { suiteUrl: config.suiteUrl } : {}),
        }
      : { mode: 'local' },
  );

  if (serverMode) {
    const db = deps.db!;
    const oidc = new OidcClient(config.oidc!);
    fillSessionSids(db);
    // The suite bar calls the dashboard (SUITE_URL), the forecast the other apps (SUITE_CASHFLOW_URLS) and the actual
    // payments Invoicing (SUITE_RECORDED_PAYMENTS_URL), with the person's own token (single sign-on is on in server
    // mode). Only then are the tokens kept with the session. One SuiteCalls for all, so that a session's token is refreshed once at a time.
    const calls =
      (config.suiteUrl && config.suiteInternalUrl) || config.suiteCashflowUrls.length > 0 || config.suiteRecordedPaymentsUrl ? new SuiteCalls({ db, oidc, now, fetch: deps.fetch }) : null;
    const suiteBar =
      calls && config.suiteUrl && config.suiteInternalUrl ? new SuiteBar({ calls, url: config.suiteInternalUrl, suiteUrl: config.suiteUrl, now }) : null;
    const suiteCashflow =
      calls && config.suiteCashflowUrls.length > 0 ? new SuiteCashflow({ db, calls, urls: config.suiteCashflowUrls, publicUrl: config.publicUrl, now }) : null;
    const receivedPayments =
      calls && config.suiteRecordedPaymentsUrl ? new ReceivedPayments({ calls, url: config.suiteRecordedPaymentsUrl, publicUrl: config.publicUrl, now }) : null;
    const ctx: AppContext = {
      config,
      db,
      now,
      oidc,
      pendingLogins: new PendingLogins(),
      records: new RecordStore(db, now),
      suiteBar,
      suiteCashflow,
      receivedPayments,
    };
    const policy = { idleMinutes: config.sessionIdleMinutes, maxHours: config.sessionMaxHours };

    app.addHook('onRequest', async (req: FastifyRequest) => {
      if (!pathOf(req.url).startsWith('/api/')) return;
      // The suite endpoints use the provider's bearer access token, never the session cookie. Browsers do not send
      // such a header by themselves, so their changes (demo data) need no CSRF header; they ignore any body.
      if (pathOf(req.url).startsWith('/api/suite/')) return;
      const method = req.method.toUpperCase();
      const write = !['GET', 'HEAD', 'OPTIONS'].includes(method);
      if (write && req.headers[CSRF_HEADER] !== CSRF_VALUE) throw new HttpError(403, 'Missing or invalid request header', 'csrf');
      const token = parseCookies(req.headers.cookie)[SESSION_COOKIE];
      if (token) {
        const user = resolveSession(db, token, policy, now());
        if (user) {
          req.user = user;
          req.sessionToken = token;
        }
      }
      // Refuse a write without a session before its body is read: only signed-in people may send large bodies.
      if (write && !req.user && pathOf(req.url) !== '/api/auth/logout') throw new HttpError(401, 'Authentication required', 'unauthenticated');
    });

    await registerRateLimit(app);
    await registerAuthRoutes(app, ctx);
    await registerSsoRoutes(app, ctx);
    await registerDataRoutes(app, ctx);
    await registerSuiteBarRoutes(app, ctx);
    await registerSuiteCashflowRoutes(app, ctx);
    await registerReceivedPaymentsRoutes(app, ctx);
  }

  app.all('/api/*', async () => {
    throw new HttpError(404, 'Not found', 'not_found');
  });

  if (config.clientDir && existsSync(join(config.clientDir, 'index.html'))) {
    await app.register(fastifyStatic, {
      root: config.clientDir,
      wildcard: false,
      // The build's api/config answers local mode on a plain static host; here the route above answers instead.
      globIgnore: ['api/**'],
      index: false,
      cacheControl: false,
      setHeaders: (reply, path) => {
        // File names under assets/ contain a content hash, so they can be cached for a long time. The page, the
        // service worker and the manifest are checked for a new version on every visit.
        if (/[\\/]assets[\\/]/.test(path)) reply.header('Cache-Control', 'public, max-age=31536000, immutable');
        else if (/(index\.html|sw\.js|manifest(\.fi)?\.webmanifest)$/.test(path)) reply.header('Cache-Control', 'no-cache');
      },
    });
    app.get('/', (_req, reply) => reply.header('Cache-Control', 'no-cache').type('text/html; charset=utf-8').sendFile('index.html'));
  }

  // The client uses hash addresses (#/forecast), so any other path is a missing file.
  app.setNotFoundHandler((req, reply) => {
    if (pathOf(req.url).startsWith('/api/')) return reply.status(404).send({ error: 'not_found', message: 'Not found' });
    return reply.status(404).type('text/plain; charset=utf-8').send('Not found');
  });

  return app;
}
