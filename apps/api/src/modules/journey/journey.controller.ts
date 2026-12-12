import type { Request, Response } from 'express';
import { z } from 'zod';
import { buildApiMeta, getCityMetadata } from '../../common/responseMeta.js';
import { searchJourneys } from './journey.service.js';

export const JourneySearchQuerySchema = z
  .object({
    city: z.string().trim().min(1).max(40).default('chennai'),
    originLat: z.coerce.number().min(-90).max(90).optional(),
    originLon: z.coerce.number().min(-180).max(180).optional(),
    originQuery: z.string().trim().max(300).optional(),
    destLat: z.coerce.number().min(-90).max(90).optional(),
    destLon: z.coerce.number().min(-180).max(180).optional(),
    destQuery: z.string().trim().max(300).optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    departTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
    arriveTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
    maxTransfers: z.coerce.number().int().min(0).max(2).default(2),
    sortBy: z.enum(['fastest', 'fewest_transfers', 'least_walking']).default('fastest'),
  })
  .refine(
    (d) =>
      (d.originLat !== undefined && d.originLon !== undefined) ||
      (d.originQuery !== undefined && d.originQuery.length >= 2),
    { message: 'Provide either originLat/originLon or originQuery (min 2 chars).' },
  )
  .refine(
    (d) =>
      (d.destLat !== undefined && d.destLon !== undefined) ||
      (d.destQuery !== undefined && d.destQuery.length >= 2),
    { message: 'Provide either destLat/destLon or destQuery (min 2 chars).' },
  );

function parseTimeToSecs(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 3600 + m * 60;
}

function currentIstSecs(): number {
  const now = new Date();
  const ist = new Date(now.getTime() + 5.5 * 3600 * 1000);
  return ist.getUTCHours() * 3600 + ist.getUTCMinutes() * 60;
}

export async function searchJourneysHandler(req: Request, res: Response): Promise<void> {
  const q = req.validatedQuery as z.infer<typeof JourneySearchQuerySchema>;
  const dateStr = q.date ?? new Date().toISOString().slice(0, 10);

  const departAfterSecs = q.departTime
    ? parseTimeToSecs(q.departTime)
    : q.arriveTime
      ? undefined
      : currentIstSecs();
  const arriveBySecs = q.arriveTime ? parseTimeToSecs(q.arriveTime) : undefined;

  const [cityMeta, result] = await Promise.all([
    getCityMetadata(q.city),
    searchJourneys({
      cityId: q.city,
      originLat: q.originLat,
      originLon: q.originLon,
      originQuery: q.originQuery,
      destLat: q.destLat,
      destLon: q.destLon,
      destQuery: q.destQuery,
      dateStr,
      departAfterSecs,
      arriveBySecs,
      maxTransfers: q.maxTransfers,
      sortBy: q.sortBy,
    }),
  ]);

  res.json({
    meta: buildApiMeta(req.requestId ?? 'unknown', cityMeta),
    data: {
      status: result.status,
      ...(result.message ? { message: result.message } : {}),
      service_date: dateStr,
      sort_by: q.sortBy,
      compute_ms: result.compute_ms,
      origin: result.origin,
      destination: result.destination,
      itineraries_count: result.itineraries.length,
      itineraries: result.itineraries,
    },
  });
}
