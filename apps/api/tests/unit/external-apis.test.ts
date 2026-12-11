import { afterEach, describe, expect, it, vi } from 'vitest';
import { clearAllCaches } from '../../src/common/cache.js';
import { UpstreamError, UpstreamTimeoutError } from '../../src/common/errors.js';
import { fetchJsonWithRetry } from '../../src/common/httpClient.js';
import { autocompletePhoton } from '../../src/modules/integrations/photon.adapter.js';
import { reverseNominatim, searchNominatim } from '../../src/modules/integrations/nominatim.adapter.js';
import { getWalkingDirections } from '../../src/modules/integrations/openrouteservice.adapter.js';
import { searchLocations } from '../../src/modules/geocoding/geocoding.service.js';

describe('External API Integration Edge-Case Tests', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearAllCaches();
  });

  it('handles API timeouts cleanly by throwing UpstreamTimeoutError (504)', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const err = new Error('The operation was aborted');
            err.name = 'AbortError';
            reject(err);
          });
        }),
    );

    await expect(
      fetchJsonWithRetry({
        provider: 'TimeoutTest',
        url: 'https://example.test/slow',
        timeoutMs: 30,
        maxRetries: 0,
      }),
    ).rejects.toBeInstanceOf(UpstreamTimeoutError);
  });

  it('retries 429 rate-limit responses and succeeds when upstream recovers', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('rate limited', { status: 429 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            type: 'FeatureCollection',
            features: [],
          }),
          { status: 200 },
        ),
      );

    const res = await autocompletePhoton('NonexistentPlaceXYZ', 13.08, 80.27, 5);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(res).toEqual([]); // Empty results handled gracefully
  });

  it('validates third-party schemas and rejects invalid Photon/Nominatim response formats', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ unexpected: 'payload' }), { status: 200 }),
    );

    await expect(autocompletePhoton('InvalidSchemaTest')).rejects.toBeInstanceOf(UpstreamError);

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ invalid: true }), { status: 200 }),
    );

    await expect(reverseNominatim(13.05, 80.25)).rejects.toBeInstanceOf(UpstreamError);
  });

  it('parses valid Nominatim search & caches repeated requests', async () => {
    const fetchMock = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify([
          {
            place_id: 1,
            lat: '13.0386',
            lon: '80.2336',
            display_name: 'Thiyagaraya Nagar, Chennai, Tamil Nadu, India',
            category: 'place',
            type: 'suburb',
          },
        ]),
        { status: 200 },
      ),
    );

    const first = await searchNominatim('T. Nagar');
    const second = await searchNominatim('T. Nagar');
    expect(fetchMock).toHaveBeenCalledTimes(1); // Second served from 24h LRU cache
    expect(first[0].lat).toBeCloseTo(13.0386, 4);
    expect(second[0].provider).toBe('nominatim');
  });

  it('handles ORS authentication failure (403) by falling back to heuristic walk estimate', async () => {
    // Even if ORS fails upstream, RoutingService degrades gracefully to heuristic_fallback
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Access disallowed' }), { status: 403 }),
    );

    const walk = await getWalkingDirections(13.0827, 80.2707, 13.05, 80.2824);
    expect(walk.provenance).toBe('estimated');
    expect(walk.distance_meters).toBeGreaterThan(3000);
    expect(walk.geometry.type).toBe('LineString');
  });

  it('falls back from Photon failure to Nominatim during GeocodingService search', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      // Photon fails with 502 across initial attempt + 2 retries
      .mockResolvedValueOnce(new Response('bad gateway', { status: 502 }))
      .mockResolvedValueOnce(new Response('bad gateway', { status: 502 }))
      .mockResolvedValueOnce(new Response('bad gateway', { status: 502 }))
      // Nominatim fallback succeeds
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify([
            {
              place_id: 99,
              lat: '13.0065',
              lon: '80.2578',
              display_name: 'Adyar, Chennai, Tamil Nadu, India',
            },
          ]),
          { status: 200 },
        ),
      );

    const places = await searchLocations({
      cityId: 'chennai',
      query: 'AdyarTestFallback',
      mode: 'autocomplete',
      limit: 3,
    });
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(places.some((p) => p.provider === 'nominatim')).toBe(true);
  });
});
