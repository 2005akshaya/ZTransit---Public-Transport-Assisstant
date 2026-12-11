import type { Request, Response } from 'express';
import { z } from 'zod';
import { buildApiMeta, getCityMetadata } from '../../common/responseMeta.js';
import { reverseGeocodeLocation, searchLocations } from './geocoding.service.js';

export const GeocodeSearchQuerySchema = z.object({
  city: z.string().trim().min(1).max(40).default('chennai'),
  q: z.string().trim().min(2).max(100),
  mode: z.enum(['autocomplete', 'search']).default('autocomplete'),
  limit: z.coerce.number().int().min(1).max(15).default(5),
});

export const GeocodeReverseQuerySchema = z.object({
  city: z.string().trim().min(1).max(40).default('chennai'),
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
});

export async function searchGeocodeHandler(req: Request, res: Response): Promise<void> {
  const q = req.validatedQuery as z.infer<typeof GeocodeSearchQuerySchema>;
  const [cityMeta, places] = await Promise.all([
    getCityMetadata(q.city),
    searchLocations({
      cityId: q.city,
      query: q.q,
      mode: q.mode,
      limit: q.limit,
    }),
  ]);

  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    meta: buildApiMeta(req.requestId ?? 'unknown', cityMeta),
    data: places,
  });
}

export async function reverseGeocodeHandler(req: Request, res: Response): Promise<void> {
  const q = req.validatedQuery as z.infer<typeof GeocodeReverseQuerySchema>;
  const [cityMeta, place] = await Promise.all([
    getCityMetadata(q.city),
    reverseGeocodeLocation(q.lat, q.lon),
  ]);

  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    meta: buildApiMeta(req.requestId ?? 'unknown', cityMeta),
    data: place,
  });
}
