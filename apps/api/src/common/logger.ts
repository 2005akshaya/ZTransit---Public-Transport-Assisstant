import pino from 'pino';
import { env } from '../config/env.js';

export const logger = pino({
  level: env.NODE_ENV === 'test' && process.env.LOG_LEVEL === undefined ? 'silent' : env.LOG_LEVEL,
  redact: {
    paths: [
      'req.headers.authorization',
      'req.headers.x-api-key',
      'headers.authorization',
      'apiKey',
    ],
    censor: '[REDACTED]',
  },
  base: { service: 'ztransit-api' },
});
