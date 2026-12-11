import type { JourneyItinerary, JourneyLeg, JourneySortOption, TransportModeCode } from '@ztransit/shared';
import { haversineMeters } from '../integrations/openrouteservice.adapter.js';

export interface SnapshotStop {
  stop_id: string;
  stop_name: string;
  stop_lat: number;
  stop_lon: number;
}

export interface SnapshotTrip {
  trip_id: string;
  service_id: string;
  /** Parallel to pattern.stop_ids: arrival & departure seconds since service midnight */
  arrival_secs: Int32Array;
  departure_secs: Int32Array;
}

export interface SnapshotPattern {
  pattern_id: string;
  route_id: string;
  agency_id?: string;
  agency_name?: string;
  route_type?: number;
  route_short_name: string;
  route_long_name: string;
  direction_id: number;
  stop_ids: string[];
  /** Trips sorted ascending by departure_secs[0] */
  trips: SnapshotTrip[];
}

export function routeTypeToMode(routeType?: number): TransportModeCode {
  switch (routeType) {
    case 1:
      return 'METRO';
    case 2:
      return 'RAIL';
    case 4:
      return 'FERRY';
    default:
      return 'BUS';
  }
}

export interface SnapshotCalendar {
  service_id: string;
  weekday_mask: number; // bit 0 = Mon .. bit 6 = Sun
  start_date: string; // YYYY-MM-DD
  end_date: string; // YYYY-MM-DD
}

export interface SnapshotCalendarDate {
  service_id: string;
  service_date: string; // YYYY-MM-DD
  exception_type: 1 | 2;
}

export interface TransferEdge {
  to_stop_id: string;
  walk_meters: number;
  walk_seconds: number;
}

export interface TimetableSnapshot {
  city_id: string;
  loaded_at: string;
  stops_by_id: Map<string, SnapshotStop>;
  patterns: SnapshotPattern[];
  /** stop_id -> list of { pattern_idx, stop_pos } */
  patterns_by_stop: Map<string, Array<{ pattern_idx: number; stop_pos: number }>>;
  calendars: SnapshotCalendar[];
  calendar_dates: SnapshotCalendarDate[];
  transfers_by_stop: Map<string, TransferEdge[]>;
}

export interface RaptorQuery {
  originLat: number;
  originLon: number;
  destLat: number;
  destLon: number;
  dateStr: string;
  departAfterSecs?: number;
  arriveBySecs?: number;
  maxTransfers: number;
  sortBy: JourneySortOption;
  maxResults?: number;
}

export const WALK_SPEED_MPS = 1.2;
export const WALK_DETOUR_FACTOR = 1.35;
export const MIN_TRANSFER_BUFFER_SECS = 300; // 5 minutes

export function secsToGtfsTime(totalSecs: number): string {
  const s = Math.max(0, Math.round(totalSecs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

export function estimateWalk(
  fromLat: number,
  fromLon: number,
  toLat: number,
  toLon: number,
): { distance_meters: number; duration_seconds: number } {
  const straight = haversineMeters(fromLat, fromLon, toLat, toLon);
  const distance_meters = Math.round(straight * WALK_DETOUR_FACTOR);
  const duration_seconds = Math.max(30, Math.round(distance_meters / WALK_SPEED_MPS));
  return { distance_meters, duration_seconds };
}

/**
 * Resolves active service_ids for a YYYY-MM-DD date respecting calendars + calendar_dates.
 */
export function resolveActiveServices(
  snapshot: TimetableSnapshot,
  dateStr: string,
): Set<string> {
  const active = new Set<string>();
  const dt = new Date(`${dateStr}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return active;
  // JS getUTCDay(): 0=Sun..6=Sat -> map to 0=Mon..6=Sun
  const isoDayIdx = (dt.getUTCDay() + 6) % 7;
  const dayBit = 1 << isoDayIdx;

  for (const cal of snapshot.calendars) {
    if (dateStr >= cal.start_date && dateStr <= cal.end_date && (cal.weekday_mask & dayBit) !== 0) {
      active.add(cal.service_id);
    }
  }
  for (const ex of snapshot.calendar_dates) {
    if (ex.service_date === dateStr) {
      if (ex.exception_type === 1) active.add(ex.service_id);
      else if (ex.exception_type === 2) active.delete(ex.service_id);
    }
  }
  return active;
}

export function findNearbySnapshotStops(
  snapshot: TimetableSnapshot,
  lat: number,
  lon: number,
  radiusMeters: number,
  limit: number,
): Array<{ stop: SnapshotStop; walk_meters: number; walk_seconds: number }> {
  const candidates: Array<{ stop: SnapshotStop; straight: number }> = [];
  // Rough degree prefilter (~0.015 deg ~ 1.6km) to avoid trig on all 5,580 stops
  const latDelta = radiusMeters / 110_574 + 0.002;
  const lonDelta = radiusMeters / 108_000 + 0.002;

  for (const stop of snapshot.stops_by_id.values()) {
    if (
      Math.abs(stop.stop_lat - lat) > latDelta ||
      Math.abs(stop.stop_lon - lon) > lonDelta
    ) {
      continue;
    }
    const straight = haversineMeters(lat, lon, stop.stop_lat, stop.stop_lon);
    if (straight <= radiusMeters) {
      candidates.push({ stop, straight });
    }
  }

  candidates.sort((a, b) => a.straight - b.straight);
  return candidates.slice(0, limit).map((c) => {
    const walk_meters = Math.round(c.straight * WALK_DETOUR_FACTOR);
    const walk_seconds =
      walk_meters === 0 ? 0 : Math.max(30, Math.round(walk_meters / WALK_SPEED_MPS));
    return { stop: c.stop, walk_meters, walk_seconds };
  });
}

interface ParentPtr {
  round: number;
  mode: 'ACCESS' | 'BUS' | 'TRANSFER';
  prev_stop_id: string | null;
  pattern_idx?: number;
  trip?: SnapshotTrip;
  board_pos?: number;
  alight_pos?: number;
  board_secs?: number;
  alight_secs?: number;
  walk_meters?: number;
  walk_seconds?: number;
}

/**
 * Forward Time-Dependent RAPTOR router over a validated TimetableSnapshot.
 * Computes 0..maxTransfers itineraries starting at or after departAfterSecs.
 */
function runForwardRaptor(
  snapshot: TimetableSnapshot,
  originStops: Array<{ stop: SnapshotStop; walk_meters: number; walk_seconds: number }>,
  destStops: Array<{ stop: SnapshotStop; walk_meters: number; walk_seconds: number }>,
  activeServices: Set<string>,
  departAfterSecs: number,
  maxTransfers: number,
): Array<{
  itinerary: Omit<JourneyItinerary, 'id' | 'ranking'>;
}> {
  const maxRounds = Math.min(3, Math.max(1, maxTransfers + 1)); // 1..3 bus rounds
  const destWalkMap = new Map(destStops.map((d) => [d.stop.stop_id, d]));

  // bestArrival[stop_id] across all rounds so far
  const bestArrival = new Map<string, number>();
  // labels[round][stop_id] = { arrivalSecs, ptr }
  const labels: Array<Map<string, { arrivalSecs: number; ptr: ParentPtr }>> = Array.from(
    { length: maxRounds + 1 },
    () => new Map(),
  );

  let markedStops = new Set<string>();
  for (const o of originStops) {
    const arr = departAfterSecs + o.walk_seconds;
    bestArrival.set(o.stop.stop_id, arr);
    labels[0].set(o.stop.stop_id, {
      arrivalSecs: arr,
      ptr: {
        round: 0,
        mode: 'ACCESS',
        prev_stop_id: null,
        walk_meters: o.walk_meters,
        walk_seconds: o.walk_seconds,
      },
    });
    markedStops.add(o.stop.stop_id);
  }

  const results: Array<{ itinerary: Omit<JourneyItinerary, 'id' | 'ranking'> }> = [];
  const seenSignatures = new Set<string>();

  for (let round = 1; round <= maxRounds; round++) {
    if (markedStops.size === 0) break;

    // 1. Collect (pattern_idx -> earliest marked stop_pos)
    const queue = new Map<number, number>();
    for (const stopId of markedStops) {
      const entries = snapshot.patterns_by_stop.get(stopId);
      if (!entries) continue;
      for (const { pattern_idx, stop_pos } of entries) {
        const existing = queue.get(pattern_idx);
        if (existing === undefined || stop_pos < existing) {
          queue.set(pattern_idx, stop_pos);
        }
      }
    }

    const newlyMarked = new Set<string>();

    // 2. Scan each candidate route pattern in boarding order
    for (const [patternIdx, startPos] of queue.entries()) {
      const pattern = snapshot.patterns[patternIdx];
      let activeTrip: SnapshotTrip | null = null;
      let boardPos = -1;
      let boardSecs = 0;

      for (let pos = startPos; pos < pattern.stop_ids.length; pos++) {
        const stopId = pattern.stop_ids[pos];

        // If on a trip, try to alight at stopId
        if (activeTrip !== null && pos > boardPos) {
          const arrSecs = activeTrip.arrival_secs[pos];
          const isDest = destWalkMap.has(stopId);
          const roundBest = labels[round].get(stopId)?.arrivalSecs ?? Infinity;
          const prevBest = isDest ? roundBest : (bestArrival.get(stopId) ?? Infinity);
          if (arrSecs < prevBest && arrSecs - departAfterSecs <= 4 * 3600) {
            if (!isDest || arrSecs < (bestArrival.get(stopId) ?? Infinity)) {
              bestArrival.set(stopId, arrSecs);
            }
            labels[round].set(stopId, {
              arrivalSecs: arrSecs,
              ptr: {
                round,
                mode: 'BUS',
                prev_stop_id: pattern.stop_ids[boardPos],
                pattern_idx: patternIdx,
                trip: activeTrip,
                board_pos: boardPos,
                alight_pos: pos,
                board_secs: boardSecs,
                alight_secs: arrSecs,
              },
            });
            newlyMarked.add(stopId);
          }
        }

        // Check if we can board an earlier (or first) trip at stopId from previous round
        const prevRoundLabel = labels[round - 1].get(stopId);
        if (prevRoundLabel !== undefined) {
          const minBoardTime =
            round === 1
              ? prevRoundLabel.arrivalSecs
              : prevRoundLabel.arrivalSecs + MIN_TRANSFER_BUFFER_SECS;

          const currentTripDep = activeTrip !== null ? activeTrip.departure_secs[pos] : Infinity;
          if (minBoardTime <= currentTripDep) {
            // Find earliest active trip departing >= minBoardTime at pos
            for (const candTrip of pattern.trips) {
              if (!activeServices.has(candTrip.service_id)) continue;
              const dep = candTrip.departure_secs[pos];
              if (dep >= minBoardTime && dep < currentTripDep && dep <= departAfterSecs + 7200) {
                activeTrip = candTrip;
                boardPos = pos;
                boardSecs = dep;
                break; // trips are sorted by departure time
              }
            }
          }
        }
      }
    }

    // 3. Relax footpath transfers from newlyMarked stops
    const transferMarked = new Set<string>(newlyMarked);
    for (const stopId of newlyMarked) {
      const busLabel = labels[round].get(stopId);
      if (!busLabel) continue;
      const transfers = snapshot.transfers_by_stop.get(stopId);
      if (!transfers) continue;

      for (const edge of transfers) {
        const arrAfterWalk = busLabel.arrivalSecs + edge.walk_seconds;
        const prevBest = bestArrival.get(edge.to_stop_id) ?? Infinity;
        if (arrAfterWalk < prevBest) {
          bestArrival.set(edge.to_stop_id, arrAfterWalk);
          labels[round].set(edge.to_stop_id, {
            arrivalSecs: arrAfterWalk,
            ptr: {
              round,
              mode: 'TRANSFER',
              prev_stop_id: stopId,
              walk_meters: edge.walk_meters,
              walk_seconds: edge.walk_seconds,
            },
          });
          transferMarked.add(edge.to_stop_id);
        }
      }
    }

    // 4. Reconstruct any destination-reaching itineraries discovered in this round
    for (const [destStopId, destWalk] of destWalkMap.entries()) {
      const destLabel = labels[round].get(destStopId);
      if (!destLabel) continue;

      const reconstructed = reconstructItinerary(
        snapshot,
        labels,
        round,
        destStopId,
        destWalk,
        departAfterSecs,
      );
      if (!reconstructed) continue;

      const sig = reconstructed.legs
        .map((l) => (l.mode === 'BUS' ? `${l.route_id}:${l.from_stop?.stop_id}->${l.to_stop?.stop_id}` : 'W'))
        .join('|');
      if (!seenSignatures.has(sig)) {
        seenSignatures.add(sig);
        results.push({ itinerary: reconstructed });
      }
    }

    markedStops = transferMarked;
  }

  return results;
}

function reconstructItinerary(
  snapshot: TimetableSnapshot,
  labels: Array<Map<string, { arrivalSecs: number; ptr: ParentPtr }>>,
  finalRound: number,
  destStopId: string,
  destWalk: { stop: SnapshotStop; walk_meters: number; walk_seconds: number },
  queryStartSecs: number,
): Omit<JourneyItinerary, 'id' | 'ranking'> | null {
  const reversedChain: ParentPtr[] = [];
  let curRound = finalRound;
  let curStop: string | null = destStopId;

  while (curStop !== null && curRound >= 0) {
    const entry = labels[curRound].get(curStop);
    if (!entry) return null;
    reversedChain.push(entry.ptr);
    if (entry.ptr.mode === 'ACCESS') break;
    if (entry.ptr.mode === 'BUS') {
      curRound -= 1;
    }
    curStop = entry.ptr.prev_stop_id;
  }

  const chain = reversedChain.reverse();
  if (chain.length === 0 || chain[0].mode !== 'ACCESS') return null;

  const legs: JourneyLeg[] = [];
  let totalWalkMeters = 0;
  let totalWaitSecs = 0;
  let totalBusSecs = 0;
  let busLegsCount = 0;

  // Access walk leg (omit when origin coincides with boarding stop: walk_meters === 0)
  const access = chain[0];
  const accessWalkM = access.walk_meters ?? 0;
  const accessWalkS = accessWalkM === 0 ? 0 : (access.walk_seconds ?? 30);
  const firstStopId =
    chain[1]?.mode === 'BUS' && chain[1].pattern_idx !== undefined && chain[1].board_pos !== undefined
      ? snapshot.patterns[chain[1].pattern_idx].stop_ids[chain[1].board_pos]
      : destStopId;
  const firstStop = snapshot.stops_by_id.get(firstStopId);
  if (!firstStop) return null;

  if (accessWalkM > 0) {
    totalWalkMeters += accessWalkM;
    legs.push({
      mode: 'WALK',
      provenance: 'estimated',
      duration_seconds: accessWalkS,
      distance_meters: accessWalkM,
      geometry_type: 'approximate_line',
    });
  }

  let prevFinishSecs = queryStartSecs + accessWalkS;

  for (let i = 1; i < chain.length; i++) {
    const step = chain[i];
    if (step.mode === 'BUS' && step.pattern_idx !== undefined && step.trip) {
      const pattern = snapshot.patterns[step.pattern_idx];
      const bPos = step.board_pos ?? 0;
      const aPos = step.alight_pos ?? 0;
      const fromStop = snapshot.stops_by_id.get(pattern.stop_ids[bPos]);
      const toStop = snapshot.stops_by_id.get(pattern.stop_ids[aPos]);
      if (!fromStop || !toStop) return null;

      const depSecs = step.board_secs ?? 0;
      const arrSecs = step.alight_secs ?? 0;
      const waitSecs = Math.max(0, depSecs - prevFinishSecs);
      const rideSecs = Math.max(60, arrSecs - depSecs);

      totalWaitSecs += waitSecs;
      totalBusSecs += rideSecs;
      busLegsCount += 1;

      legs.push({
        mode: routeTypeToMode(pattern.route_type),
        provenance: 'scheduled',
        duration_seconds: rideSecs,
        ...(pattern.agency_id ? { agency_id: pattern.agency_id } : {}),
        ...(pattern.agency_name ? { agency_name: pattern.agency_name } : {}),
        ...(pattern.route_type !== undefined ? { route_type: pattern.route_type } : {}),
        route_id: pattern.route_id,
        route_short_name: pattern.route_short_name,
        route_long_name: pattern.route_long_name,
        trip_id: step.trip.trip_id,
        from_stop: {
          stop_id: fromStop.stop_id,
          stop_name: fromStop.stop_name,
          stop_lat: fromStop.stop_lat,
          stop_lon: fromStop.stop_lon,
        },
        to_stop: {
          stop_id: toStop.stop_id,
          stop_name: toStop.stop_name,
          stop_lat: toStop.stop_lat,
          stop_lon: toStop.stop_lon,
        },
        scheduled_departure: secsToGtfsTime(depSecs),
        scheduled_arrival: secsToGtfsTime(arrSecs),
        wait_seconds: waitSecs,
        intermediate_stops_count: Math.max(0, aPos - bPos - 1),
      });

      prevFinishSecs = arrSecs;
    } else if (step.mode === 'TRANSFER') {
      const wM = step.walk_meters ?? 50;
      const wS = wM === 0 ? 0 : (step.walk_seconds ?? 45);
      if (wM > 0) {
        totalWalkMeters += wM;
        legs.push({
          mode: 'WALK',
          provenance: 'estimated',
          duration_seconds: wS,
          distance_meters: wM,
          geometry_type: 'approximate_line',
        });
      }
      prevFinishSecs += wS;
    }
  }

  // Egress walk leg (omit when passenger alights directly at destination stop: walk_meters === 0)
  const egressWalkM = destWalk.walk_meters;
  const egressWalkS = egressWalkM === 0 ? 0 : destWalk.walk_seconds;
  if (egressWalkM > 0) {
    totalWalkMeters += egressWalkM;
    legs.push({
      mode: 'WALK',
      provenance: 'estimated',
      duration_seconds: egressWalkS,
      distance_meters: egressWalkM,
      geometry_type: 'approximate_line',
    });
  }

  const finalArrivalSecs = prevFinishSecs + egressWalkS;
  const totalDuration = Math.max(60, finalArrivalSecs - queryStartSecs);

  return {
    total_duration_seconds: totalDuration,
    duration_range_seconds: [
      Math.round(totalDuration * 0.9),
      Math.round(totalDuration + totalBusSecs * 0.35),
    ],
    total_walk_meters: totalWalkMeters,
    total_wait_seconds: totalWaitSecs,
    transfers: Math.max(0, busLegsCount - 1),
    departure_time: secsToGtfsTime(queryStartSecs),
    arrival_time: secsToGtfsTime(finalArrivalSecs),
    provenance: 'scheduled',
    legs,
  };
}

/**
 * Multi-criteria ranking comparator.
 */
export function rankItineraries(
  candidates: Array<{ itinerary: Omit<JourneyItinerary, 'id' | 'ranking'> }>,
  sortBy: JourneySortOption,
  maxResults = 5,
): JourneyItinerary[] {
  const sorted = [...candidates].sort((a, b) => {
    const x = a.itinerary;
    const y = b.itinerary;
    if (sortBy === 'fewest_transfers') {
      return (
        x.transfers - y.transfers ||
        x.total_duration_seconds - y.total_duration_seconds ||
        x.total_walk_meters - y.total_walk_meters
      );
    }
    if (sortBy === 'least_walking') {
      return (
        x.total_walk_meters - y.total_walk_meters ||
        x.total_duration_seconds - y.total_duration_seconds ||
        x.transfers - y.transfers
      );
    }
    // Default: 'fastest'
    return (
      x.total_duration_seconds - y.total_duration_seconds ||
      x.transfers - y.transfers ||
      x.total_walk_meters - y.total_walk_meters
    );
  });

  const criteriaLabels: Record<JourneySortOption, string> = {
    fastest: 'Sorted by total duration ascending, then fewest transfers, then least walking',
    fewest_transfers: 'Sorted by fewest transfers ascending, then fastest duration, then least walking',
    least_walking: 'Sorted by least walking distance ascending, then fastest duration, then fewest transfers',
  };

  return sorted.slice(0, maxResults).map((item, idx) => ({
    ...item.itinerary,
    id: `itin_${idx + 1}_t${item.itinerary.transfers}`,
    ranking: {
      sort_by: sortBy,
      rank: idx + 1,
      criteria_summary: criteriaLabels[sortBy],
    },
  }));
}

/**
 * Main entry point for RAPTOR journey calculation over a TimetableSnapshot.
 * Handles direct walks (<500m), departAfter forward search, and arriveBy window search.
 */
export function planJourneysWithRaptor(
  snapshot: TimetableSnapshot,
  query: RaptorQuery,
): JourneyItinerary[] {
  const straightMeters = haversineMeters(
    query.originLat,
    query.originLon,
    query.destLat,
    query.destLon,
  );

  if (straightMeters < 500) {
    const walk = estimateWalk(query.originLat, query.originLon, query.destLat, query.destLon);
    const startSecs = query.departAfterSecs ?? (query.arriveBySecs ? Math.max(0, query.arriveBySecs - walk.duration_seconds) : 28800);
    return [
      {
        id: 'walk_direct',
        total_duration_seconds: walk.duration_seconds,
        duration_range_seconds: [
          Math.round(walk.duration_seconds * 0.9),
          Math.round(walk.duration_seconds * 1.15),
        ],
        total_walk_meters: walk.distance_meters,
        total_wait_seconds: 0,
        transfers: 0,
        departure_time: secsToGtfsTime(startSecs),
        arrival_time: secsToGtfsTime(startSecs + walk.duration_seconds),
        provenance: 'estimated',
        ranking: {
          sort_by: query.sortBy,
          rank: 1,
          criteria_summary: 'Origin and destination are within 500m walking distance',
        },
        legs: [
          {
            mode: 'WALK',
            provenance: 'estimated',
            duration_seconds: walk.duration_seconds,
            distance_meters: walk.distance_meters,
            geometry_type: 'approximate_line',
            geometry: {
              type: 'LineString',
              coordinates: [
                [query.originLon, query.originLat],
                [query.destLon, query.destLat],
              ],
            },
          },
        ],
      },
    ];
  }

  const originStops = findNearbySnapshotStops(snapshot, query.originLat, query.originLon, 900, 8);
  const destStops = findNearbySnapshotStops(snapshot, query.destLat, query.destLon, 900, 8);
  if (originStops.length === 0 || destStops.length === 0) {
    return [];
  }

  const activeServices = resolveActiveServices(snapshot, query.dateStr);
  if (activeServices.size === 0) {
    return [];
  }

  let rawCandidates: Array<{ itinerary: Omit<JourneyItinerary, 'id' | 'ranking'> }> = [];

  if (query.arriveBySecs !== undefined && query.departAfterSecs === undefined) {
    // Arrival-time preference: probe departure windows backwards from (arriveBy - 15m .. arriveBy - 120m)
    // and retain itineraries whose arrival_time <= arriveBySecs, preferring latest departure / best criteria
    const offsets = [1800, 2700, 3600, 5400, 7200];
    const seen = new Set<string>();
    for (const offset of offsets) {
      const depStart = Math.max(0, query.arriveBySecs - offset);
      const batch = runForwardRaptor(
        snapshot,
        originStops,
        destStops,
        activeServices,
        depStart,
        query.maxTransfers,
      );
      for (const item of batch) {
        const [ah, am, as] = item.itinerary.arrival_time.split(':').map(Number);
        const arrSecs = ah * 3600 + am * 60 + as;
        if (arrSecs <= query.arriveBySecs) {
          const key = `${item.itinerary.departure_time}|${item.itinerary.legs.map((l) => l.route_id ?? 'W').join('-')}`;
          if (!seen.has(key)) {
            seen.add(key);
            rawCandidates.push(item);
          }
        }
      }
    }
  } else {
    const departSecs = query.departAfterSecs ?? 28800;
    rawCandidates = runForwardRaptor(
      snapshot,
      originStops,
      destStops,
      activeServices,
      departSecs,
      query.maxTransfers,
    );
  }

  return rankItineraries(rawCandidates, query.sortBy, query.maxResults ?? 5);
}
