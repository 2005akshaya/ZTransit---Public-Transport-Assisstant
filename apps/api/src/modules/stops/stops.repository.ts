import { dbQuery } from '../../db/pool.js';
import { escapeLikePattern } from '../../common/sql.js';
import type { StopSummary } from '@ztransit/shared';

export async function searchStopsInDb(params: {
  cityId: string;
  query?: string;
  limit: number;
  offset: number;
}): Promise<{ total: number; stops: StopSummary[] }> {
  const q = params.query?.trim() ?? '';
  const whereClauses = ['s.city_id = $1'];
  const values: unknown[] = [params.cityId];
  let idx = 2;

  if (q.length > 0) {
    const escapedQ = escapeLikePattern(q);
    whereClauses.push(
      `(s.stop_name ILIKE $${idx} ESCAPE '\\' OR EXISTS (
        SELECT 1 FROM stop_aliases sa
        WHERE sa.city_id = s.city_id AND sa.stop_id = s.stop_id AND sa.alias ILIKE $${idx} ESCAPE '\\'
      ))`,
    );
    values.push(`%${escapedQ}%`);
    idx++;
  }

  const whereSql = whereClauses.join(' AND ');
  const countRes = await dbQuery<{ total: string }>(
    `SELECT COUNT(*)::text AS total FROM stops s WHERE ${whereSql}`,
    values,
  );
  const total = Number(countRes.rows[0]?.total ?? 0);

  const listRes = await dbQuery<{
    stop_id: string;
    stop_name: string;
    stop_lat: number;
    stop_lon: number;
    direction_hint: string | null;
  }>(
    `
    SELECT s.stop_id, s.stop_name, s.stop_lat, s.stop_lon, s.direction_hint
    FROM stops s
    WHERE ${whereSql}
    ORDER BY s.stop_name ASC, s.stop_id ASC
    LIMIT $${idx} OFFSET $${idx + 1}
    `,
    [...values, params.limit, params.offset],
  );

  return {
    total,
    stops: listRes.rows.map((s) => ({ ...s, provenance: 'scheduled' as const })),
  };
}

export async function findNearbyStopsInDb(params: {
  cityId: string;
  lat: number;
  lon: number;
  radiusMeters: number;
  limit: number;
}): Promise<StopSummary[]> {
  const res = await dbQuery<{
    stop_id: string;
    stop_name: string;
    stop_lat: number;
    stop_lon: number;
    direction_hint: string | null;
    distance_meters: number;
    serving_routes: string[];
  }>(
    `
    SELECT
      s.stop_id,
      s.stop_name,
      s.stop_lat,
      s.stop_lon,
      s.direction_hint,
      ROUND(ST_Distance(
        s.geom,
        ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography
      )::numeric, 1)::float8 AS distance_meters,
      COALESCE(
        ARRAY_AGG(DISTINCT r.route_short_name ORDER BY r.route_short_name)
        FILTER (WHERE r.route_short_name IS NOT NULL),
        '{}'
      ) AS serving_routes
    FROM stops s
    LEFT JOIN route_patterns rp
      ON rp.city_id = s.city_id AND rp.ordered_stop_ids @> ARRAY[s.stop_id]
    LEFT JOIN routes r
      ON r.city_id = rp.city_id AND r.route_id = rp.route_id
    WHERE s.city_id = $1
      AND ST_DWithin(
        s.geom,
        ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography,
        $4
      )
    GROUP BY s.city_id, s.stop_id, s.stop_name, s.stop_lat, s.stop_lon, s.direction_hint, s.geom
    ORDER BY distance_meters ASC
    LIMIT $5
    `,
    [params.cityId, params.lon, params.lat, params.radiusMeters, params.limit],
  );

  return res.rows.map((s) => ({ ...s, provenance: 'scheduled' as const }));
}

export async function findNearbyStopIdsInDb(params: {
  cityId: string;
  lat: number;
  lon: number;
  radiusMeters: number;
  limit: number;
}): Promise<string[]> {
  const res = await dbQuery<{ stop_id: string }>(
    `
    SELECT s.stop_id
    FROM stops s
    WHERE s.city_id = $1
      AND ST_DWithin(
        s.geom,
        ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography,
        $4
      )
    ORDER BY ST_Distance(
      s.geom,
      ST_SetSRID(ST_MakePoint($2, $3), 4326)::geography
    ) ASC
    LIMIT $5
    `,
    [params.cityId, params.lon, params.lat, params.radiusMeters, params.limit],
  );
  return res.rows.map((r) => r.stop_id);
}
