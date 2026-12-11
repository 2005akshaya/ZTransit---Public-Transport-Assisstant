import { dbQuery } from '../../db/pool.js';
import { escapeLikePattern } from '../../common/sql.js';
import type { RouteDetail, RoutePatternStop, RouteSummary } from '@ztransit/shared';

export interface SearchRoutesParams {
  cityId: string;
  query?: string;
  agencyId?: string;
  limit: number;
  offset: number;
}

export async function searchRoutesInDb(params: SearchRoutesParams): Promise<{
  total: number;
  routes: RouteSummary[];
}> {
  const q = params.query?.trim() ?? '';
  const escapedQ = q ? escapeLikePattern(q) : '';
  const whereClauses = ['r.city_id = $1'];
  const values: unknown[] = [params.cityId];
  let idx = 2;

  if (params.agencyId) {
    whereClauses.push(`r.agency_id = $${idx++}`);
    values.push(params.agencyId);
  }

  if (q.length > 0) {
    whereClauses.push(
      `(r.route_short_name ILIKE $${idx} ESCAPE '\\' OR r.route_long_name ILIKE $${idx} ESCAPE '\\')`,
    );
    values.push(`%${escapedQ}%`);
    idx++;
  }

  const whereSql = whereClauses.join(' AND ');
  const countRes = await dbQuery<{ total: string }>(
    `SELECT COUNT(*)::text AS total FROM routes r WHERE ${whereSql}`,
    values,
  );
  const total = Number(countRes.rows[0]?.total ?? 0);

  const orderBy = q
    ? `ORDER BY (LOWER(r.route_short_name) = LOWER($${idx})) DESC,
       (r.route_short_name ILIKE $${idx + 1} ESCAPE '\\') DESC,
       r.route_short_name ASC`
    : 'ORDER BY r.route_short_name ASC, r.route_id ASC';

  const listValues = q
    ? [...values, q, `${escapedQ}%`, params.limit, params.offset]
    : [...values, params.limit, params.offset];
  const limitParam = q ? `$${idx + 2}` : `$${idx}`;
  const offsetParam = q ? `$${idx + 3}` : `$${idx + 1}`;

  const rowsRes = await dbQuery<{
    route_id: string;
    agency_id: string;
    agency_name: string;
    route_short_name: string;
    route_long_name: string;
    route_type: number;
    service_tier: string;
    has_schedules: boolean;
    has_patterns: boolean;
  }>(
    `
    SELECT
      r.route_id, r.agency_id, a.agency_name,
      r.route_short_name, r.route_long_name, r.route_type, r.service_tier,
      EXISTS (
        SELECT 1 FROM trips t
        WHERE t.city_id = r.city_id AND t.route_id = r.route_id
          AND EXISTS (
            SELECT 1 FROM stop_times st WHERE st.city_id = t.city_id AND st.trip_id = t.trip_id
          )
      ) AS has_schedules,
      EXISTS (
        SELECT 1 FROM route_patterns rp
        WHERE rp.city_id = r.city_id AND rp.route_id = r.route_id AND rp.trip_count > 0
      ) AS has_patterns
    FROM routes r
    JOIN agencies a ON a.city_id = r.city_id AND a.agency_id = r.agency_id
    WHERE ${whereSql}
    ${orderBy}
    LIMIT ${limitParam} OFFSET ${offsetParam}
    `,
    listValues,
  );

  return {
    total,
    routes: rowsRes.rows.map(({ has_schedules, has_patterns, ...r }) => ({
      ...r,
      provenance: 'scheduled' as const,
      availability: {
        route_discovery: true,
        schedule_data: has_schedules,
        journey_planning: has_schedules && has_patterns,
      },
    })),
  };
}

export async function getRouteDetailInDb(
  cityId: string,
  routeId: string,
): Promise<RouteDetail | null> {
  const routeRes = await dbQuery<{
    route_id: string;
    agency_id: string;
    agency_name: string;
    route_short_name: string;
    route_long_name: string;
    route_type: number;
    service_tier: string;
    has_schedules: boolean;
  }>(
    `
    SELECT
      r.route_id, r.agency_id, a.agency_name,
      r.route_short_name, r.route_long_name, r.route_type, r.service_tier,
      EXISTS (
        SELECT 1 FROM trips t
        WHERE t.city_id = r.city_id AND t.route_id = r.route_id
          AND EXISTS (
            SELECT 1 FROM stop_times st WHERE st.city_id = t.city_id AND st.trip_id = t.trip_id
          )
      ) AS has_schedules
    FROM routes r
    JOIN agencies a ON a.city_id = r.city_id AND a.agency_id = r.agency_id
    WHERE r.city_id = $1 AND r.route_id = $2
    `,
    [cityId, routeId],
  );

  const route = routeRes.rows[0];
  if (!route) return null;

  const patternsRes = await dbQuery<{
    pattern_id: string;
    direction_id: number;
    headsign: string | null;
    trip_count: number;
    has_shape_geometry: boolean;
    geojson: string | null;
  }>(
    `
    SELECT
      pattern_id, direction_id, headsign, trip_count, has_shape_geometry,
      ST_AsGeoJSON(fallback_line_geom) AS geojson
    FROM route_patterns
    WHERE city_id = $1 AND route_id = $2
    ORDER BY direction_id ASC, trip_count DESC
    `,
    [cityId, routeId],
  );

  const stopsRes = await dbQuery<{
    pattern_id: string;
    stop_sequence: number;
    stop_id: string;
    stop_name: string;
    stop_lat: number;
    stop_lon: number;
  }>(
    `
    SELECT
      rp.pattern_id,
      ord.seq::int AS stop_sequence,
      s.stop_id, s.stop_name, s.stop_lat, s.stop_lon
    FROM route_patterns rp
    CROSS JOIN LATERAL UNNEST(rp.ordered_stop_ids) WITH ORDINALITY AS ord(stop_id, seq)
    JOIN stops s ON s.city_id = rp.city_id AND s.stop_id = ord.stop_id
    WHERE rp.city_id = $1 AND rp.route_id = $2
    ORDER BY rp.pattern_id, ord.seq ASC
    `,
    [cityId, routeId],
  );

  const stopsByPattern = new Map<string, RoutePatternStop[]>();
  for (const row of stopsRes.rows) {
    const arr = stopsByPattern.get(row.pattern_id) ?? [];
    arr.push({
      stop_sequence: row.stop_sequence,
      stop_id: row.stop_id,
      stop_name: row.stop_name,
      stop_lat: row.stop_lat,
      stop_lon: row.stop_lon,
    });
    stopsByPattern.set(row.pattern_id, arr);
  }

  const { has_schedules, ...routeFields } = route;
  return {
    ...routeFields,
    provenance: 'scheduled',
    availability: {
      route_discovery: true,
      schedule_data: has_schedules,
      journey_planning: has_schedules && patternsRes.rows.some((p) => p.trip_count > 0),
    },
    patterns: patternsRes.rows.map((p) => ({
      pattern_id: p.pattern_id,
      direction_id: p.direction_id,
      headsign: p.headsign,
      trip_count: p.trip_count,
      has_shape_geometry: p.has_shape_geometry,
      stops: stopsByPattern.get(p.pattern_id) ?? [],
      geometry: p.geojson
        ? (JSON.parse(p.geojson) as { type: 'LineString'; coordinates: Array<[number, number]> })
        : null,
    })),
  };
}
