import type { Request, Response } from 'express';
import { z } from 'zod';
import { buildApiMeta, getCityMetadata } from '../../common/responseMeta.js';
import {
  getCityOperators,
  getTamilNaduCityById,
  listTamilNaduCities,
} from './cities.service.js';

export const CityIdParamsSchema = z.object({
  cityId: z.string().trim().min(1).max(40),
});

export async function listCitiesHandler(req: Request, res: Response): Promise<void> {
  const cities = await listTamilNaduCities();
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    meta: {
      request_id: req.requestId ?? 'unknown',
      state_code: 'TN',
      state_name: 'Tamil Nadu',
      count: cities.length,
    },
    data: cities,
  });
}

export async function getCityByIdHandler(req: Request, res: Response): Promise<void> {
  const { cityId } = req.validatedParams as z.infer<typeof CityIdParamsSchema>;
  const [cityMeta, city] = await Promise.all([
    getCityMetadata(cityId),
    getTamilNaduCityById(cityId),
  ]);
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    meta: buildApiMeta(req.requestId ?? 'unknown', cityMeta),
    data: city,
  });
}

export async function listCityOperatorsHandler(req: Request, res: Response): Promise<void> {
  const { cityId } = req.validatedParams as z.infer<typeof CityIdParamsSchema>;
  const [cityMeta, operators] = await Promise.all([
    getCityMetadata(cityId),
    getCityOperators(cityId),
  ]);
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    meta: buildApiMeta(req.requestId ?? 'unknown', cityMeta),
    data: operators,
  });
}
