import { Router } from 'express';
import { asyncHandler } from '../../common/asyncHandler.js';
import { validateParams, validateQuery } from '../../middleware/validate.js';
import {
  CityIdParamsSchema,
  getCityByIdHandler,
  getCityProvenanceHandler,
  listCitiesHandler,
  ListCitiesQuerySchema,
  listCityOperatorsHandler,
} from './cities.controller.js';

export const citiesRouter = Router();

citiesRouter.get('/', validateQuery(ListCitiesQuerySchema), asyncHandler(listCitiesHandler));
citiesRouter.get('/:cityId', validateParams(CityIdParamsSchema), asyncHandler(getCityByIdHandler));
citiesRouter.get(
  '/:cityId/operators',
  validateParams(CityIdParamsSchema),
  asyncHandler(listCityOperatorsHandler),
);
citiesRouter.get(
  '/:cityId/provenance',
  validateParams(CityIdParamsSchema),
  asyncHandler(getCityProvenanceHandler),
);
