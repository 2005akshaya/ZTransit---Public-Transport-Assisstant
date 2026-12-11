import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../../src/app.js';

const app = createApp();

describe('Phase 3L: Chennai MTC End-to-End Passenger Experience Validation', () => {

  it('Workflow 1: City selection exposes 12 TN cities with Chennai active and inactive cities clearly distinguished', async () => {
    const res = await request(app).get('/api/cities');
    expect(res.status).toBe(200);
    expect(res.body.data.length).toBe(12);

    const chennai = res.body.data.find((c: { city_id: string }) => c.city_id === 'chennai');
    expect(chennai).toBeDefined();
    expect(chennai.is_active).toBe(true);
    expect(chennai.coverage_status).toBe('schedule_data_available');

    const madurai = res.body.data.find((c: { city_id: string }) => c.city_id === 'madurai');
    expect(madurai).toBeDefined();
    expect(madurai.is_active).toBe(false);
    expect(madurai.coverage_status).not.toBe('fully_supported');
  });

  it('Workflow 2 & 3: Scheduled routes and zero-trip discovery-only routes report accurate Phase 3K availability', async () => {
    // Scheduled route (29A / 18751)
    const schedSearch = await request(app).get('/api/routes?city=chennai&q=29A&limit=10');
    expect(schedSearch.status).toBe(200);
    const r29a = schedSearch.body.data.find((r: { route_id: string }) => r.route_id === '18751');
    expect(r29a).toBeDefined();
    expect(r29a.provenance).toBe('scheduled');
    expect(r29a.availability).toEqual({
      route_discovery: true,
      schedule_data: true,
      journey_planning: true,
    });

    // Zero-trip discovery-only route (23C / 10214)
    const zeroSearch = await request(app).get('/api/routes?city=chennai&q=23C&limit=20');
    expect(zeroSearch.status).toBe(200);
    const r10214 = zeroSearch.body.data.find((r: { route_id: string }) => r.route_id === '10214');
    expect(r10214).toBeDefined();
    expect(r10214.availability).toEqual({
      route_discovery: true,
      schedule_data: false,
      journey_planning: false,
    });

    const zeroDetail = await request(app).get('/api/routes/10214?city=chennai');
    expect(zeroDetail.status).toBe(200);
    expect(zeroDetail.body.data.patterns).toEqual([]);
    expect(zeroDetail.body.data.availability).toEqual({
      route_discovery: true,
      schedule_data: false,
      journey_planning: false,
    });

    const zeroDeps = await request(app).get('/api/schedules/route/10214?city=chennai&date=2026-12-12');
    expect(zeroDeps.status).toBe(200);
    expect(zeroDeps.body.data.departures).toEqual([]);
  });

  it('Workflow 4: Stop search and nearby spatial lookup return verified MTC stops', async () => {
    const searchRes = await request(app).get('/api/stops?city=chennai&q=Adyar&limit=5');
    expect(searchRes.status).toBe(200);
    expect(searchRes.body.data.length).toBeGreaterThan(0);
    const stop = searchRes.body.data[0];
    expect(stop.stop_id).toBeTruthy();
    expect(typeof stop.stop_lat).toBe('number');
    expect(typeof stop.stop_lon).toBe('number');

    const nearbyRes = await request(app).get('/api/stops/nearby?city=chennai&lat=13.0827&lon=80.2707&radius=500&limit=5');
    expect(nearbyRes.status).toBe(200);
    expect(nearbyRes.body.data.length).toBeGreaterThan(0);
  });

  it('Workflow 5 & 8: Route details return directional patterns with honest missing-shape LineString fallback', async () => {
    const detailRes = await request(app).get('/api/routes/18751?city=chennai');
    expect(detailRes.status).toBe(200);
    const pattern = detailRes.body.data.patterns[0];
    expect(pattern.stops.length).toBeGreaterThan(5);
    expect(pattern.has_shape_geometry).toBe(false);
    expect(pattern.geometry?.type).toBe('LineString');
    expect(pattern.geometry?.coordinates.length).toBe(pattern.stops.length);
  });

  it('Workflow 6: Departures and trip schedules return monotonic times and only valid active calendars', async () => {
    const depsRes = await request(app).get('/api/schedules/route/18751?city=chennai&date=2026-12-12&fromHour=6');
    expect(depsRes.status).toBe(200);
    expect(depsRes.body.data.departures.length).toBeGreaterThan(0);
    const firstTripId = depsRes.body.data.departures[0].trip_id;

    const tripRes = await request(app).get(`/api/schedules/${encodeURIComponent(firstTripId)}?city=chennai`);
    expect(tripRes.status).toBe(200);
    expect(['Regular', 'HSC', 'Hybrid', 'Weekend']).toContain(tripRes.body.data.service_id);
    const stopTimes = tripRes.body.data.stop_times;
    expect(stopTimes.length).toBeGreaterThan(5);
    for (let i = 1; i < stopTimes.length; i++) {
      expect(stopTimes[i].stop_sequence).toBeGreaterThan(stopTimes[i - 1].stop_sequence);
    }
  });

  it('Workflow 7: Journey planning computes real Chennai bus routes and transfer itineraries without fabricated fares', async () => {
    const res = await request(app).get(
      '/api/journeys/search?city=chennai&originLat=13.0827&originLon=80.2707&destLat=13.0418&destLon=80.2341&date=2026-12-12&departTime=08:00&maxTransfers=2',
    );
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('ok');
    expect(res.body.data.itineraries.length).toBeGreaterThan(0);

    for (const itin of res.body.data.itineraries) {
      expect(itin.fare.available).toBe(false);
      expect(itin.total_duration_seconds).toBeGreaterThan(0);
      const walkLegs = itin.legs.filter((l: { mode: string }) => l.mode === 'WALK');
      for (const w of walkLegs) {
        expect(w.distance_meters).toBeGreaterThan(0);
        expect(w.duration_seconds).toBeGreaterThanOrEqual(30);
      }
      const busLegs = itin.legs.filter((l: { mode: string }) => l.mode === 'BUS');
      for (const leg of busLegs) {
        expect(leg.provenance).toBe('scheduled');
        expect(leg.from_stop?.stop_name).toBeTruthy();
        expect(leg.to_stop?.stop_name).toBeTruthy();
      }
    }
  }, 60000);

  it('Workflow 9: Live vehicle tracking honestly reports unavailable feed with empty vehicles', async () => {
    const listRes = await request(app).get('/api/vehicles?city=chennai');
    expect(listRes.status).toBe(200);
    expect(listRes.body.data.live_available).toBe(false);
    expect(listRes.body.data.provenance).toBe('unavailable');
    expect(listRes.body.data.vehicles).toEqual([]);

    const vehRes = await request(app).get('/api/vehicles/BUS-101/location?city=chennai');
    expect(vehRes.status).toBe(501);
    expect(vehRes.body.error?.code || vehRes.body.data?.provenance).toBeTruthy();
  });

  it('Workflow 10: Invalid searches, unknown IDs, and inactive-city queries return structured errors or empty states', async () => {
    const emptyRouteSearch = await request(app).get('/api/routes?city=chennai&q=ZZZNONEXISTENT999');
    expect(emptyRouteSearch.status).toBe(200);
    expect(emptyRouteSearch.body.data).toEqual([]);

    const unknownRoute = await request(app).get('/api/routes/NONEXISTENT_ROUTE_999?city=chennai');
    expect(unknownRoute.status).toBe(404);
    expect(unknownRoute.body.error.code).toBe('NOT_FOUND');

    const badCoords = await request(app).get('/api/journeys/search?city=chennai&originLat=abc&originLon=80.2');
    expect(badCoords.status).toBe(400);
    expect(badCoords.body.error.code).toBe('VALIDATION_ERROR');

    const inactiveCityRoutes = await request(app).get('/api/routes?city=madurai&q=1');
    expect(inactiveCityRoutes.status).toBe(404);
  });

  it('Phase 3Q: enforces exact service-calendar boundary dates without timezone shift and handles identical origin/destination', async () => {
    const beforeStart = await request(app).get('/api/journeys/search').query({
      city: 'chennai',
      originLat: 13.0827,
      originLon: 80.2707,
      destLat: 13.0418,
      destLon: 80.2341,
      date: '2024-04-30',
      departTime: '08:00',
    });
    expect(beforeStart.status).toBe(200);
    expect(beforeStart.body.data.itineraries).toHaveLength(0);

    const onStart = await request(app).get('/api/journeys/search').query({
      city: 'chennai',
      originLat: 13.0827,
      originLon: 80.2707,
      destLat: 13.0418,
      destLon: 80.2341,
      date: '2024-05-01',
      departTime: '08:00',
    });
    expect(onStart.status).toBe(200);
    expect(onStart.body.data.itineraries.length).toBeGreaterThan(0);

    const onEnd = await request(app).get('/api/journeys/search').query({
      city: 'chennai',
      originLat: 13.0827,
      originLon: 80.2707,
      destLat: 13.0418,
      destLon: 80.2341,
      date: '2030-05-01',
      departTime: '08:00',
    });
    expect(onEnd.status).toBe(200);
    expect(onEnd.body.data.itineraries.length).toBeGreaterThan(0);

    const afterEnd = await request(app).get('/api/journeys/search').query({
      city: 'chennai',
      originLat: 13.0827,
      originLon: 80.2707,
      destLat: 13.0418,
      destLon: 80.2341,
      date: '2030-05-02',
      departTime: '08:00',
    });
    expect(afterEnd.status).toBe(200);
    expect(afterEnd.body.data.itineraries).toHaveLength(0);

    const sameSpot = await request(app).get('/api/journeys/search').query({
      city: 'chennai',
      originLat: 13.0827,
      originLon: 80.2707,
      destLat: 13.0827,
      destLon: 80.2707,
      date: '2026-12-14',
    });
    expect(sameSpot.status).toBe(200);
    expect(sameSpot.body.data.itineraries[0]).toMatchObject({
      id: 'walk_direct',
      total_walk_meters: 0,
      total_duration_seconds: 0,
      legs: [],
    });
  });
});
