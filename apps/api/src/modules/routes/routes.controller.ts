import type { Request, Response } from 'express';
import { z } from 'zod';
import { buildApiMeta, getCityMetadata } from '../../common/responseMeta.js';
import { getRouteById, listRoutes } from './routes.service.js';

export const ListRoutesQuerySchema = z.object({
  city: z.string().trim().min(1).max(40).default('chennai'),
  q: z.string().trim().max(100).optional(),
  agencyId: z.string().trim().max(40).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  offset: z.coerce.number().int().min(0).default(0),
});

export const RouteIdParamsSchema = z.object({
  id: z.string().trim().min(1).max(64),
});

export const RouteCityQuerySchema = z.object({
  city: z.string().trim().min(1).max(40).default('chennai'),
});

export async function getRoutesHandler(req: Request, res: Response): Promise<void> {
  const q = req.validatedQuery as z.infer<typeof ListRoutesQuerySchema>;
  const [cityMeta, result] = await Promise.all([
    getCityMetadata(q.city),
    listRoutes({
      cityId: q.city,
      query: q.q,
      agencyId: q.agencyId,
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
    data: result.routes,
  });
}

export async function getRouteByIdHandler(req: Request, res: Response): Promise<void> {
  const { id } = req.validatedParams as z.infer<typeof RouteIdParamsSchema>;
  const { city } = req.validatedQuery as z.infer<typeof RouteCityQuerySchema>;

  const [cityMeta, route] = await Promise.all([
    getCityMetadata(city),
    getRouteById(city, id),
  ]);

  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    meta: buildApiMeta(req.requestId ?? 'unknown', cityMeta),
    data: route,
  });
}
