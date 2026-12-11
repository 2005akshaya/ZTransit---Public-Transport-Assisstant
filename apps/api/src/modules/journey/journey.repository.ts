import { dbQuery } from '../../db/pool.js';

export interface DirectTripRow {
  trip_id: string;
  route_id: string;
  route_short_name: string;
  route_long_name: string;
  from_stop_id: string;
  from_stop_name: string;
  from_lat: number;
  from_lon: number;
  to_stop_id: string;
  to_stop_name: string;
  to_lat: number;
  to_lon: number;
  departure_time: string;
  arrival_time: string;
  departure_secs: number;
  arrival_secs: number;
  intermediate_stops_count: number;
}

export interface OneTransferTripRow {
  trip1_id: string;
  route1_id: string;
  route1_short_name: string;
  route1_long_name: string;
  from_stop_id: string;
  from_stop_name: string;
  from_lat: number;
  from_lon: number;
  dep1_time: string;
  dep1_secs: number;
  alight1_stop_id: string;
  alight1_stop_name: string;
  alight1_lat: number;
  alight1_lon: number;
  arr1_time: string;
  arr1_secs: number;
  leg1_stops: number;

  transfer_walk_meters: number;

  trip2_id: string;
  route2_id: string;
  route2_short_name: string;
  route2_long_name: string;
  board2_stop_id: string;
  board2_stop_name: string;
  board2_lat: number;
  board2_lon: number;
  dep2_time: string;
  dep2_secs: number;
  to_stop_id: string;
  to_stop_name: string;
  to_lat: number;
  to_lon: number;
  arr2_time: string;
  arr2_secs: number;
  leg2_stops: number;
}

const ACTIVE_SERVICES_CTE = `
  active_services AS (
    SELECT c.service_id
    FROM calendars c
    WHERE c.city_id = $1
      AND $4::date BETWEEN c.start_date AND c.end_date
      AND (
        (EXTRACT(ISODOW FROM $4::date) = 1 AND c.monday) OR
        (EXTRACT(ISODOW FROM $4::date) = 2 AND c.tuesday) OR
        (EXTRACT(ISODOW FROM $4::date) = 3 AND c.wednesday) OR
        (EXTRACT(ISODOW FROM $4::date) = 4 AND c.thursday) OR
        (EXTRACT(ISODOW FROM $4::date) = 5 AND c.friday) OR
        (EXTRACT(ISODOW FROM $4::date) = 6 AND c.saturday) OR
        (EXTRACT(ISODOW FROM $4::date) = 7 AND c.sunday)
      )
  )
`;

export async function findDirectBusTrips(params: {
  cityId: string;
  originStopIds: string[];
  destStopIds: string[];
  dateStr: string;
  departAfterSecs: number;
  limit: number;
}): Promise<DirectTripRow[]> {
  if (params.originStopIds.length === 0 || params.destStopIds.length === 0) return [];

  const res = await dbQuery<DirectTripRow>(
    `
    WITH ${ACTIVE_SERVICES_CTE},
    candidate_routes AS (
      SELECT DISTINCT rp.route_id
      FROM route_patterns rp
      WHERE rp.city_id = $1
        AND rp.ordered_stop_ids && $2::text[]
        AND rp.ordered_stop_ids && $3::text[]
    )
    SELECT DISTINCT ON (r.route_id)
      t.trip_id,
      r.route_id,
      r.route_short_name,
      r.route_long_name,
      sb.stop_id AS from_stop_id,
      sb.stop_name AS from_stop_name,
      sb.stop_lat AS from_lat,
      sb.stop_lon AS from_lon,
      sa.stop_id AS to_stop_id,
      sa.stop_name AS to_stop_name,
      sa.stop_lat AS to_lat,
      sa.stop_lon AS to_lon,
      st_b.departure_time,
      st_a.arrival_time,
      st_b.departure_secs,
      st_a.arrival_secs,
      (st_a.stop_sequence - st_b.stop_sequence - 1)::int AS intermediate_stops_count
    FROM candidate_routes cr
    JOIN routes r ON r.city_id = $1 AND r.route_id = cr.route_id
    JOIN trips t ON t.city_id = $1 AND t.route_id = r.route_id
    JOIN active_services svc ON svc.service_id = t.service_id
    JOIN stop_times st_b
      ON st_b.city_id = $1
     AND st_b.trip_id = t.trip_id
     AND st_b.stop_id = ANY($2::text[])
     AND st_b.departure_secs BETWEEN $5 AND ($5 + 7200)
    JOIN stop_times st_a
      ON st_a.city_id = $1
     AND st_a.trip_id = t.trip_id
     AND st_a.stop_id = ANY($3::text[])
     AND st_a.stop_sequence > st_b.stop_sequence
    JOIN stops sb ON sb.city_id = $1 AND sb.stop_id = st_b.stop_id
    JOIN stops sa ON sa.city_id = $1 AND sa.stop_id = st_a.stop_id
    ORDER BY r.route_id, st_a.arrival_secs ASC
    LIMIT $6
    `,
    [
      params.cityId,
      params.originStopIds,
      params.destStopIds,
      params.dateStr,
      params.departAfterSecs,
      params.limit,
    ],
  );
  return res.rows;
}

export async function findOneTransferBusTrips(params: {
  cityId: string;
  originStopIds: string[];
  destStopIds: string[];
  dateStr: string;
  departAfterSecs: number;
  limit: number;
}): Promise<OneTransferTripRow[]> {
  if (params.originStopIds.length === 0 || params.destStopIds.length === 0) return [];

  const res = await dbQuery<OneTransferTripRow>(
    `
    WITH ${ACTIVE_SERVICES_CTE},
    -- 1. Select earliest trip per route departing from origin stops
    leg1_boardings AS (
      SELECT DISTINCT ON (t.route_id, st_b.stop_id)
        t.trip_id AS trip1_id,
        t.route_id AS route1_id,
        st_b.stop_id AS from_stop_id,
        st_b.stop_sequence AS board1_seq,
        st_b.departure_time AS dep1_time,
        st_b.departure_secs AS dep1_secs
      FROM stop_times st_b
      JOIN trips t ON t.city_id = st_b.city_id AND t.trip_id = st_b.trip_id
      JOIN active_services svc ON svc.service_id = t.service_id
      WHERE st_b.city_id = $1
        AND st_b.stop_id = ANY($2::text[])
        AND st_b.departure_secs BETWEEN $5 AND ($5 + 3600)
      ORDER BY t.route_id, st_b.stop_id, st_b.departure_secs ASC
      LIMIT 25
    ),
    -- 2. Select candidate trips arriving at destination stops
    leg2_alightings AS (
      SELECT DISTINCT ON (t2.route_id, st_a2.stop_id)
        t2.trip_id AS trip2_id,
        t2.route_id AS route2_id,
        st_a2.stop_id AS to_stop_id,
        st_a2.stop_sequence AS alight2_seq,
        st_a2.arrival_time AS arr2_time,
        st_a2.arrival_secs AS arr2_secs
      FROM stop_times st_a2
      JOIN trips t2 ON t2.city_id = st_a2.city_id AND t2.trip_id = st_a2.trip_id
      JOIN active_services svc2 ON svc2.service_id = t2.service_id
      WHERE st_a2.city_id = $1
        AND st_a2.stop_id = ANY($3::text[])
        AND st_a2.arrival_secs BETWEEN ($5 + 300) AND ($5 + 9000)
      ORDER BY t2.route_id, st_a2.stop_id, st_a2.arrival_secs ASC
      LIMIT 25
    ),
    -- 3. Expand stops along those bounded trips and match transfer stops within 200m
    leg1_stops AS (
      SELECT
        l1.*,
        st_a.stop_id AS alight1_stop_id,
        st_a.stop_sequence AS alight1_seq,
        st_a.arrival_time AS arr1_time,
        st_a.arrival_secs AS arr1_secs,
        sa.stop_name AS alight1_stop_name,
        sa.stop_lat AS alight1_lat,
        sa.stop_lon AS alight1_lon,
        sa.geom AS alight1_geom
      FROM leg1_boardings l1
      JOIN stop_times st_a
        ON st_a.city_id = $1
       AND st_a.trip_id = l1.trip1_id
       AND st_a.stop_sequence > l1.board1_seq
      JOIN stops sa ON sa.city_id = $1 AND sa.stop_id = st_a.stop_id
    ),
    leg2_stops AS (
      SELECT
        l2.*,
        st_b2.stop_id AS board2_stop_id,
        st_b2.stop_sequence AS board2_seq,
        st_b2.departure_time AS dep2_time,
        st_b2.departure_secs AS dep2_secs,
        sb2.stop_name AS board2_stop_name,
        sb2.stop_lat AS board2_lat,
        sb2.stop_lon AS board2_lon,
        sb2.geom AS board2_geom
      FROM leg2_alightings l2
      JOIN stop_times st_b2
        ON st_b2.city_id = $1
       AND st_b2.trip_id = l2.trip2_id
       AND st_b2.stop_sequence < l2.alight2_seq
      JOIN stops sb2 ON sb2.city_id = $1 AND sb2.stop_id = st_b2.stop_id
    )
    SELECT
      ls1.trip1_id, ls1.route1_id, r1.route_short_name AS route1_short_name, r1.route_long_name AS route1_long_name,
      sb1.stop_id AS from_stop_id, sb1.stop_name AS from_stop_name, sb1.stop_lat AS from_lat, sb1.stop_lon AS from_lon,
      ls1.dep1_time, ls1.dep1_secs,
      ls1.alight1_stop_id, ls1.alight1_stop_name, ls1.alight1_lat, ls1.alight1_lon,
      ls1.arr1_time, ls1.arr1_secs,
      (ls1.alight1_seq - ls1.board1_seq - 1)::int AS leg1_stops,
      ROUND(ST_Distance(ls1.alight1_geom, ls2.board2_geom)::numeric, 1)::float8 AS transfer_walk_meters,
      ls2.trip2_id, ls2.route2_id, r2.route_short_name AS route2_short_name, r2.route_long_name AS route2_long_name,
      ls2.board2_stop_id, ls2.board2_stop_name, ls2.board2_lat, ls2.board2_lon,
      ls2.dep2_time, ls2.dep2_secs,
      sa2.stop_id AS to_stop_id, sa2.stop_name AS to_stop_name, sa2.stop_lat AS to_lat, sa2.stop_lon AS to_lon,
      ls2.arr2_time, ls2.arr2_secs,
      (ls2.alight2_seq - ls2.board2_seq - 1)::int AS leg2_stops
    FROM leg1_stops ls1
    JOIN leg2_stops ls2
      ON ls1.route1_id <> ls2.route2_id
     AND ST_DWithin(ls1.alight1_geom, ls2.board2_geom, 200)
     AND ls2.dep2_secs >= ls1.arr1_secs + CEIL(ST_Distance(ls1.alight1_geom, ls2.board2_geom) / 1.2) + 300
     AND ls2.dep2_secs <= ls1.arr1_secs + 3600
    JOIN routes r1 ON r1.city_id = $1 AND r1.route_id = ls1.route1_id
    JOIN routes r2 ON r2.city_id = $1 AND r2.route_id = ls2.route2_id
    JOIN stops sb1 ON sb1.city_id = $1 AND sb1.stop_id = ls1.from_stop_id
    JOIN stops sa2 ON sa2.city_id = $1 AND sa2.stop_id = ls2.to_stop_id
    ORDER BY ls2.arr2_secs ASC
    LIMIT $6
    `,
    [
      params.cityId,
      params.originStopIds,
      params.destStopIds,
      params.dateStr,
      params.departAfterSecs,
      params.limit,
    ],
  );
  return res.rows;
}

export interface RouteFareMatch {
  route_id: string;
  price: number;
  currency_type: string;
  service_tier: string | null;
}

export async function getVerifiedFaresForRoutes(
  cityId: string,
  routeIds: string[],
): Promise<Map<string, RouteFareMatch>> {
  const uniqueIds = [...new Set(routeIds.filter(Boolean))];
  const map = new Map<string, RouteFareMatch>();
  if (uniqueIds.length === 0) return map;

  const res = await dbQuery<{
    route_id: string;
    price: string;
    currency_type: string;
    service_tier: string | null;
  }>(
    `
    SELECT DISTINCT ON (fr.route_id)
      fr.route_id,
      fa.price::text AS price,
      fa.currency_type,
      fa.service_tier
    FROM fare_rules fr
    JOIN fare_attributes fa
      ON fa.city_id = fr.city_id AND fa.fare_id = fr.fare_id
    WHERE fr.city_id = $1 AND fr.route_id = ANY($2::text[])
    ORDER BY fr.route_id, fa.price ASC
    `,
    [cityId, uniqueIds],
  );

  for (const row of res.rows) {
    map.set(row.route_id, {
      route_id: row.route_id,
      price: Number(row.price),
      currency_type: row.currency_type,
      service_tier: row.service_tier,
    });
  }
  return map;
}
