import { z } from 'zod';
import { CircuitBreaker } from '../../common/httpClient.js';
import { logger } from '../../common/logger.js';

export interface ParsedLiveVehicle {
  vehicle_id: string;
  route_id: string | null;
  trip_id: string | null;
  latitude: number;
  longitude: number;
  bearing: number | null;
  speed_mps: number | null;
  observed_at: string;
  telemetry_age_seconds: number;
  freshness: 'live' | 'stale';
}

const JsonVehicleFeedSchema = z.object({
  header: z
    .object({
      timestamp: z.number().optional(),
    })
    .optional(),
  entity: z.array(
    z.object({
      id: z.string(),
      vehicle: z
        .object({
          vehicle: z.object({ id: z.string().optional() }).optional(),
          trip: z
            .object({
              trip_id: z.string().optional(),
              route_id: z.string().optional(),
            })
            .optional(),
          position: z.object({
            latitude: z.number().min(-90).max(90),
            longitude: z.number().min(-180).max(180),
            bearing: z.number().optional(),
            speed: z.number().optional(),
          }),
          timestamp: z.number().optional(),
        })
        .optional(),
    }),
  ),
});

const breaker = new CircuitBreaker('GTFS-RT', 3, 60_000);

export function isValidWgs84Coordinate(lat: number, lon: number): boolean {
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return false;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return false;
  if (lat === 0 && lon === 0) return false;
  return true;
}

/**
 * Classifies telemetry freshness per Phase 1/2 SLA:
 * - <= 90s: 'live'
 * - 91..300s: 'stale'
 * - > 300s or future skew > 60s: suppressed (null)
 */
export function classifyTelemetryFreshness(
  observedEpochSec: number,
  nowEpochSec = Math.floor(Date.now() / 1000),
): { ageSeconds: number; freshness: 'live' | 'stale' } | null {
  const ageSeconds = Math.max(0, nowEpochSec - observedEpochSec);
  if (observedEpochSec - nowEpochSec > 60) return null; // Invalid future clock skew
  if (ageSeconds <= 90) return { ageSeconds, freshness: 'live' };
  if (ageSeconds <= 300) return { ageSeconds, freshness: 'stale' };
  return null; // > 300s -> suppress outdated position
}

/**
 * Parses a GTFS-RT JSON representation (or validated feed payload) into canonical
 * ZTransit vehicle positions, filtering invalid coordinates and stale (> 300s) records.
 */
export function parseGtfsRtJsonVehicles(
  rawPayload: unknown,
  routeFilter?: string,
  nowEpochSec = Math.floor(Date.now() / 1000),
): ParsedLiveVehicle[] {
  const parsed = JsonVehicleFeedSchema.safeParse(rawPayload);
  if (!parsed.success) {
    logger.warn({ issues: parsed.error.issues }, 'GTFS-RT payload failed schema validation');
    return [];
  }

  const headerTs = parsed.data.header?.timestamp ?? nowEpochSec;
  const out: ParsedLiveVehicle[] = [];

  for (const ent of parsed.data.entity) {
    const v = ent.vehicle;
    if (!v) continue;
    const { latitude, longitude, bearing, speed } = v.position;
    if (!isValidWgs84Coordinate(latitude, longitude)) continue;

    const routeId = v.trip?.route_id ?? null;
    if (routeFilter && routeId !== routeFilter) continue;

    const ts = v.timestamp ?? headerTs;
    const freshnessInfo = classifyTelemetryFreshness(ts, nowEpochSec);
    if (!freshnessInfo) continue;

    out.push({
      vehicle_id: v.vehicle?.id ?? ent.id,
      route_id: routeId,
      trip_id: v.trip?.trip_id ?? null,
      latitude,
      longitude,
      bearing: bearing ?? null,
      speed_mps: speed ?? null,
      observed_at: new Date(ts * 1000).toISOString(),
      telemetry_age_seconds: freshnessInfo.ageSeconds,
      freshness: freshnessInfo.freshness,
    });
  }

  return out;
}

export async function fetchGtfsRtVehiclesFromFeed(
  feedUrl: string,
  routeFilter?: string,
  timeoutMs = 3000,
): Promise<ParsedLiveVehicle[]> {
  if (breaker.isOpen()) {
    return [];
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const resp = await fetch(feedUrl, { signal: controller.signal });
    clearTimeout(timer);
    if (!resp.ok) {
      breaker.recordFailure();
      return [];
    }
    const contentType = resp.headers.get('content-type') ?? '';
    if (!contentType.includes('application/json')) {
      // Binary .pb requires protobuf decoding when a live agency feed is onboarded
      logger.warn({ contentType }, 'Non-JSON GTFS-RT feed encountered without protobuf decoder');
      return [];
    }
    const json = (await resp.json()) as unknown;
    breaker.recordSuccess();
    return parseGtfsRtJsonVehicles(json, routeFilter);
  } catch (err) {
    clearTimeout(timer);
    breaker.recordFailure();
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'GTFS-RT feed fetch failed; degrading gracefully',
    );
    return [];
  }
}
