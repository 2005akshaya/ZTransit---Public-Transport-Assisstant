import { checkDbHealth, dbQuery } from '../../db/pool.js';
import { env } from '../../config/env.js';

export async function getHealthStatus() {
  const db = await checkDbHealth();
  let stats: { routes: number; stops: number; trips: number; active_cities: number } | null = null;

  if (db.connected) {
    try {
      const res = await dbQuery<{
        routes: string;
        stops: string;
        trips: string;
        active_cities: string;
      }>(`
        SELECT
          (SELECT COUNT(*)::text FROM routes) AS routes,
          (SELECT COUNT(*)::text FROM stops) AS stops,
          (SELECT COUNT(*)::text FROM trips) AS trips,
          (SELECT COUNT(*)::text FROM cities WHERE is_active = TRUE) AS active_cities
      `);
      const row = res.rows[0];
      if (row) {
        stats = {
          routes: Number(row.routes),
          stops: Number(row.stops),
          trips: Number(row.trips),
          active_cities: Number(row.active_cities),
        };
      }
    } catch {
      stats = null;
    }
  }

  return {
    status: db.connected ? 'ok' : 'degraded',
    uptime_seconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    database: {
      connected: db.connected,
      postgis_version: db.postgisVersion,
      ...(db.error ? { error: db.error } : {}),
    },
    stats,
    capabilities: {
      ors_configured: Boolean(env.ORS_API_KEY),
      nominatim_url: env.NOMINATIM_BASE_URL,
      photon_url: env.PHOTON_BASE_URL,
      live_vehicle_tracking_chennai: false,
    },
  };
}
