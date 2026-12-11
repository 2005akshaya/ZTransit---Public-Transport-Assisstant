import type { VehicleLocationResponse } from '@ztransit/shared';
import { dbQuery } from '../../db/pool.js';
import { logger } from '../../common/logger.js';
import { getCityMetadata } from '../../common/responseMeta.js';
import type { ParsedLiveVehicle } from '../integrations/gtfsRt.adapter.js';
import { getOperatorProviderAdapter } from '../integrations/operators/operatorAdapter.js';

export async function getLiveVehiclesForRoute(
  cityId: string,
  routeId?: string,
): Promise<{
  statusCode: number;
  payload: {
    city_id: string;
    route_id: string | null;
    live_available: boolean;
    provenance: 'live' | 'estimated' | 'unavailable';
    refresh_interval_seconds: number | null;
    reason?: string;
    vehicles: ParsedLiveVehicle[];
  };
}> {
  const cityMeta = await getCityMetadata(cityId);
  if (!cityMeta.supports_live_tracking) {
    return {
      statusCode: 200,
      payload: {
        city_id: cityMeta.city_id,
        route_id: routeId ?? null,
        live_available: false,
        provenance: 'unavailable',
        refresh_interval_seconds: null,
        reason:
          `Live vehicle tracking is unavailable for '${cityMeta.name}' (${cityMeta.city_id}). ` +
          'No verified official GTFS-RT or live telemetry feed is connected for its operators.',
        vehicles: [],
      },
    };
  }

  const agencyRes = await dbQuery<{
    agency_id: string;
    agency_name: string;
    operator_code: string | null;
    provider_adapter: string;
    supports_live_tracking: boolean;
    gtfs_rt_vehicle_url: string | null;
    operator_config: Record<string, unknown> | null;
  }>(
    `
    SELECT
      agency_id, agency_name, operator_code, provider_adapter,
      supports_live_tracking, gtfs_rt_vehicle_url, operator_config
    FROM agencies
    WHERE city_id = $1 AND supports_live_tracking = TRUE
    `,
    [cityMeta.city_id],
  );

  const allVehicles: ParsedLiveVehicle[] = [];
  let anyAdapterLive = false;

  for (const row of agencyRes.rows) {
    const adapter = getOperatorProviderAdapter(row.provider_adapter);
    try {
      const result = await adapter.fetchLiveVehicles(
        {
          cityId: cityMeta.city_id,
          agencyId: row.agency_id,
          agencyName: row.agency_name,
          operatorCode: row.operator_code,
          providerAdapter: row.provider_adapter,
          supportsLiveTracking: row.supports_live_tracking,
          gtfsRtVehicleUrl: row.gtfs_rt_vehicle_url,
          operatorConfig: row.operator_config ?? {},
        },
        routeId,
      );
      if (result.liveAvailable) {
        anyAdapterLive = true;
      }
      allVehicles.push(...result.vehicles);
    } catch (err) {
      logger.warn(
        {
          cityId: cityMeta.city_id,
          agencyId: row.agency_id,
          adapter: adapter.adapterKey,
          err: err instanceof Error ? err.message : String(err),
        },
        'Operator live-vehicle provider failed; isolating failure from other operators/cities',
      );
    }
  }

  return {
    statusCode: 200,
    payload: {
      city_id: cityMeta.city_id,
      route_id: routeId ?? null,
      live_available: anyAdapterLive,
      provenance: allVehicles.some((v) => v.freshness === 'live') ? 'live' : 'unavailable',
      refresh_interval_seconds: anyAdapterLive ? 15 : null,
      vehicles: allVehicles,
    },
  };
}

export async function getVehicleLocation(
  cityId: string,
  vehicleId: string,
): Promise<{ statusCode: number; payload: VehicleLocationResponse }> {
  const cityMeta = await getCityMetadata(cityId);

  if (!cityMeta.supports_live_tracking) {
    return {
      statusCode: 501,
      payload: {
        vehicle_id: vehicleId,
        city_id: cityId,
        live_available: false,
        provenance: 'unavailable',
        reason:
          `Live vehicle tracking is not available for '${cityId}' because no verified ` +
          'official public GTFS-RT or GPS telemetry feed is connected.',
      },
    };
  }

  const res = await dbQuery<{
    agency_id: string;
    route_id: string | null;
    trip_id: string | null;
    latitude: number;
    longitude: number;
    bearing: number | null;
    speed_mps: number | null;
    observed_at: Date;
    age_seconds: number;
  }>(
    `
    SELECT
      vp.agency_id, vp.route_id, vp.trip_id,
      vp.latitude, vp.longitude, vp.bearing, vp.speed_mps, vp.observed_at,
      EXTRACT(EPOCH FROM (NOW() - vp.observed_at))::int AS age_seconds
    FROM vehicle_positions vp
    JOIN agencies a ON a.city_id = vp.city_id AND a.agency_id = vp.agency_id
    WHERE vp.city_id = $1
      AND vp.vehicle_id = $2
      AND a.supports_live_tracking = TRUE
      AND vp.observed_at >= NOW() - INTERVAL '300 seconds'
    LIMIT 1
    `,
    [cityId, vehicleId],
  );

  const row = res.rows[0];
  if (!row) {
    return {
      statusCode: 404,
      payload: {
        vehicle_id: vehicleId,
        city_id: cityId,
        live_available: false,
        provenance: 'unavailable',
        reason: 'No fresh telemetry found for this vehicle within the last 300 seconds.',
      },
    };
  }

  return {
    statusCode: 200,
    payload: {
      vehicle_id: vehicleId,
      city_id: cityId,
      live_available: true,
      provenance: row.age_seconds <= 90 ? 'live' : 'estimated',
      vehicle: {
        agency_id: row.agency_id,
        route_id: row.route_id,
        trip_id: row.trip_id,
        latitude: row.latitude,
        longitude: row.longitude,
        bearing: row.bearing,
        speed_mps: row.speed_mps,
        observed_at: row.observed_at.toISOString(),
        telemetry_age_seconds: row.age_seconds,
      },
    },
  };
}
