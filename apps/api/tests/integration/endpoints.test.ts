import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { checkDbHealth, dbQuery, pool } from '../../src/db/pool.js';
import { getTimetableSnapshot } from '../../src/modules/journey/timetableStore.js';

const app = createApp();
let dbReady = false;
let hasChennaiData = false;

beforeAll(async () => {
  const health = await checkDbHealth();
  dbReady = health.connected;
  if (dbReady) {
    const res = await dbQuery<{ cnt: string }>(
      "SELECT COUNT(*)::text AS cnt FROM routes WHERE city_id = 'chennai'",
    );
    hasChennaiData = Number(res.rows[0]?.cnt ?? 0) > 0;
    if (hasChennaiData) {
      await getTimetableSnapshot('chennai');
    }
  }
});

afterAll(async () => {
  await pool.end();
});

describe('ZTransit REST API Integration Tests (Live PostgreSQL + PostGIS + Chennai GTFS)', () => {
  it('connects to PostgreSQL/PostGIS with loaded Chennai GTFS data', () => {
    expect(dbReady).toBe(true);
    expect(hasChennaiData).toBe(true);
  });

  it('GET /api/health reports healthy PostGIS connection and Chennai counts', async () => {
    const res = await request(app).get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.database.connected).toBe(true);
    expect(res.body.data.database.postgis_version).toBeTruthy();
    expect(res.body.data.stats.routes).toBe(4611);
    expect(res.body.data.stats.stops).toBe(5580);
    expect(res.body.data.capabilities.live_vehicle_tracking_chennai).toBe(false);
  });

  it('GET /api/routes returns matching Chennai bus routes from PostgreSQL', async () => {
    const res = await request(app).get('/api/routes?q=21G&limit=10');
    expect(res.status).toBe(200);
    expect(res.body.meta.city).toBe('chennai');
    expect(res.body.meta.live_tracking_available).toBe(false);
    expect(res.body.pagination.total).toBeGreaterThan(0);
    expect(res.body.data[0].provenance).toBe('scheduled');
    expect(res.body.data[0].availability.route_discovery).toBe(true);
    expect(
      res.body.data.some(
        (r: { availability?: { schedule_data: boolean; journey_planning: boolean } }) =>
          r.availability?.schedule_data && r.availability?.journey_planning,
      ),
    ).toBe(true);
    expect(res.body.data[0].route_short_name).toMatch(/21G/i);
  });

  it('GET /api/routes/:id returns ordered directional patterns and 404 for unknown ID', async () => {
    const ok = await request(app).get('/api/routes/18751');
    expect(ok.status).toBe(200);
    expect(ok.body.data.route_short_name).toBe('29A');
    expect(ok.body.data.availability).toEqual({
      route_discovery: true,
      schedule_data: true,
      journey_planning: true,
    });
    expect(ok.body.data.patterns.length).toBeGreaterThan(0);
    expect(ok.body.data.patterns[0].stops.length).toBeGreaterThan(5);

    // Zero-trip route (10214 / 23C): discoverable without schedule availability or fabricated departures
    const zeroSearch = await request(app).get('/api/routes?q=23C&limit=20');
    expect(zeroSearch.status).toBe(200);
    const zeroItem = zeroSearch.body.data.find((r: { route_id: string }) => r.route_id === '10214');
    expect(zeroItem).toBeDefined();
    expect(zeroItem.provenance).toBe('scheduled');
    expect(zeroItem.availability).toEqual({
      route_discovery: true,
      schedule_data: false,
      journey_planning: false,
    });

    const zeroDetail = await request(app).get('/api/routes/10214');
    expect(zeroDetail.status).toBe(200);
    expect(zeroDetail.body.data.patterns).toEqual([]);
    expect(zeroDetail.body.data.availability).toEqual({
      route_discovery: true,
      schedule_data: false,
      journey_planning: false,
    });

    const zeroDeps = await request(app).get('/api/schedules/route/10214?date=2026-12-12');
    expect(zeroDeps.status).toBe(200);
    expect(zeroDeps.body.data.departures ?? zeroDeps.body.data).toEqual([]);

    const missing = await request(app).get('/api/routes/nonexistent-route-999');
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('NOT_FOUND');
  });

  it('GET /api/stops and GET /api/stops/nearby use PostGIS spatial queries', async () => {
    const listRes = await request(app).get('/api/stops?q=Periyamedu&limit=5');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.length).toBeGreaterThan(0);

    const nearbyRes = await request(app).get(
      '/api/stops/nearby?lat=13.0827&lon=80.2707&radius=600&limit=10',
    );
    expect(nearbyRes.status).toBe(200);
    expect(nearbyRes.body.data.length).toBeGreaterThan(0);
    expect(nearbyRes.body.data[0].distance_meters).toBeLessThanOrEqual(600);
    expect(Array.isArray(nearbyRes.body.data[0].serving_routes)).toBe(true);
  });

  it('GET /api/schedules/:tripId and /route/:routeId return real timetables', async () => {
    const tripRes = await request(app).get('/api/schedules/11271');
    expect(tripRes.status).toBe(200);
    expect(tripRes.body.data.provenance).toBe('scheduled');
    expect(tripRes.body.data.stop_times.length).toBeGreaterThan(10);
    expect(tripRes.body.data.calendar).toBeTruthy();

    const routeDeps = await request(app).get('/api/schedules/route/18751?date=2026-12-11&fromHour=6');
    expect(routeDeps.status).toBe(200);
    expect(routeDeps.body.data.departures.length).toBeGreaterThan(0);

    const missing = await request(app).get('/api/schedules/missing-trip-999');
    expect(missing.status).toBe(404);
  });

  it('GET /api/journeys/search computes Chennai bus itineraries, ranking modes, arriveTime, and text resolution', async () => {
    const walkOnly = await request(app).get(
      '/api/journeys/search?originLat=13.0827&originLon=80.2707&destLat=13.0835&destLon=80.2712',
    );
    expect(walkOnly.status).toBe(200);
    expect(walkOnly.body.data.itineraries[0].id).toBe('walk_direct');
    expect(walkOnly.body.data.itineraries[0].legs[0].mode).toBe('WALK');

    // Chennai Central -> T. Nagar (departTime + sortBy=fewest_transfers)
    const busPlan = await request(app).get(
      '/api/journeys/search?originLat=13.0827&originLon=80.2707&destLat=13.0418&destLon=80.2341&date=2026-12-11&departTime=08:00&sortBy=fewest_transfers',
    );
    expect(busPlan.status).toBe(200);
    expect(busPlan.body.data.status).toBe('ok');
    expect(busPlan.body.data.itineraries.length).toBeGreaterThan(0);
    const first = busPlan.body.data.itineraries[0];
    expect(first.provenance).toBe('scheduled');
    expect(first.ranking.sort_by).toBe('fewest_transfers');
    expect(first.fare).toBeTruthy();
    expect(first.fare.available).toBe(false);
    const firstBusLeg = first.legs.find((l: { mode: string }) => l.mode === 'BUS');
    expect(firstBusLeg).toBeTruthy();
    expect(firstBusLeg.agency_name).toBeTruthy();

    // Cross-city coordinates must be rejected (Madurai coords in Chennai search)
    const crossCity = await request(app).get(
      '/api/journeys/search?city=chennai&originLat=9.9252&originLon=78.1198&destLat=13.0418&destLon=80.2341',
    );
    expect(crossCity.status).toBe(400);

    // Integration-pending city must not fabricate journeys
    const pendingCity = await request(app).get(
      '/api/journeys/search?city=coimbatore&originLat=11.0168&originLon=76.9558&destLat=11.0000&destLon=76.9700',
    );
    expect(pendingCity.status).toBe(404);

    // Arrival-time preference (arriveTime=09:30)
    const arrivePlan = await request(app).get(
      '/api/journeys/search?originLat=13.0827&originLon=80.2707&destLat=13.0418&destLon=80.2341&date=2026-12-11&arriveTime=09:30&sortBy=fastest',
    );
    expect(arrivePlan.status).toBe(200);
    expect(arrivePlan.body.data.itineraries.length).toBeGreaterThan(0);
    expect(arrivePlan.body.data.itineraries[0].arrival_time <= '09:30:00').toBe(true);

    // Text location resolution via local stops / OSM
    const textPlan = await request(app).get(
      '/api/journeys/search?originQuery=Periyamedu&destQuery=Adyar&date=2026-12-11&departTime=08:00',
    );
    expect(textPlan.status).toBe(200);
    expect(textPlan.body.data.origin.label).toBeTruthy();
    expect(textPlan.body.data.destination.label).toBeTruthy();
  });

  it('GET /api/directions/walk returns valid GeoJSON walk geometry & provenance', async () => {
    const res = await request(app).get(
      '/api/directions/walk?fromLat=13.0827&fromLon=80.2707&toLat=13.0500&toLon=80.2824',
    );
    expect(res.status).toBe(200);
    expect(res.body.data.provenance).toBe('estimated');
    expect(res.body.data.distance_meters).toBeGreaterThan(3000);
    expect(res.body.data.geometry.type).toBe('LineString');
  });

  it('GET /api/vehicles and /api/vehicles/:id/location honestly return unavailable for Chennai', async () => {
    const listRes = await request(app).get('/api/vehicles?city=chennai');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.live_available).toBe(false);
    expect(listRes.body.data.provenance).toBe('unavailable');
    expect(listRes.body.data.vehicles).toEqual([]);

    const res = await request(app).get('/api/vehicles/MTC-101/location?city=chennai');
    expect(res.status).toBe(501);
    expect(res.body.data.live_available).toBe(false);
    expect(res.body.data.provenance).toBe('unavailable');
  });

  it('GET /api/geocoding/search resolves verified local stops offline without external network', async () => {
    const searchRes = await request(app).get('/api/geocoding/search?city=chennai&q=Adyar&limit=3');
    expect(searchRes.status).toBe(200);
    expect(Array.isArray(searchRes.body.data)).toBe(true);
    expect(searchRes.body.data.length).toBeGreaterThan(0);
    expect(searchRes.body.data.some((p: { provider: string }) => p.provider === 'local_stop')).toBe(
      true,
    );
  });

  it('GET /api/cities exposes Tamil Nadu city config, hubs, operators, and isolates unknown cities', async () => {
    const citiesRes = await request(app).get('/api/cities');
    expect(citiesRes.status).toBe(200);
    expect(citiesRes.body.meta.state_code).toBe('TN');
    expect(Array.isArray(citiesRes.body.data)).toBe(true);
    const chennai = citiesRes.body.data.find((c: { city_id: string }) => c.city_id === 'chennai');
    expect(chennai).toBeTruthy();
    expect(chennai.state_code).toBe('TN');
    expect(chennai.hubs.length).toBeGreaterThanOrEqual(5);
    expect(chennai.operators.length).toBeGreaterThanOrEqual(1);

    const opsRes = await request(app).get('/api/cities/chennai/operators');
    expect(opsRes.status).toBe(200);
    expect(opsRes.body.data.length).toBeGreaterThanOrEqual(1);

    // Unsupported or non-Tamil-Nadu city must return 404 and never leak Chennai data
    const unknownRoutes = await request(app).get('/api/routes?city=mumbai&q=21G');
    expect(unknownRoutes.status).toBe(404);
    expect(unknownRoutes.body.error.code).toBe('NOT_FOUND');

    const unknownCity = await request(app).get('/api/cities/bengaluru');
    expect(unknownCity.status).toBe(404);
  });
});
