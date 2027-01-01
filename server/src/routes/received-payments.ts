// The payments recorded in Invoicing, for the plan's actual payments (SUITE_RECORDED_PAYMENTS_URL). The web client asks
// with the session cookie like every other route; this server asks the other app with the person's own access token.
import type { FastifyInstance } from 'fastify';
import type { AppContext } from '../http.ts';
import { HttpError, requireRole } from '../http.ts';
import { pickLang } from '../auth/messages.ts';
import { LINKED_LIMIT } from '../rate-limit.ts';
import { WRITE_ROLE } from '../services/records.ts';

export async function registerReceivedPaymentsRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  /**
   * `{ state, app, name, currency, range, partial, payments }`: the payments from the plan's opening date to today
   * (amounts in cents), and how the app answered. `?refresh=1` asks it now. For those who may change the plan, since only
   * they can record the payments. 404 when the feature is off. Never an HTTP error for the other app.
   */
  app.get('/api/received-payments', { config: { rateLimit: LINKED_LIMIT } }, async (req, reply) => {
    const user = requireRole(req, WRITE_ROLE);
    if (!ctx.receivedPayments || !req.sessionToken) throw new HttpError(404, 'Not found', 'not_found');
    reply.header('Cache-Control', 'no-store');
    const lang = pickLang(req.headers['accept-language']);
    const { settings } = ctx.records.load(lang);
    const query = req.query as Record<string, unknown>;
    return ctx.receivedPayments.get(user.id, req.sessionToken, lang, settings, query.refresh === '1' || query.refresh === 'true', req.log);
  });
}
