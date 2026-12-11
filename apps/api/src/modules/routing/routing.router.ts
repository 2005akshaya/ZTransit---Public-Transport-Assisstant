import { Router } from 'express';
import { asyncHandler } from '../../common/asyncHandler.js';
import { computeHeavyRateLimiter } from '../../middleware/rateLimit.js';
import { validateQuery } from '../../middleware/validate.js';
import {
  getWalkDirectionsHandler,
  WalkDirectionsQuerySchema,
} from './routing.controller.js';

export const routingRouter = Router();

routingRouter.get(
  '/walk',
  computeHeavyRateLimiter,
  validateQuery(WalkDirectionsQuerySchema),
  asyncHandler(getWalkDirectionsHandler),
);
