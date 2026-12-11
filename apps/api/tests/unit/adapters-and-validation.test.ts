import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { clearAllCaches } from '../../src/common/cache.js';
import { CircuitBreaker, fetchJsonWithRetry } from '../../src/common/httpClient.js';
import { buildHeuristicWalk, haversineMeters } from '../../src/modules/integrations/openrouteservice.adapter.js';
import { createApp } from '../../src/app.js';

describe('Environment & Resilience Unit Tests', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    clearAllCaches();
  });

  it('validates environment variables and rejects invalid ports or missing production DATABASE_URL', () => {
    const valid = loadEnv({ PORT: '4000', NODE_ENV: 'test' });
    expect(valid.PORT).toBe(4000);
    expect(() => loadEnv({ PORT: '99999' })).toThrow(/Invalid environment configuration/);
    expect(() => loadEnv({ NODE_ENV: 'production' })).toThrow(/DATABASE_URL must be explicitly set/);
    const prod = loadEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgresql://user:pass@db.internal:5432/ztransit',
    });
    expect(prod.NODE_ENV).toBe('production');
  });

  it('opens circuit breaker after threshold failures and rejects fast', async () => {
    const breaker = new CircuitBreaker('TestUpstream', 2, 10_000);
    expect(breaker.isOpen()).toBe(false);
    breaker.recordFailure();
    expect(breaker.isOpen()).toBe(false);
    breaker.recordFailure();
    expect(breaker.isOpen()).toBe(true);

    await expect(
      fetchJsonWithRetry(
        {
          provider: 'TestUpstream',
          url: 'https://example.invalid',
          timeoutMs: 500,
          maxRetries: 0,
        },
        breaker,
      ),
    ).rejects.toThrow(/circuit breaker is open/i);
  });

  it('retries transient 503 responses and succeeds on subsequent 200', async () => {
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response('busy', { status: 503 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ ok: true }), { status: 200 }));

    const result = await fetchJsonWithRetry<{ ok: boolean }>({
      provider: 'RetryMock',
      url: 'https://example.test/api',
      timeoutMs: 1000,
      maxRetries: 1,
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.status).toBe(200);
    expect(result.data.ok).toBe(true);
  });

  it('computes accurate heuristic walk fallback with estimated provenance', () => {
    const straight = haversineMeters(13.0827, 80.2707, 13.0827, 80.2797);
    expect(straight).toBeGreaterThan(900);
    expect(straight).toBeLessThan(1100);

    const walk = buildHeuristicWalk(13.0827, 80.2707, 13.0827, 80.2797, 'fallback');
    expect(walk.provider).toBe('heuristic_fallback');
    expect(walk.provenance).toBe('estimated');
    expect(walk.geometry_type).toBe('approximate_line');
    expect(walk.geometry.coordinates).toHaveLength(2);
    expect(walk.duration_seconds).toBeGreaterThan(600);
  });

  it('returns structured 400 and 404 JSON envelopes from Express middleware', async () => {
    const app = createApp();

    const notFound = await request(app).get('/api/does-not-exist');
    expect(notFound.status).toBe(404);
    expect(notFound.body.error.code).toBe('ROUTE_NOT_FOUND');
    expect(notFound.headers['x-request-id']).toBeTruthy();

    const badNearby = await request(app).get('/api/stops/nearby?lat=invalid&lon=80.27');
    expect(badNearby.status).toBe(400);
    expect(badNearby.body.error.code).toBe('VALIDATION_ERROR');

    const badWalk = await request(app).get('/api/directions/walk?fromLat=200');
    expect(badWalk.status).toBe(400);
    expect(badWalk.body.error.code).toBe('VALIDATION_ERROR');
  });
});
