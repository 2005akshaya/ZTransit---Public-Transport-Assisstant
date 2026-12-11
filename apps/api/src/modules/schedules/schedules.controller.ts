import type { Request, Response } from 'express';
import { z } from 'zod';
import { buildApiMeta, getCityMetadata } from '../../common/responseMeta.js';
import { getRouteScheduleDepartures, getScheduleByTripId } from './schedules.service.js';

export const TripParamsSchema = z.object({
  tripId: z.string().trim().min(1).max(64),
});

export const ScheduleCityQuerySchema = z.object({
  city: z.string().trim().min(1).max(40).default('chennai'),
});

export const RouteScheduleParamsSchema = z.object({
  routeId: z.string().trim().min(1).max(64),
});

export const RouteScheduleQuerySchema = z.object({
  city: z.string().trim().min(1).max(40).default('chennai'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  fromHour: z.coerce.number().int().min(0).max(23).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export async function getScheduleByTripIdHandler(req: Request, res: Response): Promise<void> {
  const { tripId } = req.validatedParams as z.infer<typeof TripParamsSchema>;
  const { city } = req.validatedQuery as z.infer<typeof ScheduleCityQuerySchema>;

  const [cityMeta, schedule] = await Promise.all([
    getCityMetadata(city),
    getScheduleByTripId(city, tripId),
  ]);

  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    meta: buildApiMeta(req.requestId ?? 'unknown', cityMeta),
    data: schedule,
  });
}

export async function getRouteDeparturesHandler(req: Request, res: Response): Promise<void> {
  const { routeId } = req.validatedParams as z.infer<typeof RouteScheduleParamsSchema>;
  const q = req.validatedQuery as z.infer<typeof RouteScheduleQuerySchema>;
  const dateStr = q.date ?? new Date().toISOString().slice(0, 10);

  const [cityMeta, departures] = await Promise.all([
    getCityMetadata(q.city),
    getRouteScheduleDepartures({
      cityId: q.city,
      routeId,
      dateStr,
      fromSecs: q.fromHour * 3600,
      limit: q.limit,
    }),
  ]);

  res.setHeader('Cache-Control', 'public, max-age=300');
  res.json({
    meta: buildApiMeta(req.requestId ?? 'unknown', cityMeta),
    data: {
      route_id: routeId,
      service_date: dateStr,
      departures,
    },
  });
}
