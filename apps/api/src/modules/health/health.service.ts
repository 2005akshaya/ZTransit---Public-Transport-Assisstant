import { checkDbHealth, dbQuery } from '../../db/pool.js';
import { env } from '../../config/env.js';
import { logger } from '../../common/logger.js';

export async function getReadinessStatus() {
  const db = await checkDbHealth();
  if (!db.connected && db.error) {
    logger.error({ dbError: db.error }, 'Database readiness check failed');
  }
  return {
    status: db.connected ? 'ready' : 'unavailable',
    database: {
      connected: db.connected,
      postgis_version: db.postgisVersion,
      ...(!db.connected ? { error: 'Database connectivity check failed' } : {}),
    },
    timestamp: new Date().toISOString(),
  };
}

export async function getHealthStatus() {
  const db = await checkDbHealth();
  let stats: { routes: number; stops: number; trips: number; active_cities: number } | null = null;
  let liveTrackingByCity: Record<string, boolean> = {};

  if (db.connected) {
    try {
      const [countsRes, citiesRes] = await Promise.all([
        dbQuery<{
          routes: string;
          stops: string;
          trips: string;
          active_cities: string;
        }>(`
          SELECT
            (SELECT COUNT(*)::text FROM routes) AS routes,
            (SELECT COUNT(*)::text FROM stops) AS stops,
            (SELECT COUNT(*)::text FROM trips) AS trips,
            (SELECT COUNT(*)::text FROM cities WHERE is_active = TRUE AND state_code = 'TN') AS active_cities
        `),
        dbQuery<{ city_id: string; supports_live_tracking: boolean }>(`
          SELECT city_id, supports_live_tracking
          FROM cities
          WHERE is_active = TRUE AND state_code = 'TN'
        `),
      ]);
      const row = countsRes.rows[0];
      if (row) {
        stats = {
          routes: Number(row.routes),
          stops: Number(row.stops),
          trips: Number(row.trips),
          active_cities: Number(row.active_cities),
        };
      }
      liveTrackingByCity = Object.fromEntries(
        citiesRes.rows.map((c) => [c.city_id, c.supports_live_tracking]),
      );
    } catch {
      stats = null;
    }
  }

    if (!db.connected && db.error) {
      logger.error({ dbError: db.error }, 'Database health check failed');
    }

  return {
    status: db.connected ? 'ok' : 'degraded',
    scope: 'Tamil Nadu, India',
    uptime_seconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    database: {
      connected: db.connected,
      postgis_version: db.postgisVersion,
      ...(!db.connected ? { error: 'Database connectivity check failed' } : {}),
    },
    stats,
    capabilities: {
      ors_configured: Boolean(env.ORS_API_KEY),
      nominatim_url: env.NOMINATIM_BASE_URL,
      photon_url: env.PHOTON_BASE_URL,
      live_vehicle_tracking_by_city: liveTrackingByCity,
      live_vehicle_tracking_chennai: Boolean(liveTrackingByCity.chennai),
    },
  };
}
