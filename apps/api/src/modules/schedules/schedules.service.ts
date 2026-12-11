import type { TripScheduleDto } from '@ztransit/shared';
import { NotFoundError } from '../../common/errors.js';
import { getRouteDeparturesInDb, getTripScheduleInDb } from './schedules.repository.js';

export async function getScheduleByTripId(
  cityId: string,
  tripId: string,
): Promise<TripScheduleDto> {
  const schedule = await getTripScheduleInDb(cityId, tripId);
  if (!schedule) {
    throw new NotFoundError(`Trip '${tripId}' not found for city '${cityId}'.`);
  }
  return schedule;
}

export async function getRouteScheduleDepartures(params: {
  cityId: string;
  routeId: string;
  dateStr: string;
  fromSecs: number;
  limit: number;
}) {
  return getRouteDeparturesInDb(params);
}
