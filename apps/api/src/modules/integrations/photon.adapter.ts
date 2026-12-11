import { z } from 'zod';
import type { GeocodePlace } from '@ztransit/shared';
import { env } from '../../config/env.js';
import { geocodeCache } from '../../common/cache.js';
import { CircuitBreaker, fetchJsonWithRetry } from '../../common/httpClient.js';
import { UpstreamError } from '../../common/errors.js';

const PhotonResponseSchema = z.object({
  type: z.literal('FeatureCollection'),
  features: z.array(
    z.object({
      type: z.literal('Feature'),
      geometry: z.object({
        type: z.literal('Point'),
        coordinates: z.tuple([z.number(), z.number()]), // [lon, lat]
      }),
      properties: z.object({
        name: z.string().optional(),
        street: z.string().optional(),
        locality: z.string().optional(),
        district: z.string().optional(),
        city: z.string().optional(),
        county: z.string().optional(),
        state: z.string().optional(),
        postcode: z.string().optional(),
        country: z.string().optional(),
        osm_key: z.string().optional(),
        osm_value: z.string().optional(),
      }),
    }),
  ),
});

const breaker = new CircuitBreaker('Photon', 5, 60_000);

export async function autocompletePhoton(
  query: string,
  biasLat = 13.0827,
  biasLon = 80.2707,
  limit = 5,
): Promise<GeocodePlace[]> {
  const cacheKey = `photon:${query.trim().toLowerCase()}:${biasLat.toFixed(2)},${biasLon.toFixed(2)}:${limit}`;
  const cached = geocodeCache.get(cacheKey) as GeocodePlace[] | undefined;
  if (cached) return cached;

  const params = new URLSearchParams({
    q: query,
    lat: String(biasLat),
    lon: String(biasLon),
    limit: String(limit),
  });

  const url = `${env.PHOTON_BASE_URL}/api/?${params.toString()}`;
  const rawResult = await fetchJsonWithRetry<unknown>(
    {
      provider: 'Photon',
      url,
      headers: { 'User-Agent': env.ZTRANSIT_USER_AGENT },
      timeoutMs: env.EXTERNAL_API_TIMEOUT_MS,
      maxRetries: env.EXTERNAL_API_MAX_RETRIES,
    },
    breaker,
  );

  const parsed = PhotonResponseSchema.safeParse(rawResult.data);
  if (!parsed.success) {
    throw new UpstreamError('Photon returned unexpected GeoJSON schema', 502, parsed.error.issues);
  }

  const places: GeocodePlace[] = parsed.data.features.map((f) => {
    const p = f.properties;
    const parts = [p.name, p.street, p.locality ?? p.district, p.city ?? p.county, p.state, p.postcode]
      .filter((x): x is string => Boolean(x));
    const uniqueParts = [...new Set(parts)];
    return {
      provider: 'photon',
      label: uniqueParts.join(', '),
      lon: f.geometry.coordinates[0],
      lat: f.geometry.coordinates[1],
      category: p.osm_value ?? p.osm_key,
      address: {
        street: p.street,
        locality: p.locality,
        city: p.city ?? p.county,
        state: p.state,
        postcode: p.postcode,
      },
    };
  });

  geocodeCache.set(cacheKey, places);
  return places;
}
