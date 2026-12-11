import type { Request, Response } from 'express';
import { z } from 'zod';
import { buildApiMeta, getCityMetadata } from '../../common/responseMeta.js';
import { getLiveVehiclesForRoute, getVehicleLocation } from './tracking.service.js';

export const VehicleParamsSchema = z.object({
  id: z.string().trim().min(1).max(64),
});

export const VehicleCityQuerySchema = z.object({
  city: z.string().trim().min(1).max(40).default('chennai'),
});

export const LiveVehiclesListQuerySchema = z.object({
  city: z.string().trim().min(1).max(40).default('chennai'),
  routeId: z.string().trim().min(1).max(64).optional(),
});

export async function listLiveVehiclesHandler(req: Request, res: Response): Promise<void> {
  const q = req.validatedQuery as z.infer<typeof LiveVehiclesListQuerySchema>;
  const [cityMeta, result] = await Promise.all([
    getCityMetadata(q.city),
    getLiveVehiclesForRoute(q.city, q.routeId),
  ]);
  res.status(result.statusCode).json({
    meta: buildApiMeta(req.requestId ?? 'unknown', cityMeta),
    data: result.payload,
  });
}

export async function getVehicleLocationHandler(req: Request, res: Response): Promise<void> {
  const { id } = req.validatedParams as z.infer<typeof VehicleParamsSchema>;
  const { city } = req.validatedQuery as z.infer<typeof VehicleCityQuerySchema>;

  const [cityMeta, result] = await Promise.all([
    getCityMetadata(city),
    getVehicleLocation(city, id),
  ]);

  res.status(result.statusCode).json({
    meta: buildApiMeta(req.requestId ?? 'unknown', cityMeta),
    data: result.payload,
  });
}
