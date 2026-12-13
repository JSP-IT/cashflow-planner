// The other JSP-IT Business Suite apps' expected payments for the forecast (SUITE_CASHFLOW_URLS). The web client asks
// this route with the session cookie like every other route; this server asks the other apps with the person's own
// access token, which never reaches the browser.
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../http.ts';
import { HttpError, requireRole } from '../http.ts';
import { pickLang } from '../auth/messages.ts';
import { LINKED_LIMIT } from '../rate-limit.ts';

export async function registerSuiteCashflowRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  /**
   * `{ range, signIn, sources }`: the days asked (from the plan's opening date or the day after its actuals, to the
   * end of the forecast, at most 731 days; null when actuals cover the whole forecast), whether the person must sign
   * in again, and every configured app with its state, its currency and its checked items (amounts in cents).
   * `?refresh=1` asks the apps now. Every role may see the plan, so every role gets its own payments. 404 when the
   * feature is off (no SUITE_CASHFLOW_URLS). Never an HTTP error for the other apps.
   */
  app.get('/api/linked-payments', { config: { rateLimit: LINKED_LIMIT } }, async (req, reply) => {
    const user = requireRole(req, 'viewer');
    if (!ctx.suiteCashflow || !req.sessionToken) throw new HttpError(404, 'Not found', 'not_found');
    reply.header('Cache-Control', 'no-store');
    const lang = pickLang(req.headers['accept-language']);
    const { settings } = ctx.records.load(lang);
    const query = req.query as Record<string, unknown>;
    const refresh = query.refresh === '1' || query.refresh === 'true';
    return ctx.suiteCashflow.get(user.id, req.sessionToken, lang, settings, refresh, req.log);
  });
}
