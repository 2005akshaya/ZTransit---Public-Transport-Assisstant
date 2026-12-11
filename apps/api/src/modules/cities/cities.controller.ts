import type { Request, Response } from 'express';
import { z } from 'zod';
import {
  getCityOperators,
  getTamilNaduCityById,
  listTamilNaduCities,
} from './cities.service.js';
import { getCityProvenanceInDb } from '../provenance/provenance.repository.js';

export const ListCitiesQuerySchema = z.object({
  q: z.string().trim().max(80).optional(),
  activeOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});

export const CityIdParamsSchema = z.object({
  cityId: z.string().trim().min(1).max(40).regex(/^[a-zA-Z0-9-]+$/),
});

export async function listCitiesHandler(req: Request, res: Response): Promise<void> {
  const q = req.validatedQuery as z.infer<typeof ListCitiesQuerySchema>;
  const result = await listTamilNaduCities({
    query: q.q,
    activeOnly: q.activeOnly,
    limit: q.limit,
    offset: q.offset,
  });
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    meta: {
      request_id: req.requestId ?? 'unknown',
      state_code: 'TN',
      state_name: 'Tamil Nadu',
      count: result.cities.length,
    },
    pagination: {
      total: result.total,
      limit: q.limit,
      offset: q.offset,
    },
    data: result.cities,
  });
}

export async function getCityByIdHandler(req: Request, res: Response): Promise<void> {
  const { cityId } = req.validatedParams as z.infer<typeof CityIdParamsSchema>;
  const city = await getTamilNaduCityById(cityId);
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    meta: {
      request_id: req.requestId ?? 'unknown',
      city: city.city_id,
      dataset_version: city.dataset_version,
      last_verified_at: city.last_verified_at,
      live_tracking_available: city.supports_live_tracking,
      attribution: city.attribution_text,
    },
    data: city,
  });
}

export async function listCityOperatorsHandler(req: Request, res: Response): Promise<void> {
  const { cityId } = req.validatedParams as z.infer<typeof CityIdParamsSchema>;
  const { city, operators } = await getCityOperators(cityId);
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    meta: {
      request_id: req.requestId ?? 'unknown',
      city: city.city_id,
      dataset_version: city.dataset_version,
      last_verified_at: city.last_verified_at,
      live_tracking_available: city.supports_live_tracking,
      attribution: city.attribution_text,
    },
    data: operators,
  });
}

export async function getCityProvenanceHandler(req: Request, res: Response): Promise<void> {
  const { cityId } = req.validatedParams as z.infer<typeof CityIdParamsSchema>;
  const provenance = await getCityProvenanceInDb(cityId);
  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    meta: {
      request_id: req.requestId ?? 'unknown',
      city: provenance.city_id,
      dataset_version: provenance.dataset_version,
      last_verified_at: provenance.last_verified_at,
      live_tracking_available: provenance.live_tracking_available,
    },
    data: provenance,
  });
}
