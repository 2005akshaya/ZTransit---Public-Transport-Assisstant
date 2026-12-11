import type { Request, Response } from 'express';
import { z } from 'zod';
import { buildApiMeta, getCityMetadata } from '../../common/responseMeta.js';
import { computeWalkingRoute } from './routing.service.js';

export const WalkDirectionsQuerySchema = z.object({
  city: z.string().trim().min(1).max(40).default('chennai'),
  fromLat: z.coerce.number().min(-90).max(90),
  fromLon: z.coerce.number().min(-180).max(180),
  toLat: z.coerce.number().min(-90).max(90),
  toLon: z.coerce.number().min(-180).max(180),
});

export async function getWalkDirectionsHandler(req: Request, res: Response): Promise<void> {
  const q = req.validatedQuery as z.infer<typeof WalkDirectionsQuerySchema>;
  const [cityMeta, result] = await Promise.all([
    getCityMetadata(q.city),
    computeWalkingRoute(q.fromLat, q.fromLon, q.toLat, q.toLon),
  ]);

  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    meta: buildApiMeta(req.requestId ?? 'unknown', cityMeta),
    data: result,
  });
}
