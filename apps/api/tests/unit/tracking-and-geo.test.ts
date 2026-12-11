import { describe, expect, it } from 'vitest';
import {
  classifyTelemetryFreshness,
  isValidWgs84Coordinate,
  parseGtfsRtJsonVehicles,
} from '../../src/modules/integrations/gtfsRt.adapter.js';

describe('GTFS-RT Telemetry & Coordinate Validation Unit Tests', () => {
  it('validates WGS84 coordinates and rejects 0,0, NaN, and out-of-range values', () => {
    expect(isValidWgs84Coordinate(13.0827, 80.2707)).toBe(true);
    expect(isValidWgs84Coordinate(0, 0)).toBe(false);
    expect(isValidWgs84Coordinate(91, 80)).toBe(false);
    expect(isValidWgs84Coordinate(13, -181)).toBe(false);
    expect(isValidWgs84Coordinate(Number.NaN, 80)).toBe(false);
  });

  it('enforces freshness SLAs: <=90s live, 91-300s stale, >300s suppressed', () => {
    const now = 1_700_000_500;
    expect(classifyTelemetryFreshness(now - 25, now)).toEqual({
      ageSeconds: 25,
      freshness: 'live',
    });
    expect(classifyTelemetryFreshness(now - 180, now)).toEqual({
      ageSeconds: 180,
      freshness: 'stale',
    });
    expect(classifyTelemetryFreshness(now - 350, now)).toBeNull();
    expect(classifyTelemetryFreshness(now + 120, now)).toBeNull();
  });

  it('parses GTFS-RT JSON entities, filters by route, and drops stale/invalid positions', () => {
    const now = 1_700_000_500;
    const payload = {
      header: { timestamp: now - 10 },
      entity: [
        {
          id: 'v1',
          vehicle: {
            vehicle: { id: 'BUS-21G-1' },
            trip: { trip_id: 'T1', route_id: '21G' },
            position: { latitude: 13.0827, longitude: 80.2707, bearing: 180, speed: 8.5 },
            timestamp: now - 15,
          },
        },
        {
          id: 'v2-stale',
          vehicle: {
            vehicle: { id: 'BUS-21G-OLD' },
            trip: { trip_id: 'T2', route_id: '21G' },
            position: { latitude: 13.05, longitude: 80.25 },
            timestamp: now - 600, // > 300s -> suppressed
          },
        },
        {
          id: 'v3-zero',
          vehicle: {
            vehicle: { id: 'BUS-BAD-GPS' },
            trip: { trip_id: 'T3', route_id: '21G' },
            position: { latitude: 0, longitude: 0 }, // invalid 0,0
            timestamp: now - 5,
          },
        },
        {
          id: 'v4-other-route',
          vehicle: {
            vehicle: { id: 'BUS-29A-1' },
            trip: { trip_id: 'T4', route_id: '29A' },
            position: { latitude: 13.09, longitude: 80.28 },
            timestamp: now - 20,
          },
        },
      ],
    };

    const filtered = parseGtfsRtJsonVehicles(payload, '21G', now);
    expect(filtered).toHaveLength(1);
    expect(filtered[0].vehicle_id).toBe('BUS-21G-1');
    expect(filtered[0].freshness).toBe('live');
    expect(filtered[0].telemetry_age_seconds).toBe(15);
  });
});
