import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './common/logger.js';
import { pool } from './db/pool.js';
import { getTimetableSnapshot } from './modules/journey/timetableStore.js';

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'ZTransit API listening');
  void getTimetableSnapshot('chennai').catch((err) => {
    logger.warn({ err: err instanceof Error ? err.message : String(err) }, 'Background timetable warmup failed');
  });
});

async function shutdown(signal: string) {
  logger.info({ signal }, 'Shutting down ZTransit API');
  server.close(async () => {
    await pool.end();
    process.exit(0);
  });
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
