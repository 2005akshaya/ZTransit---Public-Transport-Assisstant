import { Router } from 'express';
import { asyncHandler } from '../../common/asyncHandler.js';
import { validateQuery } from '../../middleware/validate.js';
import {
  getNearbyStopsHandler,
  getStopsHandler,
  ListStopsQuerySchema,
  NearbyStopsQuerySchema,
} from './stops.controller.js';

export const stopsRouter = Router();

stopsRouter.get('/', validateQuery(ListStopsQuerySchema), asyncHandler(getStopsHandler));
stopsRouter.get('/nearby', validateQuery(NearbyStopsQuerySchema), asyncHandler(getNearbyStopsHandler));
