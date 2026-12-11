import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';
import { pool } from '../../src/db/pool.js';

const runLiveExternal = process.env.RUN_LIVE_EXTERNAL_TESTS === 'true';
const app = createApp();

afterAll(async () => {
  await pool.end();
});

describe.runIf(runLiveExternal)(
  'Live External API Smoke Tests (Requires Outbound Network + RUN_LIVE_EXTERNAL_TESTS=true)',
  () => {
    it('GET /api/geocoding/reverse resolves coordinates via live Nominatim API', async () => {
      const revRes = await request(app).get(
        '/api/geocoding/reverse?city=chennai&lat=13.0418&lon=80.2341',
      );
      expect(revRes.status).toBe(200);
      expect(revRes.body.data.provider).toBe('nominatim');
      expect(revRes.body.data.label).toContain('Chennai');
    });

    it('GET /api/geocoding/search returns live Photon/Nominatim results alongside local stops', async () => {
      const searchRes = await request(app).get(
        '/api/geocoding/search?city=chennai&q=Marina%20Beach&mode=search&limit=3',
      );
      expect(searchRes.status).toBe(200);
      expect(
        searchRes.body.data.some(
          (p: { provider: string }) => p.provider === 'nominatim' || p.provider === 'photon',
        ),
      ).toBe(true);
    });
  },
);
