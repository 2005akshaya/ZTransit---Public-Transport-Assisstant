import { Router } from 'express';
import { asyncHandler } from '../../common/asyncHandler.js';
import { validateParams, validateQuery } from '../../middleware/validate.js';
import {
  getRouteDeparturesHandler,
  getScheduleByTripIdHandler,
  RouteScheduleParamsSchema,
  RouteScheduleQuerySchema,
  ScheduleCityQuerySchema,
  TripParamsSchema,
} from './schedules.controller.js';

export const schedulesRouter = Router();

schedulesRouter.get(
  '/route/:routeId',
  validateParams(RouteScheduleParamsSchema),
  validateQuery(RouteScheduleQuerySchema),
  asyncHandler(getRouteDeparturesHandler),
);
schedulesRouter.get(
  '/:tripId',
  validateParams(TripParamsSchema),
  validateQuery(ScheduleCityQuerySchema),
  asyncHandler(getScheduleByTripIdHandler),
);
