import { z } from 'zod';
import type { GeocodePlace } from '@ztransit/shared';
import { env } from '../../config/env.js';
import { geocodeCache } from '../../common/cache.js';
import { CircuitBreaker, fetchJsonWithRetry } from '../../common/httpClient.js';
import { UpstreamError } from '../../common/errors.js';

const NominatimSearchItemSchema = z.object({
  place_id: z.number(),
  lat: z.string().transform((v) => Number(v)),
  lon: z.string().transform((v) => Number(v)),
  display_name: z.string(),
  name: z.string().optional(),
  category: z.string().optional(),
  type: z.string().optional(),
  address: z.record(z.string()).optional(),
});

const NominatimSearchResponseSchema = z.array(NominatimSearchItemSchema);

const NominatimReverseResponseSchema = z.object({
  place_id: z.number(),
  lat: z.string().transform((v) => Number(v)),
  lon: z.string().transform((v) => Number(v)),
  display_name: z.string(),
  address: z.record(z.string()).optional(),
});

const breaker = new CircuitBreaker('Nominatim', 5, 60_000);

// Strict 1 req/sec global mutex queue per OSMF Nominatim Usage Policy
let queueTail: Promise<void> = Promise.resolve();
let lastCallMs = 0;

function enqueueRateLimited<T>(task: () => Promise<T>): Promise<T> {
  const run = queueTail.then(async () => {
    const elapsed = Date.now() - lastCallMs;
    if (elapsed < 1050) {
      await new Promise((r) => setTimeout(r, 1050 - elapsed));
    }
    try {
      return await task();
    } finally {
      lastCallMs = Date.now();
    }
  });
  queueTail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

export async function searchNominatim(
  query: string,
  cityContext = 'Tamil Nadu, India',
  limit = 5,
): Promise<GeocodePlace[]> {
  const norm = `${query.trim().toLowerCase()}|${cityContext.toLowerCase()}|${limit}`;
  const cacheKey = `nom:search:${norm}`;
  const cached = geocodeCache.get(cacheKey) as GeocodePlace[] | undefined;
  if (cached) return cached;

  const primaryCityToken = cityContext.split(',')[0]?.trim().toLowerCase() ?? '';
  const fullQuery =
    primaryCityToken && query.toLowerCase().includes(primaryCityToken)
      ? query
      : `${query}, ${cityContext}`;
  const params = new URLSearchParams({
    q: fullQuery,
    format: 'jsonv2',
    addressdetails: '1',
    limit: String(limit),
  });

  const url = `${env.NOMINATIM_BASE_URL}/search?${params.toString()}`;
  const rawResult = await enqueueRateLimited(() =>
    fetchJsonWithRetry<unknown>(
      {
        provider: 'Nominatim',
        url,
        headers: {
          'User-Agent': env.ZTRANSIT_USER_AGENT,
          Accept: 'application/json',
        },
        timeoutMs: env.EXTERNAL_API_TIMEOUT_MS,
        maxRetries: env.EXTERNAL_API_MAX_RETRIES,
      },
      breaker,
    ),
  );

  const parsed = NominatimSearchResponseSchema.safeParse(rawResult.data);
  if (!parsed.success) {
    throw new UpstreamError('Nominatim returned unexpected JSON schema', 502, parsed.error.issues);
  }

  const places: GeocodePlace[] = parsed.data.map((item) => ({
    provider: 'nominatim',
    label: item.display_name,
    lat: item.lat,
    lon: item.lon,
    category: item.category ?? item.type,
    address: item.address,
  }));

  geocodeCache.set(cacheKey, places);
  return places;
}

export async function reverseNominatim(lat: number, lon: number): Promise<GeocodePlace> {
  const cacheKey = `nom:rev:${lat.toFixed(4)},${lon.toFixed(4)}`;
  const cached = geocodeCache.get(cacheKey) as GeocodePlace | undefined;
  if (cached) return cached;

  const params = new URLSearchParams({
    lat: String(lat),
    lon: String(lon),
    format: 'jsonv2',
    addressdetails: '1',
  });

  const url = `${env.NOMINATIM_BASE_URL}/reverse?${params.toString()}`;
  const rawResult = await enqueueRateLimited(() =>
    fetchJsonWithRetry<unknown>(
      {
        provider: 'Nominatim',
        url,
        headers: {
          'User-Agent': env.ZTRANSIT_USER_AGENT,
          Accept: 'application/json',
        },
        timeoutMs: env.EXTERNAL_API_TIMEOUT_MS,
        maxRetries: env.EXTERNAL_API_MAX_RETRIES,
      },
      breaker,
    ),
  );

  const parsed = NominatimReverseResponseSchema.safeParse(rawResult.data);
  if (!parsed.success) {
    throw new UpstreamError('Nominatim reverse returned unexpected schema', 502, parsed.error.issues);
  }

  const place: GeocodePlace = {
    provider: 'nominatim',
    label: parsed.data.display_name,
    lat: parsed.data.lat,
    lon: parsed.data.lon,
    address: parsed.data.address,
  };
  geocodeCache.set(cacheKey, place);
  return place;
}
