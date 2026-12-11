import { pool } from '../../db/pool.js';
import { logger } from '../../common/logger.js';
import {
  WALK_DETOUR_FACTOR,
  WALK_SPEED_MPS,
  type SnapshotCalendar,
  type SnapshotCalendarDate,
  type SnapshotPattern,
  type SnapshotStop,
  type SnapshotTrip,
  type TimetableSnapshot,
  type TransferEdge,
} from './raptorEngine.js';

const SNAPSHOT_CACHE = new Map<string, TimetableSnapshot>();
const LOADING_PROMISES = new Map<string, Promise<TimetableSnapshot>>();

export function clearTimetableCache(cityId?: string): void {
  if (cityId) {
    SNAPSHOT_CACHE.delete(cityId);
  } else {
    SNAPSHOT_CACHE.clear();
  }
}

export async function getTimetableSnapshot(cityId: string): Promise<TimetableSnapshot> {
  const existing = SNAPSHOT_CACHE.get(cityId);
  if (existing) return existing;

  const inflight = LOADING_PROMISES.get(cityId);
  if (inflight) return inflight;

  const promise = loadSnapshotFromPostgres(cityId).finally(() => {
    LOADING_PROMISES.delete(cityId);
  });
  LOADING_PROMISES.set(cityId, promise);
  return promise;
}

async function loadSnapshotFromPostgres(cityId: string): Promise<TimetableSnapshot> {
  const t0 = performance.now();
  logger.info({ cityId }, 'Hydrating in-memory RAPTOR timetable snapshot from PostgreSQL');

  const client = await pool.connect();
  let tripCount = 0;
  try {
    await client.query("SET work_mem = '128MB'");
    await client.query('SET statement_timeout = 60000');

    const stopsRes = await client.query<SnapshotStop>(
      'SELECT stop_id, stop_name, stop_lat, stop_lon FROM stops WHERE city_id = $1',
      [cityId],
    );
    const calRes = await client.query<{
      service_id: string;
      monday: boolean;
      tuesday: boolean;
      wednesday: boolean;
      thursday: boolean;
      friday: boolean;
      saturday: boolean;
      sunday: boolean;
      start_date: string;
      end_date: string;
    }>(
      `SELECT service_id, monday, tuesday, wednesday, thursday, friday, saturday, sunday,
              TO_CHAR(start_date, 'YYYY-MM-DD') AS start_date,
              TO_CHAR(end_date, 'YYYY-MM-DD') AS end_date
       FROM calendars WHERE city_id = $1`,
      [cityId],
    );
    const calDatesRes = await client.query<{
      service_id: string;
      service_date: string;
      exception_type: number;
    }>(
      `SELECT service_id, TO_CHAR(service_date, 'YYYY-MM-DD') AS service_date, exception_type
       FROM calendar_dates WHERE city_id = $1`,
      [cityId],
    );
    const patternsRes = await client.query<{
      pattern_id: string;
      route_id: string;
      agency_id: string;
      agency_name: string;
      route_type: number;
      route_short_name: string;
      route_long_name: string;
      direction_id: number;
      ordered_stop_ids: string[];
    }>(
      `
      SELECT
        rp.pattern_id, rp.route_id, r.agency_id, a.agency_name, r.route_type,
        r.route_short_name, r.route_long_name,
        rp.direction_id, rp.ordered_stop_ids
      FROM route_patterns rp
      JOIN routes r ON r.city_id = rp.city_id AND r.route_id = rp.route_id
      JOIN agencies a ON a.city_id = r.city_id AND a.agency_id = r.agency_id
      WHERE rp.city_id = $1
      `,
      [cityId],
    );
    const transfersRes = await client.query<{
      from_stop_id: string;
      to_stop_id: string;
      straight_m: number;
    }>(
      `
      SELECT
        s1.stop_id AS from_stop_id,
        s2.stop_id AS to_stop_id,
        ST_Distance(s1.geom, s2.geom)::float8 AS straight_m
      FROM stops s1
      JOIN stops s2
        ON s1.city_id = s2.city_id
       AND s1.stop_id <> s2.stop_id
       AND ST_DWithin(s1.geom, s2.geom, 250)
      WHERE s1.city_id = $1
      `,
      [cityId],
    );

    const stops_by_id = new Map<string, SnapshotStop>();
    for (const s of stopsRes.rows) {
      stops_by_id.set(s.stop_id, s);
    }

    const calendars: SnapshotCalendar[] = calRes.rows.map((c) => {
      let mask = 0;
      if (c.monday) mask |= 1 << 0;
      if (c.tuesday) mask |= 1 << 1;
      if (c.wednesday) mask |= 1 << 2;
      if (c.thursday) mask |= 1 << 3;
      if (c.friday) mask |= 1 << 4;
      if (c.saturday) mask |= 1 << 5;
      if (c.sunday) mask |= 1 << 6;
      return {
        service_id: c.service_id,
        weekday_mask: mask,
        start_date: c.start_date,
        end_date: c.end_date,
      };
    });

    const calendar_dates: SnapshotCalendarDate[] = calDatesRes.rows.map((cd) => ({
      service_id: cd.service_id,
      service_date: cd.service_date,
      exception_type: cd.exception_type === 2 ? 2 : 1,
    }));

    // Map (route_id, direction_id, joined_stop_ids) -> pattern_idx
    const patterns: SnapshotPattern[] = [];
    const patterns_by_stop = new Map<string, Array<{ pattern_idx: number; stop_pos: number }>>();
    const patternLookup = new Map<string, number>();

    for (let i = 0; i < patternsRes.rows.length; i++) {
      const p = patternsRes.rows[i];
      patterns.push({
        pattern_id: p.pattern_id,
        route_id: p.route_id,
        agency_id: p.agency_id,
        agency_name: p.agency_name,
        route_type: p.route_type,
        route_short_name: p.route_short_name,
        route_long_name: p.route_long_name,
        direction_id: p.direction_id,
        stop_ids: p.ordered_stop_ids,
        trips: [],
      });
      patternLookup.set(`${p.route_id}|${p.direction_id}|${p.ordered_stop_ids.join(',')}`, i);
      for (let pos = 0; pos < p.ordered_stop_ids.length; pos++) {
        const sid = p.ordered_stop_ids[pos];
        const list = patterns_by_stop.get(sid) ?? [];
        list.push({ pattern_idx: i, stop_pos: pos });
        patterns_by_stop.set(sid, list);
      }
    }

    // Load all trips and their stop_times aggregated per trip_id (~47k rows instead of 1.36M rows)
    const tripsMetaRes = await client.query<{
      trip_id: string;
      route_id: string;
      service_id: string;
      direction_id: number;
    }>(
      'SELECT trip_id, route_id, service_id, direction_id FROM trips WHERE city_id = $1',
      [cityId],
    );
    tripCount = tripsMetaRes.rows.length;
    const tripMetaMap = new Map(tripsMetaRes.rows.map((t) => [t.trip_id, t]));

    const stRes = await client.query<{
      trip_id: string;
      stop_ids: string[];
      arrs: number[];
      deps: number[];
    }>(
      `
      SELECT
        trip_id,
        ARRAY_AGG(stop_id ORDER BY stop_sequence) AS stop_ids,
        ARRAY_AGG(arrival_secs ORDER BY stop_sequence) AS arrs,
        ARRAY_AGG(departure_secs ORDER BY stop_sequence) AS deps
      FROM stop_times
      WHERE city_id = $1
      GROUP BY trip_id
      `,
      [cityId],
    );

    for (const row of stRes.rows) {
      const meta = tripMetaMap.get(row.trip_id);
      if (!meta) continue;
      const pIdx = patternLookup.get(
        `${meta.route_id}|${meta.direction_id}|${row.stop_ids.join(',')}`,
      );
      if (pIdx === undefined) continue;
      patterns[pIdx].trips.push({
        trip_id: row.trip_id,
        service_id: meta.service_id,
        arrival_secs: Int32Array.from(row.arrs),
        departure_secs: Int32Array.from(row.deps),
      });
    }

    for (const p of patterns) {
      p.trips.sort((a, b) => (a.departure_secs[0] ?? 0) - (b.departure_secs[0] ?? 0));
    }

    const transfers_by_stop = new Map<string, TransferEdge[]>();
    for (const tr of transfersRes.rows) {
      const walk_meters = Math.round(tr.straight_m * WALK_DETOUR_FACTOR);
      const walk_seconds = Math.max(30, Math.round(walk_meters / WALK_SPEED_MPS));
      const list = transfers_by_stop.get(tr.from_stop_id) ?? [];
      list.push({ to_stop_id: tr.to_stop_id, walk_meters, walk_seconds });
      transfers_by_stop.set(tr.from_stop_id, list);
    }

    const snapshot: TimetableSnapshot = {
      city_id: cityId,
      loaded_at: new Date().toISOString(),
      stops_by_id,
      patterns,
      patterns_by_stop,
      calendars,
      calendar_dates,
      transfers_by_stop,
    };

    SNAPSHOT_CACHE.set(cityId, snapshot);
    const elapsedMs = Math.round(performance.now() - t0);
    logger.info(
      {
        cityId,
        stops: stops_by_id.size,
        patterns: patterns.length,
        trips: tripCount,
        elapsedMs,
      },
      'RAPTOR timetable snapshot hydrated',
    );
    return snapshot;
  } finally {
    await client.query('RESET work_mem').catch(() => {});
    await client.query('RESET statement_timeout').catch(() => {});
    client.release();
  }
}
