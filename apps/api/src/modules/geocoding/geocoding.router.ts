import { Router } from 'express';
import { asyncHandler } from '../../common/asyncHandler.js';
import { computeHeavyRateLimiter } from '../../middleware/rateLimit.js';
import { validateQuery } from '../../middleware/validate.js';
import {
  GeocodeReverseQuerySchema,
  GeocodeSearchQuerySchema,
  reverseGeocodeHandler,
  searchGeocodeHandler,
} from './geocoding.controller.js';

export const geocodingRouter = Router();

geocodingRouter.use(computeHeavyRateLimiter);
geocodingRouter.get('/search', validateQuery(GeocodeSearchQuerySchema), asyncHandler(searchGeocodeHandler));
geocodingRouter.get('/reverse', validateQuery(GeocodeReverseQuerySchema), asyncHandler(reverseGeocodeHandler));
