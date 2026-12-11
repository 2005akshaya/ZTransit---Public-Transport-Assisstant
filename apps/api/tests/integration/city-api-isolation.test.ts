import request from 'supertest';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import * as poolModule from '../../src/db/pool.js';
import { clearCityMetadataCache } from '../../src/common/responseMeta.js';
import { registerOperatorAdapter } from '../../src/modules/integrations/operators/operatorAdapter.js';
import { getLiveVehiclesForRoute } from '../../src/modules/tracking/tracking.service.js';

const app = createApp();

afterEach(() => {
  vi.restoreAllMocks();
  clearCityMetadataCache();
});

afterAll(async () => {
  await poolModule.pool.end();
});

describe('Phase 2B: City API & Operator Isolation Validation', () => {
  it('verifies Chennai route and stop lookup with city-scoped metadata', async () => {
    const routesRes = await request(app).get('/api/routes?city=chennai&q=21G&limit=5');
    expect(routesRes.status).toBe(200);
    expect(routesRes.body.meta.city).toBe('chennai');
    expect(routesRes.body.data.length).toBeGreaterThan(0);
    expect(routesRes.body.data[0].provenance).toBe('scheduled');

    const stopsRes = await request(app).get('/api/stops?city=chennai&q=Periyamedu&limit=5');
    expect(stopsRes.status).toBe(200);
    expect(stopsRes.body.meta.city).toBe('chennai');
    expect(stopsRes.body.data.length).toBeGreaterThan(0);
  });

  it('returns honest pending coverage and zero fabricated records for Coimbatore and Madurai', async () => {
    const cbeRes = await request(app).get('/api/cities/coimbatore');
    expect(cbeRes.status).toBe(200);
    expect(cbeRes.body.data.city_id).toBe('coimbatore');
    expect(cbeRes.body.data.is_active).toBe(false);
    expect(cbeRes.body.data.coverage_status).toBe('integration_pending');
    expect(cbeRes.body.data.route_count).toBe(0);
    expect(cbeRes.body.data.stop_count).toBe(0);

    const cbeOps = await request(app).get('/api/cities/coimbatore/operators');
    expect(cbeOps.status).toBe(200);
    expect(cbeOps.body.data).toEqual([]);

    const mduRes = await request(app).get('/api/cities/madurai');
    expect(mduRes.status).toBe(200);
    expect(mduRes.body.data.city_id).toBe('madurai');
    expect(mduRes.body.data.is_active).toBe(false);
    expect(mduRes.body.data.coverage_status).toBe('integration_pending');
    expect(mduRes.body.data.route_count).toBe(0);
    expect(mduRes.body.data.stop_count).toBe(0);
  });

  it('returns 404 for unknown cities and 400 for invalid city query/path parameters', async () => {
    const unknownCatalog = await request(app).get('/api/cities/nonexistent-tn-city');
    expect(unknownCatalog.status).toBe(404);
    expect(unknownCatalog.body.error.code).toBe('NOT_FOUND');

    const invalidId = await request(app).get('/api/cities/bad_city!');
    expect(invalidId.status).toBe(400);
    expect(invalidId.body.error.code).toBe('VALIDATION_ERROR');

    const invalidLimit = await request(app).get('/api/cities?limit=999');
    expect(invalidLimit.status).toBe(400);
    expect(invalidLimit.body.error.code).toBe('VALIDATION_ERROR');

    const unknownRoutes = await request(app).get('/api/routes?city=unknown-city&q=1');
    expect(unknownRoutes.status).toBe(404);
  });

  it('supports pagination and filtering on GET /api/cities without marking inactive cities active', async () => {
    const paged = await request(app).get('/api/cities?limit=5&offset=0');
    expect(paged.status).toBe(200);
    expect(paged.body.pagination.limit).toBe(5);
    expect(paged.body.pagination.total).toBeGreaterThanOrEqual(12);
    expect(paged.body.data).toHaveLength(5);

    const activeOnly = await request(app).get('/api/cities?activeOnly=true');
    expect(activeOnly.status).toBe(200);
    expect(activeOnly.body.data.every((c: { is_active: boolean }) => c.is_active)).toBe(true);
    expect(activeOnly.body.data.some((c: { city_id: string }) => c.city_id === 'coimbatore')).toBe(false);

    const searchMadurai = await request(app).get('/api/cities?q=Madurai');
    expect(searchMadurai.status).toBe(200);
    expect(searchMadurai.body.data).toHaveLength(1);
    expect(searchMadurai.body.data[0].city_id).toBe('madurai');
  });

  it('blocks inactive city access on transit endpoints and prevents cross-city data leakage', async () => {
    const [cbeRoutes, mduStops, cbeSched, mduVehicles, crossCityJourney] = await Promise.all([
      request(app).get('/api/routes?city=coimbatore&q=21G'),
      request(app).get('/api/stops?city=madurai&q=Periyamedu'),
      request(app).get('/api/schedules/11271?city=coimbatore'),
      request(app).get('/api/vehicles?city=madurai'),
      request(app).get(
        '/api/journeys/search?city=chennai&originLat=9.9252&originLon=78.1198&destLat=13.0418&destLon=80.2341',
      ),
    ]);

    expect(cbeRoutes.status).toBe(404);
    expect(mduStops.status).toBe(404);
    expect(cbeSched.status).toBe(404);
    expect(mduVehicles.status).toBe(404);
    expect(crossCityJourney.status).toBe(400);
  });

  it('supports operator filtering within a city and isolates multiple operators', async () => {
    const opsRes = await request(app).get('/api/cities/chennai/operators');
    expect(opsRes.status).toBe(200);
    expect(opsRes.body.data.length).toBeGreaterThanOrEqual(1);

    const agencyId = opsRes.body.data[0].agency_id;
    const validOpRoutes = await request(app).get(
      `/api/routes?city=chennai&agencyId=${encodeURIComponent(agencyId)}&limit=5`,
    );
    expect(validOpRoutes.status).toBe(200);
    expect(validOpRoutes.body.data.length).toBeGreaterThan(0);

    const otherOpRoutes = await request(app).get(
      '/api/routes?city=chennai&agencyId=NONEXISTENT_OP&limit=5',
    );
    expect(otherOpRoutes.status).toBe(200);
    expect(otherOpRoutes.body.data).toEqual([]);
  });

  it('isolates one failing operator provider from other operators and other cities', async () => {
    registerOperatorAdapter({
      adapterKey: 'failing_test_adapter',
      async fetchLiveVehicles() {
        throw new Error('Simulated upstream provider outage');
      },
    });
    registerOperatorAdapter({
      adapterKey: 'healthy_test_adapter',
      async fetchLiveVehicles(ctx) {
        return {
          liveAvailable: true,
          provenance: 'live',
          vehicles: [
            {
              vehicle_id: `${ctx.agencyId}-V1`,
              route_id: 'R1',
              trip_id: 'T1',
              latitude: 13.0827,
              longitude: 80.2707,
              bearing: 90,
              speed_mps: 8,
              observed_at: new Date().toISOString(),
              telemetry_age_seconds: 5,
              freshness: 'live',
            },
          ],
        };
      },
    });

    vi.spyOn(poolModule, 'dbQuery').mockImplementation(async (sql: string) => {
      if (sql.includes('FROM cities c')) {
        return {
          rows: [
            {
              city_id: 'chennai',
              name: 'Chennai',
              state_code: 'TN',
              state_name: 'Tamil Nadu',
              timezone: 'Asia/Kolkata',
              center_lat: 13.0827,
              center_lon: 80.2707,
              bbox_min_lat: 12.5,
              bbox_min_lon: 79.7,
              bbox_max_lat: 13.6,
              bbox_max_lon: 80.45,
              supports_live_tracking: true,
              attribution_text: 'Test',
              dataset_version: 'v1',
              last_verified_at: new Date(),
            },
          ],
          rowCount: 1,
          command: 'SELECT',
          oid: 0,
          fields: [],
        };
      }
      return {
        rows: [
          {
            agency_id: 'FAIL_OP',
            agency_name: 'Failing Operator',
            operator_code: 'FAIL',
            provider_adapter: 'failing_test_adapter',
            supports_live_tracking: true,
            gtfs_rt_vehicle_url: null,
            operator_config: {},
          },
          {
            agency_id: 'OK_OP',
            agency_name: 'Healthy Operator',
            operator_code: 'OK',
            provider_adapter: 'healthy_test_adapter',
            supports_live_tracking: true,
            gtfs_rt_vehicle_url: null,
            operator_config: {},
          },
        ],
        rowCount: 2,
        command: 'SELECT',
        oid: 0,
        fields: [],
      };
    });

    const result = await getLiveVehiclesForRoute('chennai');
    expect(result.statusCode).toBe(200);
    expect(result.payload.live_available).toBe(true);
    expect(result.payload.provenance).toBe('live');
    expect(result.payload.vehicles).toHaveLength(1);
    expect(result.payload.vehicles[0].vehicle_id).toBe('OK_OP-V1');
  });
});
