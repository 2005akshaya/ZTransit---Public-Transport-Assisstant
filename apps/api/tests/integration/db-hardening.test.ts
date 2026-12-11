import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { dbQuery, pool } from '../../src/db/pool.js';

const app = createApp();

afterAll(async () => {
  await pool.end();
});

async function withRollback(fn: (client: import('pg').PoolClient) => Promise<void>) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await fn(client);
  } finally {
    await client.query('ROLLBACK');
    client.release();
  }
}

describe('Phase 2A: Database & Multi-City Architecture Hardening', () => {
  it('preserves all existing Chennai records and exposes 12 Tamil Nadu cities including Tiruppur and Dindigul', async () => {
    const counts = await dbQuery<{ routes: string; stops: string; trips: string }>(`
      SELECT
        (SELECT COUNT(*)::text FROM routes WHERE city_id = 'chennai') AS routes,
        (SELECT COUNT(*)::text FROM stops WHERE city_id = 'chennai') AS stops,
        (SELECT COUNT(*)::text FROM trips WHERE city_id = 'chennai') AS trips
    `);
    expect(Number(counts.rows[0].routes)).toBe(4611);
    expect(Number(counts.rows[0].stops)).toBe(5580);
    expect(Number(counts.rows[0].trips)).toBe(47047);

    const res = await request(app).get('/api/cities');
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBeGreaterThanOrEqual(12);

    const tiruppur = res.body.data.find((c: { city_id: string }) => c.city_id === 'tiruppur');
    const dindigul = res.body.data.find((c: { city_id: string }) => c.city_id === 'dindigul');
    expect(tiruppur).toBeTruthy();
    expect(tiruppur.district_name).toBe('Tiruppur');
    expect(tiruppur.state_code).toBe('TN');
    expect(tiruppur.is_active).toBe(false);
    expect(tiruppur.coverage_status).toBe('not_yet_supported');

    expect(dindigul).toBeTruthy();
    expect(dindigul.district_name).toBe('Dindigul');
    expect(dindigul.state_code).toBe('TN');
    expect(dindigul.is_active).toBe(false);
    expect(dindigul.coverage_status).toBe('not_yet_supported');
  });

  it('enforces city-specific route/stop isolation and blocks inactive cities on API endpoints', async () => {
    const chennaiRoutes = await request(app).get('/api/routes?city=chennai&q=21G');
    expect(chennaiRoutes.status).toBe(200);
    expect(chennaiRoutes.body.data.length).toBeGreaterThan(0);

    const tiruppurRoutes = await request(app).get('/api/routes?city=tiruppur&q=1');
    expect(tiruppurRoutes.status).toBe(404);

    const dindigulStops = await request(app).get('/api/stops?city=dindigul&q=bus');
    expect(dindigulStops.status).toBe(404);

    const tiruppurJourney = await request(app).get(
      '/api/journeys/search?city=tiruppur&originLat=11.1085&originLon=77.3411&destLat=11.115&destLon=77.35',
    );
    expect(tiruppurJourney.status).toBe(404);
  });

  it('supports multiple operators per city and isolates operators by city_id', async () => {
    await withRollback(async (client) => {
      await client.query(`
        INSERT INTO agencies (city_id, agency_id, agency_name, operator_code, primary_mode_id, provider_adapter)
        VALUES ('chennai', 'CMRL-TEST', 'Chennai Metro Rail Limited', 'CMRL', 1, 'static_gtfs')
      `);
      await client.query(`
        INSERT INTO routes (city_id, route_id, agency_id, route_short_name, route_long_name, route_type)
        VALUES ('chennai', 'BLUE-TEST', 'CMRL-TEST', 'BLUE', 'Wimco Nagar - Airport', 1)
      `);

      const ops = await client.query<{ agency_id: string }>(
        "SELECT agency_id FROM agencies WHERE city_id = 'chennai' ORDER BY agency_id",
      );
      expect(ops.rows.map((r) => r.agency_id)).toContain('CMRL-TEST');
      expect(ops.rows.length).toBeGreaterThanOrEqual(2);

      // Operator from chennai cannot be referenced by tiruppur routes
      await expect(
        client.query(`
          INSERT INTO routes (city_id, route_id, agency_id, route_short_name, route_long_name, route_type)
          VALUES ('tiruppur', 'BAD-CROSS-OP', 'CMRL-TEST', 'X1', 'Cross City Op', 1)
        `),
      ).rejects.toThrow();
    });
  });

  it('enforces foreign key constraints across cities, agencies, routes, stops, trips, and modes', async () => {
    await withRollback(async (client) => {
      await expect(
        client.query(`
          INSERT INTO stops (city_id, stop_id, stop_name, stop_lat, stop_lon)
          VALUES ('nonexistent-city', 'S1', 'Ghost Stop', 13.0, 80.2)
        `),
      ).rejects.toThrow();

      await expect(
        client.query(`
          INSERT INTO routes (city_id, route_id, agency_id, route_short_name, route_long_name, route_type)
          VALUES ('chennai', 'BAD-MODE', '69', '999', 'Invalid Mode', 99)
        `),
      ).rejects.toThrow();

      await expect(
        client.query(`
          INSERT INTO trips (city_id, trip_id, route_id, service_id, direction_id)
          VALUES ('chennai', 'BAD-TRIP', 'NONEXISTENT-ROUTE', 'WEEKDAY', 0)
        `),
      ).rejects.toThrow();

      await expect(
        client.query(`
          INSERT INTO service_alerts (city_id, agency_id, header_text, active_from)
          VALUES ('chennai', 'NONEXISTENT-AGENCY', 'Test Alert', NOW())
        `),
      ).rejects.toThrow();
    });
  });

  it('prevents duplicate city names, invalid city_id formats, non-TN states, and invalid coverage statuses', async () => {
    // All 7 canonical coverage statuses are accepted
    await withRollback(async (client) => {
      const canonical = [
        'fully_supported',
        'route_data_available',
        'schedule_data_available',
        'partial_data_available',
        'live_tracking_available',
        'integration_pending',
        'not_yet_supported',
      ];
      for (const status of canonical) {
        await client.query(`UPDATE cities SET coverage_status = $1, is_active = FALSE WHERE city_id = 'tiruppur'`, [
          status,
        ]);
      }
    });

    // Invalid city_id format (uppercase / underscore)
    await withRollback(async (client) => {
      await expect(
        client.query(`
          INSERT INTO cities (
            city_id, name, district_name, state_code, state_name, center_lat, center_lon,
            bbox_min_lat, bbox_min_lon, bbox_max_lat, bbox_max_lon, attribution_text
          ) VALUES (
            'Bad_City', 'Bad City', 'Bad', 'TN', 'Tamil Nadu', 11.0, 77.0,
            10.9, 76.9, 11.1, 77.1, 'Test'
          )
        `),
      ).rejects.toThrow();
    });

    // Duplicate city name in TN (case-insensitive)
    await withRollback(async (client) => {
      await expect(
        client.query(`
          INSERT INTO cities (
            city_id, name, district_name, state_code, state_name, center_lat, center_lon,
            bbox_min_lat, bbox_min_lon, bbox_max_lat, bbox_max_lon, attribution_text
          ) VALUES (
            'chennai-dup', 'chennai', 'Chennai', 'TN', 'Tamil Nadu', 13.08, 80.27,
            12.5, 79.7, 13.6, 80.45, 'Test'
          )
        `),
      ).rejects.toThrow();
    });

    // Non-Tamil-Nadu state rejected
    await withRollback(async (client) => {
      await expect(
        client.query(`
          INSERT INTO cities (
            city_id, name, district_name, state_code, state_name, center_lat, center_lon,
            bbox_min_lat, bbox_min_lon, bbox_max_lat, bbox_max_lon, attribution_text
          ) VALUES (
            'bengaluru', 'Bengaluru', 'Bengaluru', 'KA', 'Karnataka', 12.97, 77.59,
            12.7, 77.3, 13.3, 77.9, 'Test'
          )
        `),
      ).rejects.toThrow();
    });

    // Invalid coverage_status rejected
    await withRollback(async (client) => {
      await expect(
        client.query(`UPDATE cities SET coverage_status = 'invalid_status' WHERE city_id = 'chennai'`),
      ).rejects.toThrow();
    });

    // Unsupported status cannot be marked is_active = TRUE
    await withRollback(async (client) => {
      await expect(
        client.query(`UPDATE cities SET is_active = TRUE WHERE city_id = 'tiruppur'`),
      ).rejects.toThrow();
    });
  });

  it('verifies all spatial GIST indexes are present', async () => {
    const res = await dbQuery<{ indexname: string }>(`
      SELECT indexname
      FROM pg_indexes
      WHERE schemaname = 'public' AND indexdef ILIKE '%USING gist%'
    `);
    const names = res.rows.map((r) => r.indexname);
    expect(names).toContain('idx_stops_geom_gist');
    expect(names).toContain('idx_shapes_geom_gist');
    expect(names).toContain('idx_vehicle_positions_geom_gist');
    expect(names).toContain('idx_route_patterns_fallback_geom_gist');
  });
});
