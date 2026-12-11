import request from 'supertest';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createApp, parseTrustProxy } from '../../src/app.js';
import * as poolMod from '../../src/db/pool.js';
import { escapeLikePattern } from '../../src/common/sql.js';
import { getHealthStatus, getReadinessStatus } from '../../src/modules/health/health.service.js';

const app = createApp();

afterAll(async () => {
  await poolMod.pool.end();
});

describe('Phase 3P: Security, Validation, Caching, and Health Hardening', () => {
  it('escapes PostgreSQL LIKE/ILIKE wildcard characters safely', () => {
    expect(escapeLikePattern('100%_test\\path')).toBe('100\\%\\_test\\\\path');
    expect(escapeLikePattern('29A')).toBe('29A');
  });

  it('rejects excessively long search strings and out-of-range query bounds with 400', async () => {
    const tooLongQ = 'a'.repeat(101);
    const resRoutes = await request(app).get('/api/routes').query({ city: 'chennai', q: tooLongQ });
    expect(resRoutes.status).toBe(400);
    expect(resRoutes.body.error.code).toBe('VALIDATION_ERROR');

    const resStops = await request(app).get('/api/stops').query({ city: 'chennai', limit: 9999 });
    expect(resStops.status).toBe(400);
    expect(resStops.body.error.code).toBe('VALIDATION_ERROR');

    const resNearby = await request(app)
      .get('/api/stops/nearby')
      .query({ city: 'chennai', lat: 999, lon: 80.27, radius: 600 });
    expect(resNearby.status).toBe(400);
    expect(resNearby.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('handles SQL-injection-like payloads and wildcard abuse safely without leaking schema', async () => {
    const sqliRes = await request(app)
      .get('/api/routes')
      .query({ city: 'chennai', q: "'; DROP TABLE routes; --" });
    expect(sqliRes.status).toBe(200);
    expect(Array.isArray(sqliRes.body.data)).toBe(true);
    expect(sqliRes.body.data.length).toBe(0);

    const wildcardRes = await request(app)
      .get('/api/stops')
      .query({ city: 'chennai', q: '%%%%%' });
    expect(wildcardRes.status).toBe(200);
    expect(Array.isArray(wildcardRes.body.data)).toBe(true);
    expect(wildcardRes.body.data.length).toBe(0);
  });

  it('enforces 100kb JSON body limit and returns safe 404 for unsupported methods', async () => {
    const oversized = { payload: 'x'.repeat(150 * 1024) };
    const bodyRes = await request(app)
      .post('/api/routes')
      .set('Content-Type', 'application/json')
      .send(JSON.stringify(oversized));
    expect(bodyRes.status).toBe(413);

    const methodRes = await request(app).post('/api/routes').send({});
    expect(methodRes.status).toBe(404);
    expect(methodRes.body.error.code).toBe('ROUTE_NOT_FOUND');
    expect(JSON.stringify(methodRes.body)).not.toContain('at ');
  });

  it('sets Helmet security headers, enforces CORS origin policy, and sets Cache-Control', async () => {
    const allowed = await request(app)
      .get('/api/cities')
      .set('Origin', 'http://localhost:5173');
    expect(allowed.status).toBe(200);
    expect(allowed.headers['x-powered-by']).toBeUndefined();
    expect(allowed.headers['x-content-type-options']).toBe('nosniff');
    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(allowed.headers['cache-control']).toBe('public, max-age=300');

    const disallowed = await request(app)
      .get('/api/cities')
      .set('Origin', 'https://evil.example.com');
    expect(disallowed.headers['access-control-allow-origin']).toBeUndefined();

    const liveRes = await request(app).get('/api/vehicles').query({ city: 'chennai' });
    expect(liveRes.headers['cache-control']).toBe('no-store');
  });

  it('exposes /api/health/live and /api/health/ready and sanitizes DB errors when disconnected', async () => {
    const liveRes = await request(app).get('/api/health/live');
    expect(liveRes.status).toBe(200);
    expect(liveRes.body.data.status).toBe('alive');

    const readyRes = await request(app).get('/api/health/ready');
    expect(readyRes.status).toBe(200);
    expect(readyRes.body.data.status).toBe('ready');

    expect(app.get('trust proxy')).toBe(false);
    expect(parseTrustProxy('false')).toBe(false);
    expect(parseTrustProxy('0')).toBe(false);
    expect(parseTrustProxy('1')).toBe(1);
    expect(parseTrustProxy('loopback')).toBe('loopback');
    expect(parseTrustProxy('10.0.0.1, 10.0.0.2')).toEqual(['10.0.0.1', '10.0.0.2']);

    const spy = vi.spyOn(poolMod, 'checkDbHealth').mockResolvedValueOnce({
      connected: false,
      postgisVersion: null,
      error: 'FATAL: password authentication failed for user "ztransit" at 127.0.0.1:5432',
    });
    const spy2 = vi.spyOn(poolMod, 'checkDbHealth').mockResolvedValueOnce({
      connected: false,
      postgisVersion: null,
      error: 'connection refused 127.0.0.1:5432',
    });
    try {
      const degradedHealth = await getHealthStatus();
      expect(degradedHealth.status).toBe('degraded');
      expect(degradedHealth.database.error).toBe('Database connectivity check failed');
      expect(JSON.stringify(degradedHealth)).not.toContain('password');

      const unavailableReady = await getReadinessStatus();
      expect(unavailableReady.status).toBe('unavailable');
      expect(unavailableReady.database.error).toBe('Database connectivity check failed');
      expect(JSON.stringify(unavailableReady)).not.toContain('127.0.0.1');
    } finally {
      spy.mockRestore();
      spy2.mockRestore();
    }
  });
});
