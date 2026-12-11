import rateLimit from 'express-rate-limit';
import { env } from '../config/env.js';

const isTest = env.NODE_ENV === 'test';

export const standardRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: isTest ? 10000 : 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many requests; please retry after 1 minute.',
    },
  },
});

export const computeHeavyRateLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: isTest ? 10000 : 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: {
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Search/routing rate limit exceeded; please retry after 1 minute.',
    },
  },
});
