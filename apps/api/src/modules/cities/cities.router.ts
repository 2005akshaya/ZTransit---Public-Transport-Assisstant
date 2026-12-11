import { Router } from 'express';
import { asyncHandler } from '../../common/asyncHandler.js';
import { validateParams } from '../../middleware/validate.js';
import {
  CityIdParamsSchema,
  getCityByIdHandler,
  listCitiesHandler,
  listCityOperatorsHandler,
} from './cities.controller.js';

export const citiesRouter = Router();

citiesRouter.get('/', asyncHandler(listCitiesHandler));
citiesRouter.get('/:cityId', validateParams(CityIdParamsSchema), asyncHandler(getCityByIdHandler));
citiesRouter.get(
  '/:cityId/operators',
  validateParams(CityIdParamsSchema),
  asyncHandler(listCityOperatorsHandler),
);
