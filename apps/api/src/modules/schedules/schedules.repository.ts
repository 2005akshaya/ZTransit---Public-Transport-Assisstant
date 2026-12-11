import { dbQuery } from '../../db/pool.js';
import type { TripScheduleDto } from '@ztransit/shared';

export async function getTripScheduleInDb(
  cityId: string,
  tripId: string,
): Promise<TripScheduleDto | null> {
  const tripRes = await dbQuery<{
    trip_id: string;
    route_id: string;
    route_short_name: string;
    route_long_name: string;
    service_id: string;
    direction_id: number;
    trip_headsign: string | null;
    monday: boolean | null;
    tuesday: boolean | null;
    wednesday: boolean | null;
    thursday: boolean | null;
    friday: boolean | null;
    saturday: boolean | null;
    sunday: boolean | null;
    start_date: Date | null;
    end_date: Date | null;
  }>(
    `
    SELECT
      t.trip_id, t.route_id, r.route_short_name, r.route_long_name,
      t.service_id, t.direction_id, t.trip_headsign,
      c.monday, c.tuesday, c.wednesday, c.thursday, c.friday, c.saturday, c.sunday,
      c.start_date, c.end_date
    FROM trips t
    JOIN routes r ON r.city_id = t.city_id AND r.route_id = t.route_id
    LEFT JOIN calendars c ON c.city_id = t.city_id AND c.service_id = t.service_id
    WHERE t.city_id = $1 AND t.trip_id = $2
    `,
    [cityId, tripId],
  );

  const trip = tripRes.rows[0];
  if (!trip) return null;

  const [stopTimesRes, freqRes] = await Promise.all([
    dbQuery<{
      stop_sequence: number;
      stop_id: string;
      stop_name: string;
      stop_lat: number;
      stop_lon: number;
      arrival_time: string;
      departure_time: string;
      arrival_secs: number;
      departure_secs: number;
    }>(
      `
      SELECT
        st.stop_sequence, st.stop_id, s.stop_name, s.stop_lat, s.stop_lon,
        st.arrival_time, st.departure_time, st.arrival_secs, st.departure_secs
      FROM stop_times st
      JOIN stops s ON s.city_id = st.city_id AND s.stop_id = st.stop_id
      WHERE st.city_id = $1 AND st.trip_id = $2
      ORDER BY st.stop_sequence ASC
      `,
      [cityId, tripId],
    ),
    dbQuery<{
      start_time: string;
      end_time: string;
      headway_secs: number;
      exact_times: number;
    }>(
      `
      SELECT start_time, end_time, headway_secs, exact_times
      FROM frequencies
      WHERE city_id = $1 AND trip_id = $2
      ORDER BY start_secs ASC
      `,
      [cityId, tripId],
    ),
  ]);

  return {
    trip_id: trip.trip_id,
    route_id: trip.route_id,
    route_short_name: trip.route_short_name,
    route_long_name: trip.route_long_name,
    service_id: trip.service_id,
    direction_id: trip.direction_id,
    trip_headsign: trip.trip_headsign,
    provenance: 'scheduled',
    calendar:
      trip.start_date && trip.end_date
        ? {
            monday: Boolean(trip.monday),
            tuesday: Boolean(trip.tuesday),
            wednesday: Boolean(trip.wednesday),
            thursday: Boolean(trip.thursday),
            friday: Boolean(trip.friday),
            saturday: Boolean(trip.saturday),
            sunday: Boolean(trip.sunday),
            start_date: trip.start_date.toISOString().slice(0, 10),
            end_date: trip.end_date.toISOString().slice(0, 10),
          }
        : null,
    frequencies: freqRes.rows,
    stop_times: stopTimesRes.rows,
  };
}

export async function getRouteDeparturesInDb(params: {
  cityId: string;
  routeId: string;
  dateStr: string;
  fromSecs: number;
  limit: number;
}) {
  const res = await dbQuery<{
    trip_id: string;
    direction_id: number;
    service_id: string;
    origin_stop_name: string;
    departure_time: string;
    destination_stop_name: string;
    arrival_time: string;
  }>(
    `
    WITH active_services AS (
      SELECT c.service_id
      FROM calendars c
      WHERE c.city_id = $1
        AND $3::date BETWEEN c.start_date AND c.end_date
        AND (
          (EXTRACT(ISODOW FROM $3::date) = 1 AND c.monday) OR
          (EXTRACT(ISODOW FROM $3::date) = 2 AND c.tuesday) OR
          (EXTRACT(ISODOW FROM $3::date) = 3 AND c.wednesday) OR
          (EXTRACT(ISODOW FROM $3::date) = 4 AND c.thursday) OR
          (EXTRACT(ISODOW FROM $3::date) = 5 AND c.friday) OR
          (EXTRACT(ISODOW FROM $3::date) = 6 AND c.saturday) OR
          (EXTRACT(ISODOW FROM $3::date) = 7 AND c.sunday)
        )
    )
    SELECT
      t.trip_id,
      t.direction_id,
      t.service_id,
      s_first.stop_name AS origin_stop_name,
      st_first.departure_time,
      s_last.stop_name AS destination_stop_name,
      st_last.arrival_time
    FROM trips t
    JOIN active_services svc ON svc.service_id = t.service_id
    JOIN LATERAL (
      SELECT stop_id, departure_time, departure_secs
      FROM stop_times
      WHERE city_id = t.city_id AND trip_id = t.trip_id
      ORDER BY stop_sequence ASC
      LIMIT 1
    ) st_first ON TRUE
    JOIN LATERAL (
      SELECT stop_id, arrival_time
      FROM stop_times
      WHERE city_id = t.city_id AND trip_id = t.trip_id
      ORDER BY stop_sequence DESC
      LIMIT 1
    ) st_last ON TRUE
    JOIN stops s_first ON s_first.city_id = t.city_id AND s_first.stop_id = st_first.stop_id
    JOIN stops s_last ON s_last.city_id = t.city_id AND s_last.stop_id = st_last.stop_id
    WHERE t.city_id = $1
      AND t.route_id = $2
      AND st_first.departure_secs >= $4
    ORDER BY st_first.departure_secs ASC
    LIMIT $5
    `,
    [params.cityId, params.routeId, params.dateStr, params.fromSecs, params.limit],
  );

  return res.rows.map((r) => ({ ...r, provenance: 'scheduled' as const }));
}
