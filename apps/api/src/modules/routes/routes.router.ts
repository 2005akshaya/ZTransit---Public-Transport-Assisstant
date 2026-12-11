import { Router } from 'express';
import { asyncHandler } from '../../common/asyncHandler.js';
import { validateParams, validateQuery } from '../../middleware/validate.js';
import {
  getRouteByIdHandler,
  getRoutesHandler,
  ListRoutesQuerySchema,
  RouteCityQuerySchema,
  RouteIdParamsSchema,
} from './routes.controller.js';

export const routesRouter = Router();

routesRouter.get('/', validateQuery(ListRoutesQuerySchema), asyncHandler(getRoutesHandler));
routesRouter.get(
  '/:id',
  validateParams(RouteIdParamsSchema),
  validateQuery(RouteCityQuerySchema),
  asyncHandler(getRouteByIdHandler),
);
