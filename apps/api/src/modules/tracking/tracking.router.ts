import { Router } from 'express';
import { asyncHandler } from '../../common/asyncHandler.js';
import { validateParams, validateQuery } from '../../middleware/validate.js';
import {
  getVehicleLocationHandler,
  listLiveVehiclesHandler,
  LiveVehiclesListQuerySchema,
  VehicleCityQuerySchema,
  VehicleParamsSchema,
} from './tracking.controller.js';

export const trackingRouter = Router();

trackingRouter.get(
  '/',
  validateQuery(LiveVehiclesListQuerySchema),
  asyncHandler(listLiveVehiclesHandler),
);
trackingRouter.get(
  '/:id/location',
  validateParams(VehicleParamsSchema),
  validateQuery(VehicleCityQuerySchema),
  asyncHandler(getVehicleLocationHandler),
);
