import type { Request, Response } from 'express';
import { z } from 'zod';
import { buildApiMeta, getCityMetadata } from '../../common/responseMeta.js';
import { getNearbyStops, listStops } from './stops.service.js';

export const ListStopsQuerySchema = z.object({
  city: z.string().trim().min(1).max(40).default('chennai'),
  q: z.string().trim().max(100).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

export const NearbyStopsQuerySchema = z.object({
  city: z.string().trim().min(1).max(40).default('chennai'),
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
  radius: z.coerce.number().min(50).max(5000).default(600),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

export async function getStopsHandler(req: Request, res: Response): Promise<void> {
  const q = req.validatedQuery as z.infer<typeof ListStopsQuerySchema>;
  const [cityMeta, result] = await Promise.all([
    getCityMetadata(q.city),
    listStops({
      cityId: q.city,
      query: q.q,
      limit: q.limit,
      offset: q.offset,
    }),
  ]);

  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    meta: buildApiMeta(req.requestId ?? 'unknown', cityMeta),
    pagination: {
      total: result.total,
      limit: q.limit,
      offset: q.offset,
    },
    data: result.stops,
  });
}

export async function getNearbyStopsHandler(req: Request, res: Response): Promise<void> {
  const q = req.validatedQuery as z.infer<typeof NearbyStopsQuerySchema>;
  const [cityMeta, stops] = await Promise.all([
    getCityMetadata(q.city),
    getNearbyStops({
      cityId: q.city,
      lat: q.lat,
      lon: q.lon,
      radiusMeters: q.radius,
      limit: q.limit,
    }),
  ]);

  res.setHeader('Cache-Control', 'public, max-age=60');
  res.json({
    meta: buildApiMeta(req.requestId ?? 'unknown', cityMeta),
    data: stops,
  });
}
