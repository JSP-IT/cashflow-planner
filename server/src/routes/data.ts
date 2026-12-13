// The organisation's cash flow plan in server mode. Everyone with a role reads the plan and saves a backup of it;
// editors and administrators change it; administrators replace all of it (restoring a backup, which is also how a plan
// kept in a browser moves to the server, loading the example company and deleting everything).
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { AppContext } from '../http.ts';
import { HttpError, requireRole } from '../http.ts';
import { pickLang } from '../auth/messages.ts';
import { invalid, WRITE_ROLE } from '../services/records.ts';
import { localDate } from '../services/dates.ts';
import { backupFileName, LIMITS, MAX_BACKUP_BYTES, parseBackup } from '../shared.ts';

/** Lists by kind, each at most as long as the kind's limit. */
const byKind = <T extends z.ZodType>(item: T) =>
  z
    .object({
      categories: z.array(item).max(LIMITS.categories).optional(),
      scenarios: z.array(item).max(LIMITS.scenarios).optional(),
      items: z.array(item).max(LIMITS.items).optional(),
      actuals: z.array(item).max(LIMITS.actuals).optional(),
      links: z.array(item).max(LIMITS.links).optional(),
    })
    .strict();

/** A change: records to write and ids to remove by kind, the shared settings, and the versions they are based on. */
export const changeBody = z
  .object({
    put: byKind(z.unknown()).optional(),
    remove: byKind(z.string().max(64)).optional(),
    settings: z.unknown().optional(),
    base: z
      .record(z.string().max(80), z.number().int().min(0).max(Number.MAX_SAFE_INTEGER))
      .refine((b) => Object.keys(b).length <= 25_000, 'Too many versions')
      .optional(),
  })
  .strict();

/** A change can be as large as a backup (replacing all planned items or actual payments in one import). */
export const BODY_LIMIT = MAX_BACKUP_BYTES + 1024 * 1024;

export async function registerDataRoutes(app: FastifyInstance, ctx: AppContext): Promise<void> {
  const { records } = ctx;
  const lang = (header: string | undefined) => pickLang(header);

  app.get('/api/data', async (req) => {
    requireRole(req, 'viewer');
    return records.load(lang(req.headers['accept-language']));
  });

  /** One change of the plan, all or nothing. Answers with the new version of every written record. */
  app.post('/api/changes', { bodyLimit: BODY_LIMIT }, async (req) => {
    const user = requireRole(req, WRITE_ROLE);
    const body = changeBody.parse(req.body);
    return records.apply(body, user, lang(req.headers['accept-language']));
  });

  /** The plan in the backup format, so that anyone with a role can keep a copy. */
  app.get('/api/backup', async (req, reply) => {
    requireRole(req, 'viewer');
    const backup = records.backup(lang(req.headers['accept-language']));
    return reply
      .header('Content-Disposition', `attachment; filename="${backupFileName(localDate(ctx.now()))}"`)
      .type('application/json; charset=utf-8')
      .send(JSON.stringify(backup, null, 2));
  });

  // Restoring a backup replaces the whole plan. The file is checked with the same strict validation and size limit as
  // in the browser, so the body is read as text and given to it unchanged.
  await app.register(async (scope) => {
    scope.removeContentTypeParser('application/json');
    scope.addContentTypeParser('application/json', { parseAs: 'string', bodyLimit: BODY_LIMIT }, (_req, body, done) => done(null, body));
    scope.post('/api/backup', { bodyLimit: BODY_LIMIT }, async (req) => {
      const user = requireRole(req, 'admin');
      if (typeof req.body !== 'string') throw new HttpError(415, 'Send the backup file as application/json', 'unsupported');
      let data;
      try {
        data = parseBackup(req.body);
      } catch (err) {
        invalid(err);
      }
      records.replaceAll(data, user);
      return records.load(lang(req.headers['accept-language']));
    });
  });
}
