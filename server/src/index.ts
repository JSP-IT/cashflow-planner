// Starts the server. Without OIDC_ISSUER (local mode) it only serves the web client, which keeps its data in the
// browser; with OIDC_ISSUER (server mode) it also opens the database and serves the API.
import type { Config } from './config.ts';
import { loadConfig } from './config.ts';
import { buildOrganizations, checkProcess, FOLDER_SETTING, type Organizations, type RunningApp } from './organizations.ts';
import { hosting, startApp } from './start.ts';

// One organization, as always, or one for each file in a folder.
const folder = process.env[FOLDER_SETTING]?.trim();
let config: Config;
let several: { server: RunningApp['app']; organizations: Organizations } | null = null;
let running: RunningApp;
try {
  if (folder) checkProcess(hosting, process.env);
  config = loadConfig();
  const logger = { level: config.logLevel };
  if (folder) {
    const { server, organizations } = buildOrganizations(hosting, process.env, logger);
    several = { server, organizations };
    running = { app: server, close: () => server.close() };
  } else {
    running = await startApp(config, logger);
  }
} catch (err) {
  // Refuse to start with a clear message rather than run a half-configured server mode.
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
}
const { app, close } = running;

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  await close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

await app.listen({ host: config.host, port: config.port });
await several?.organizations.watch();
