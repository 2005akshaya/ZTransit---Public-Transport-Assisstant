import type { StopSummary } from '@ztransit/shared';
import { findNearbyStopsInDb, searchStopsInDb } from './stops.repository.js';

export async function listStops(params: {
  cityId: string;
  query?: string;
  limit: number;
  offset: number;
}): Promise<{ total: number; stops: StopSummary[] }> {
  return searchStopsInDb(params);
}

export async function getNearbyStops(params: {
  cityId: string;
  lat: number;
  lon: number;
  radiusMeters: number;
  limit: number;
}): Promise<StopSummary[]> {
  return findNearbyStopsInDb(params);
}
