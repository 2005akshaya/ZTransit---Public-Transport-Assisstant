import { Router } from 'express';
import { asyncHandler } from '../../common/asyncHandler.js';
import { computeHeavyRateLimiter } from '../../middleware/rateLimit.js';
import { validateQuery } from '../../middleware/validate.js';
import {
  JourneySearchQuerySchema,
  searchJourneysHandler,
} from './journey.controller.js';

export const journeyRouter = Router();

journeyRouter.get(
  '/search',
  computeHeavyRateLimiter,
  validateQuery(JourneySearchQuerySchema),
  asyncHandler(searchJourneysHandler),
);
