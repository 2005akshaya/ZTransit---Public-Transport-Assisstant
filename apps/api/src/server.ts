import { createApp } from './app.js';
import { env } from './config/env.js';
import { logger } from './common/logger.js';
import { pool } from './db/pool.js';
import { listActiveCityIdsInDb } from './modules/cities/cities.repository.js';
import { getTimetableSnapshot } from './modules/journey/timetableStore.js';

const app = createApp();

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'ZTransit Tamil Nadu API listening');
  void listActiveCityIdsInDb()
    .then((cityIds) =>
      Promise.all(
        cityIds.map((cityId) =>
          getTimetableSnapshot(cityId).catch((err) => {
            logger.warn(
              { cityId, err: err instanceof Error ? err.message : String(err) },
              'Background timetable warmup failed for city',
            );
          }),
        ),
      ),
    )
    .catch((err) => {
      logger.warn({ err: err instanceof Error ? err.message : String(err) }, 'Active city discovery failed during warmup');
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
