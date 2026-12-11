import { z } from 'zod';
import type { WalkDirectionsResult } from '@ztransit/shared';
import { env } from '../../config/env.js';
import { walkRouteCache } from '../../common/cache.js';
import { CircuitBreaker, fetchJsonWithRetry } from '../../common/httpClient.js';
import { logger } from '../../common/logger.js';

const OrsGeoJsonResponseSchema = z.object({
  type: z.literal('FeatureCollection'),
  features: z
    .array(
      z.object({
        geometry: z.object({
          type: z.literal('LineString'),
          coordinates: z.array(z.tuple([z.number(), z.number()])),
        }),
        properties: z.object({
          summary: z.object({
            distance: z.number(),
            duration: z.number(),
          }),
        }),
      }),
    )
    .min(1),
});

const breaker = new CircuitBreaker('OpenRouteService', 5, 60_000);

// Track daily ORS requests per UTC date to avoid exceeding the 2,000/day free quota
let quotaDay = new Date().toISOString().slice(0, 10);
let dailyRequests = 0;

function canConsumeOrsQuota(): boolean {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== quotaDay) {
    quotaDay = today;
    dailyRequests = 0;
  }
  return dailyRequests < env.ORS_DAILY_QUOTA;
}

export function haversineMeters(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const r = 6371000;
  const p1 = (lat1 * Math.PI) / 180;
  const p2 = (lat2 * Math.PI) / 180;
  const dp = ((lat2 - lat1) * Math.PI) / 180;
  const dl = ((lon2 - lon1) * Math.PI) / 180;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * r * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function buildHeuristicWalk(
  fromLat: number,
  fromLon: number,
  toLat: number,
  toLon: number,
  warning?: string,
): WalkDirectionsResult {
  const straightM = haversineMeters(fromLat, fromLon, toLat, toLon);
  // Urban street detour factor ~1.35x at standard 1.2 m/s walking speed
  const distanceMeters = Math.round(straightM * 1.35);
  const durationSeconds = Math.max(30, Math.round(distanceMeters / 1.2));
  return {
    provider: 'heuristic_fallback',
    provenance: 'estimated',
    distance_meters: distanceMeters,
    duration_seconds: durationSeconds,
    geometry_type: 'approximate_line',
    geometry: {
      type: 'LineString',
      coordinates: [
        [fromLon, fromLat],
        [toLon, toLat],
      ],
    },
    ...(warning ? { warning } : {}),
  };
}

export async function getWalkingDirections(
  fromLat: number,
  fromLon: number,
  toLat: number,
  toLon: number,
): Promise<WalkDirectionsResult> {
  const cacheKey = `walk:${fromLat.toFixed(4)},${fromLon.toFixed(4)}->${toLat.toFixed(4)},${toLon.toFixed(4)}`;
  const cached = walkRouteCache.get(cacheKey) as WalkDirectionsResult | undefined;
  if (cached) return cached;

  if (!env.ORS_API_KEY) {
    return buildHeuristicWalk(
      fromLat,
      fromLon,
      toLat,
      toLon,
      'ORS_API_KEY not configured; returning heuristic estimated walk leg.',
    );
  }

  if (!canConsumeOrsQuota()) {
    return buildHeuristicWalk(
      fromLat,
      fromLon,
      toLat,
      toLon,
      'ORS daily quota reached; returning heuristic estimated walk leg.',
    );
  }

  const url = `${env.ORS_BASE_URL}/v2/directions/foot-walking/geojson`;
  try {
    dailyRequests += 1;
    const raw = await fetchJsonWithRetry<unknown>(
      {
        provider: 'OpenRouteService',
        url,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: env.ORS_API_KEY,
          'User-Agent': env.ZTRANSIT_USER_AGENT,
        },
        body: JSON.stringify({
          coordinates: [
            [fromLon, fromLat],
            [toLon, toLat],
          ],
        }),
        timeoutMs: env.EXTERNAL_API_TIMEOUT_MS,
        maxRetries: env.EXTERNAL_API_MAX_RETRIES,
      },
      breaker,
    );

    const parsed = OrsGeoJsonResponseSchema.safeParse(raw.data);
    if (!parsed.success) {
      logger.warn({ issues: parsed.error.issues }, 'ORS schema mismatch, using heuristic fallback');
      return buildHeuristicWalk(fromLat, fromLon, toLat, toLon, 'ORS returned unexpected schema.');
    }

    const f0 = parsed.data.features[0];
    const result: WalkDirectionsResult = {
      provider: 'openrouteservice',
      provenance: 'estimated',
      distance_meters: Math.round(f0.properties.summary.distance),
      duration_seconds: Math.round(f0.properties.summary.duration),
      geometry_type: 'street_routed',
      geometry: {
        type: 'LineString',
        coordinates: f0.geometry.coordinates,
      },
    };
    walkRouteCache.set(cacheKey, result);
    return result;
  } catch (err) {
    logger.warn(
      { err: err instanceof Error ? err.message : String(err) },
      'ORS walking directions failed, falling back to heuristic estimate',
    );
    return buildHeuristicWalk(
      fromLat,
      fromLon,
      toLat,
      toLon,
      'OpenRouteService unavailable; returning heuristic estimated walk leg.',
    );
  }
}
