import { randomUUID } from 'node:crypto';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { pinoHttp } from 'pino-http';
import { env } from './config/env.js';
import { logger } from './common/logger.js';
import { errorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { standardRateLimiter } from './middleware/rateLimit.js';
import { healthRouter } from './modules/health/health.router.js';
import { citiesRouter } from './modules/cities/cities.router.js';
import { routesRouter } from './modules/routes/routes.router.js';
import { stopsRouter } from './modules/stops/stops.router.js';
import { journeyRouter } from './modules/journey/journey.router.js';
import { schedulesRouter } from './modules/schedules/schedules.router.js';
import { geocodingRouter } from './modules/geocoding/geocoding.router.js';
import { routingRouter } from './modules/routing/routing.router.js';
import { trackingRouter } from './modules/tracking/tracking.router.js';

export function parseTrustProxy(raw: string): boolean | number | string | string[] {
  const val = raw.trim();
  if (!val || val.toLowerCase() === 'false' || val === '0') return false;
  if (/^\d+$/.test(val)) return Number(val);
  if (val.includes(',')) return val.split(',').map((s) => s.trim()).filter(Boolean);
  return val;
}

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', parseTrustProxy(env.TRUST_PROXY));
  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(',').map((s) => s.trim()),
      methods: ['GET'],
    }),
  );
  app.use(express.json({ limit: '100kb' }));

  app.use((req, res, next) => {
    const id = req.header('x-request-id') ?? `req_${randomUUID().slice(0, 8)}`;
    req.requestId = id;
    res.setHeader('X-Request-Id', id);
    next();
  });

  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.requestId ?? randomUUID(),
      customLogLevel: (_req, res, err) => {
        if (err || res.statusCode >= 500) return 'error';
        if (res.statusCode >= 400) return 'warn';
        return 'info';
      },
      serializers: {
        req: (req) => ({
          id: req.id,
          method: req.method,
          url: req.url?.split('?')[0],
        }),
      },
    }),
  );

  app.use('/api', standardRateLimiter);

  app.use('/api/health', healthRouter);
  app.use('/api/cities', citiesRouter);
  app.use('/api/routes', routesRouter);
  app.use('/api/stops', stopsRouter);
  app.use('/api/journeys', journeyRouter);
  app.use('/api/schedules', schedulesRouter);
  app.use('/api/geocoding', geocodingRouter);
  app.use('/api/directions', routingRouter);
  app.use(
    '/api/vehicles',
    (_req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      next();
    },
    trackingRouter,
  );

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
