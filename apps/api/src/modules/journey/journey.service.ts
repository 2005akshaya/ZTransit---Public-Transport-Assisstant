import type { JourneyItinerary, JourneySortOption } from '@ztransit/shared';
import { NotFoundError, ValidationError } from '../../common/errors.js';
import { getCityMetadata, type CityMetadata } from '../../common/responseMeta.js';
import { searchLocations } from '../geocoding/geocoding.service.js';
import { haversineMeters } from '../integrations/openrouteservice.adapter.js';
import { computeWalkingRoute } from '../routing/routing.service.js';
import { getVerifiedFaresForRoutes } from './journey.repository.js';
import { getTimetableSnapshot } from './timetableStore.js';
import { planJourneysWithRaptor, secsToGtfsTime } from './raptorEngine.js';

export interface SearchJourneyInput {
  cityId: string;
  originLat?: number;
  originLon?: number;
  originQuery?: string;
  destLat?: number;
  destLon?: number;
  destQuery?: string;
  dateStr: string;
  departAfterSecs?: number;
  arriveBySecs?: number;
  maxTransfers: number;
  sortBy: JourneySortOption;
}

export interface SearchJourneyResult {
  origin: { lat: number; lon: number; label: string };
  destination: { lat: number; lon: number; label: string };
  itineraries: JourneyItinerary[];
  status: 'ok' | 'no_route_found';
  message?: string;
  compute_ms: number;
}

async function resolveEndpoint(
  cityId: string,
  lat: number | undefined,
  lon: number | undefined,
  query: string | undefined,
  role: 'Origin' | 'Destination',
): Promise<{ lat: number; lon: number; label: string }> {
  if (lat !== undefined && lon !== undefined) {
    return { lat, lon, label: query ?? `${lat.toFixed(4)}, ${lon.toFixed(4)}` };
  }
  if (!query) {
    throw new NotFoundError(`${role} coordinates or search query must be provided.`);
  }
  const matches = await searchLocations({
    cityId,
    query,
    mode: 'autocomplete',
    limit: 3,
  });
  if (matches.length === 0) {
    throw new NotFoundError(`${role} location '${query}' could not be resolved in '${cityId}'.`);
  }
  return { lat: matches[0].lat, lon: matches[0].lon, label: matches[0].label };
}

function assertWithinCityBounds(
  pt: { lat: number; lon: number; label: string },
  cityMeta: CityMetadata,
  role: 'Origin' | 'Destination',
): void {
  const margin = 0.25;
  const inBounds =
    pt.lat >= cityMeta.bbox_min_lat - margin &&
    pt.lat <= cityMeta.bbox_max_lat + margin &&
    pt.lon >= cityMeta.bbox_min_lon - margin &&
    pt.lon <= cityMeta.bbox_max_lon + margin;

  if (!inBounds) {
    throw new ValidationError(
      `${role} location '${pt.label}' is outside ${cityMeta.name} (${cityMeta.state_name}) service boundaries. Cross-city routing is disabled.`,
    );
  }
}

export async function searchJourneys(input: SearchJourneyInput): Promise<SearchJourneyResult> {
  const [cityMeta, origin, destination] = await Promise.all([
    getCityMetadata(input.cityId),
    resolveEndpoint(input.cityId, input.originLat, input.originLon, input.originQuery, 'Origin'),
    resolveEndpoint(input.cityId, input.destLat, input.destLon, input.destQuery, 'Destination'),
  ]);

  assertWithinCityBounds(origin, cityMeta, 'Origin');
  assertWithinCityBounds(destination, cityMeta, 'Destination');

  const t0 = performance.now();
  const straightMeters = haversineMeters(origin.lat, origin.lon, destination.lat, destination.lon);
  if (straightMeters < 1) {
    const startSecs = input.departAfterSecs ?? input.arriveBySecs ?? 28800;
    return {
      origin,
      destination,
      status: 'ok',
      compute_ms: Math.round((performance.now() - t0) * 100) / 100,
      itineraries: [
        {
          id: 'walk_direct',
          total_duration_seconds: 0,
          duration_range_seconds: [0, 0],
          total_walk_meters: 0,
          total_wait_seconds: 0,
          transfers: 0,
          departure_time: secsToGtfsTime(startSecs),
          arrival_time: secsToGtfsTime(startSecs),
          provenance: 'estimated',
          ranking: {
            sort_by: input.sortBy,
            rank: 1,
            criteria_summary: 'Origin and destination are at the same location',
          },
          legs: [],
        },
      ],
    };
  }
  if (straightMeters < 500) {
    const walk = await computeWalkingRoute(origin.lat, origin.lon, destination.lat, destination.lon);
    const startSecs =
      input.departAfterSecs ??
      (input.arriveBySecs ? Math.max(0, input.arriveBySecs - walk.duration_seconds) : 28800);
    return {
      origin,
      destination,
      status: 'ok',
      compute_ms: Math.round((performance.now() - t0) * 100) / 100,
      itineraries: [
        {
          id: 'walk_direct',
          total_duration_seconds: walk.duration_seconds,
          duration_range_seconds: [
            Math.round(walk.duration_seconds * 0.9),
            Math.round(walk.duration_seconds * 1.15),
          ],
          total_walk_meters: walk.distance_meters,
          total_wait_seconds: 0,
          transfers: 0,
          departure_time: secsToGtfsTime(startSecs),
          arrival_time: secsToGtfsTime(startSecs + walk.duration_seconds),
          provenance: walk.provenance,
          ranking: {
            sort_by: input.sortBy,
            rank: 1,
            criteria_summary: 'Origin and destination are within 500m walking distance',
          },
          legs: [
            {
              mode: 'WALK',
              provenance: walk.provenance,
              duration_seconds: walk.duration_seconds,
              distance_meters: walk.distance_meters,
              geometry_type: walk.geometry_type,
              geometry: walk.geometry,
            },
          ],
        },
      ],
    };
  }

  const snapshot = await getTimetableSnapshot(input.cityId);

  const tRaptor = performance.now();
  const itineraries = planJourneysWithRaptor(snapshot, {
    originLat: origin.lat,
    originLon: origin.lon,
    destLat: destination.lat,
    destLon: destination.lon,
    dateStr: input.dateStr,
    departAfterSecs: input.departAfterSecs,
    arriveBySecs: input.arriveBySecs,
    maxTransfers: input.maxTransfers,
    sortBy: input.sortBy,
    maxResults: 5,
  });

  // Refine walk-leg GeoJSON geometries on top returned itineraries
  for (const itin of itineraries) {
    for (let i = 0; i < itin.legs.length; i++) {
      const leg = itin.legs[i];
      if (leg.mode !== 'WALK' || leg.geometry) continue;

      let fromPt: [number, number] | null = null;
      let toPt: [number, number] | null = null;
      if (i === 0) {
        fromPt = [origin.lat, origin.lon];
        const nextBus = itin.legs[i + 1];
        if (nextBus?.from_stop) toPt = [nextBus.from_stop.stop_lat, nextBus.from_stop.stop_lon];
      } else if (i === itin.legs.length - 1) {
        const prevBus = itin.legs[i - 1];
        if (prevBus?.to_stop) fromPt = [prevBus.to_stop.stop_lat, prevBus.to_stop.stop_lon];
        toPt = [destination.lat, destination.lon];
      } else {
        const prevBus = itin.legs[i - 1];
        const nextBus = itin.legs[i + 1];
        if (prevBus?.to_stop && nextBus?.from_stop) {
          fromPt = [prevBus.to_stop.stop_lat, prevBus.to_stop.stop_lon];
          toPt = [nextBus.from_stop.stop_lat, nextBus.from_stop.stop_lon];
        }
      }

      if (fromPt && toPt) {
        const walk = await computeWalkingRoute(fromPt[0], fromPt[1], toPt[0], toPt[1]);
        leg.geometry = walk.geometry;
        leg.geometry_type = walk.geometry_type;
      }
    }
  }

  const compute_ms = Math.round((performance.now() - tRaptor) * 100) / 100;

  if (itineraries.length === 0) {
    return {
      origin,
      destination,
      itineraries: [],
      status: 'no_route_found',
      message:
        `No feasible transit journey found in ${cityMeta.name} within 900m access/egress stops, ` +
        `active service calendar, and up to ${input.maxTransfers} transfer(s) for the requested time window.`,
      compute_ms,
    };
  }

  // Attach verified fare data strictly from fare_attributes/fare_rules (never fabricated)
  const routeIds = itineraries.flatMap((itin) =>
    itin.legs.map((l) => l.route_id).filter((id): id is string => Boolean(id)),
  );
  const fareMap = await getVerifiedFaresForRoutes(cityMeta.city_id, routeIds);

  for (const itin of itineraries) {
    const transitRouteIds = itin.legs
      .filter((l) => l.mode !== 'WALK' && l.route_id)
      .map((l) => l.route_id as string);

    if (transitRouteIds.length > 0 && transitRouteIds.every((rid) => fareMap.has(rid))) {
      const total = transitRouteIds.reduce((sum, rid) => sum + (fareMap.get(rid)?.price ?? 0), 0);
      const firstFare = fareMap.get(transitRouteIds[0])!;
      itin.fare = {
        available: true,
        price: Number(total.toFixed(2)),
        currency_type: firstFare.currency_type,
        service_tier: firstFare.service_tier,
        note: 'Verified operator fare',
      };
    } else {
      itin.fare = {
        available: false,
        note: 'Verified fare data unavailable for this route/operator.',
      };
    }
  }

  return {
    origin,
    destination,
    itineraries,
    status: 'ok',
    compute_ms,
  };
}
