import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';

const app = createApp();

afterAll(async () => {
  await pool.end();
});

describe('Phase 3R: City Provenance & Freshness API Integration Tests', () => {
  it('returns Chennai provenance with honest unknown freshness when source_updated_at is unverified', async () => {
    const res = await request(app).get('/api/cities/chennai/provenance');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      city_id: 'chennai',
      city_name: 'Chennai',
      freshness_status: 'unknown',
      source_id: 'chennai-mtc-community-gtfs',
      dataset_version: 'mtc-gtfs-0.1',
      source_updated_at: null,
      service_start_date: '2024-05-01',
      service_end_date: '2030-05-01',
      live_tracking_available: false,
    });
    expect(res.body.data.file_sha256).toHaveLength(64);
    expect(res.body.data.passenger_notices).toContain('Scheduled timetable available.');
    expect(res.body.data.passenger_notices).toContain('Data update date not verified.');
    expect(res.body.data.passenger_notices).toContain('Live bus tracking is unavailable.');
    expect(res.body.data.passenger_notices).toContain('Some holiday service changes may not be reflected.');
    expect(res.body.data.diagnostics.missing_source_updated_at).toBe(true);
  });

  it('returns unavailable provenance for inactive cities like Madurai without fabricating metadata', async () => {
    const res = await request(app).get('/api/cities/madurai/provenance');
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({
      city_id: 'madurai',
      freshness_status: 'unavailable',
      source_id: null,
      dataset_version: null,
      source_updated_at: null,
      live_tracking_available: false,
    });
  });

  it('returns 404 for unknown city provenance lookup', async () => {
    const res = await request(app).get('/api/cities/unknowncity/provenance');
    expect(res.status).toBe(404);
  });
});
