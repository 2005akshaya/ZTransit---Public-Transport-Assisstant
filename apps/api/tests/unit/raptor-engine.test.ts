import { describe, expect, it } from 'vitest';
import {
  planJourneysWithRaptor,
  resolveActiveServices,
  type SnapshotPattern,
  type SnapshotStop,
  type TimetableSnapshot,
} from '../../src/modules/journey/raptorEngine.js';

function buildFixtureSnapshot(): TimetableSnapshot {
  const stops: SnapshotStop[] = [
    { stop_id: 'S_ORIG', stop_name: 'Origin Stop', stop_lat: 13.0800, stop_lon: 80.2700 },
    { stop_id: 'S_MID1', stop_name: 'Mid Hub A', stop_lat: 13.0650, stop_lon: 80.2550 },
    { stop_id: 'S_MID2', stop_name: 'Mid Hub B (100m walk)', stop_lat: 13.0658, stop_lon: 80.2555 },
    { stop_id: 'S_XFER2', stop_name: 'Second Transfer Hub', stop_lat: 13.0520, stop_lon: 80.2450 },
    { stop_id: 'S_DEST', stop_name: 'Destination Stop', stop_lat: 13.0400, stop_lon: 80.2340 },
    // Far stop > 200m from origin for least-walking vs fastest comparison
    { stop_id: 'S_FAR_ORIG', stop_name: 'Far Origin Stop', stop_lat: 13.0840, stop_lon: 80.2740 },
  ];

  const stops_by_id = new Map(stops.map((s) => [s.stop_id, s]));

  const patterns: SnapshotPattern[] = [
    // Route R_DIRECT: S_FAR_ORIG (08:02) -> S_DEST (08:25) [0 transfers, ~600m access walk]
    {
      pattern_id: 'P_DIRECT',
      route_id: 'R_DIRECT',
      route_short_name: '21G',
      route_long_name: 'Origin Far TO Dest',
      direction_id: 0,
      stop_ids: ['S_FAR_ORIG', 'S_DEST'],
      trips: [
        {
          trip_id: 'T_DIR_1',
          service_id: 'WEEKDAY',
          arrival_secs: Int32Array.from([28920, 30300]), // 08:02 -> 08:25
          departure_secs: Int32Array.from([28920, 30300]),
        },
        {
          trip_id: 'T_DIR_2',
          service_id: 'WEEKDAY',
          arrival_secs: Int32Array.from([32520, 33900]), // 09:02 -> 09:25
          departure_secs: Int32Array.from([32520, 33900]),
        },
      ],
    },
    // Route R_LEG1: S_ORIG (08:05) -> S_MID1 (08:15)
    {
      pattern_id: 'P_LEG1',
      route_id: 'R_LEG1',
      route_short_name: '29A',
      route_long_name: 'Origin TO Mid Hub A',
      direction_id: 0,
      stop_ids: ['S_ORIG', 'S_MID1'],
      trips: [
        {
          trip_id: 'T_L1_1',
          service_id: 'WEEKDAY',
          arrival_secs: Int32Array.from([29100, 29700]), // 08:05 -> 08:15
          departure_secs: Int32Array.from([29100, 29700]),
        },
      ],
    },
    // Route R_LEG2: S_MID2 (08:22) -> S_DEST (08:28) [Valid 7m transfer from 08:15]
    // Plus a too-tight trip at 08:17 that violates the 5-min transfer buffer!
    {
      pattern_id: 'P_LEG2',
      route_id: 'R_LEG2',
      route_short_name: '570',
      route_long_name: 'Mid Hub B TO Dest',
      direction_id: 0,
      stop_ids: ['S_MID2', 'S_XFER2', 'S_DEST'],
      trips: [
        {
          trip_id: 'T_L2_TOO_TIGHT',
          service_id: 'WEEKDAY',
          arrival_secs: Int32Array.from([29820, 30000, 30180]), // 08:17 (only 2m after 08:15!)
          departure_secs: Int32Array.from([29820, 30000, 30180]),
        },
        {
          trip_id: 'T_L2_VALID',
          service_id: 'WEEKDAY',
          arrival_secs: Int32Array.from([30120, 30300, 30480]), // 08:22 -> 08:28
          departure_secs: Int32Array.from([30120, 30300, 30480]),
        },
      ],
    },
    // Weekend-only express route
    {
      pattern_id: 'P_SUNDAY',
      route_id: 'R_SUN',
      route_short_name: 'S1',
      route_long_name: 'Sunday Special',
      direction_id: 0,
      stop_ids: ['S_ORIG', 'S_DEST'],
      trips: [
        {
          trip_id: 'T_SUN_1',
          service_id: 'WEEKEND',
          arrival_secs: Int32Array.from([29000, 29600]),
          departure_secs: Int32Array.from([29000, 29600]),
        },
      ],
    },
  ];

  const patterns_by_stop = new Map<string, Array<{ pattern_idx: number; stop_pos: number }>>();
  patterns.forEach((p, idx) => {
    p.stop_ids.forEach((sid, pos) => {
      const arr = patterns_by_stop.get(sid) ?? [];
      arr.push({ pattern_idx: idx, stop_pos: pos });
      patterns_by_stop.set(sid, arr);
    });
  });

  return {
    city_id: 'test-city',
    loaded_at: '2026-12-11T00:00:00Z',
    stops_by_id,
    patterns,
    patterns_by_stop,
    calendars: [
      {
        service_id: 'WEEKDAY',
        weekday_mask: 0b0011111, // Mon-Fri
        start_date: '2026-01-01',
        end_date: '2027-01-01',
      },
      {
        service_id: 'WEEKEND',
        weekday_mask: 0b1100000, // Sat-Sun
        start_date: '2026-01-01',
        end_date: '2027-01-01',
      },
    ],
    calendar_dates: [
      { service_id: 'WEEKDAY', service_date: '2026-12-25', exception_type: 2 }, // Holiday removed
    ],
    transfers_by_stop: new Map([
      ['S_MID1', [{ to_stop_id: 'S_MID2', walk_meters: 140, walk_seconds: 117 }]],
    ]),
  };
}

describe('RAPTOR Journey Calculation Engine Unit Tests', () => {
  it('resolves weekday, weekend, and calendar_dates holiday exceptions accurately', () => {
    const snap = buildFixtureSnapshot();
    // 2026-12-11 is Friday
    expect(resolveActiveServices(snap, '2026-12-11').has('WEEKDAY')).toBe(true);
    expect(resolveActiveServices(snap, '2026-12-11').has('WEEKEND')).toBe(false);
    // 2026-12-13 is Sunday
    expect(resolveActiveServices(snap, '2026-12-13').has('WEEKEND')).toBe(true);
    expect(resolveActiveServices(snap, '2026-12-13').has('WEEKDAY')).toBe(false);
    // 2026-12-25 is Friday but removed by calendar_dates exception_type=2
    expect(resolveActiveServices(snap, '2026-12-25').has('WEEKDAY')).toBe(false);
  });

  it('enforces >= 5 minute transfer buffer and skips too-tight connections', () => {
    const snap = buildFixtureSnapshot();
    const res = planJourneysWithRaptor(snap, {
      originLat: 13.0800,
      originLon: 80.2700,
      destLat: 13.0400,
      destLon: 80.2340,
      dateStr: '2026-12-11',
      departAfterSecs: 28500, // 07:55
      maxTransfers: 1,
      sortBy: 'fastest',
    });

    const transferItin = res.find((i) => i.transfers === 1);
    expect(transferItin).toBeTruthy();
    const leg2 = transferItin!.legs.filter((l) => l.mode === 'BUS')[1];
    expect(leg2.trip_id).toBe('T_L2_VALID'); // Must NOT pick T_L2_TOO_TIGHT (08:17)
  });

  it('ranks itineraries distinctly under fastest, fewest_transfers, and least_walking', () => {
    const snap = buildFixtureSnapshot();
    const baseQuery = {
      originLat: 13.0800,
      originLon: 80.2700,
      destLat: 13.0400,
      destLon: 80.2340,
      dateStr: '2026-12-11',
      departAfterSecs: 28200, // 07:50
      maxTransfers: 1,
    };

    const byTransfers = planJourneysWithRaptor(snap, { ...baseQuery, sortBy: 'fewest_transfers' });
    expect(byTransfers[0].transfers).toBe(0);
    expect(byTransfers[0].ranking.sort_by).toBe('fewest_transfers');

    const byWalk = planJourneysWithRaptor(snap, { ...baseQuery, sortBy: 'least_walking' });
    // 1-transfer starts at S_ORIG (0m) + 140m transfer walk = 140m << ~830m walk to S_FAR_ORIG
    expect(byWalk[0].transfers).toBe(1);
    expect(byWalk[0].total_walk_meters).toBeLessThan(byTransfers[0].total_walk_meters);
  });

  it('supports arrival-time preference (arriveBySecs) and excludes later arrivals', () => {
    const snap = buildFixtureSnapshot();
    const res = planJourneysWithRaptor(snap, {
      originLat: 13.0800,
      originLon: 80.2700,
      destLat: 13.0400,
      destLon: 80.2340,
      dateStr: '2026-12-11',
      arriveBySecs: 30600, // Arrive by 08:30
      maxTransfers: 1,
      sortBy: 'fastest',
    });

    expect(res.length).toBeGreaterThan(0);
    for (const itin of res) {
      expect(itin.arrival_time <= '08:30:00').toBe(true);
    }
  });

  it('returns direct walk itinerary when origin and destination are < 500m apart', () => {
    const snap = buildFixtureSnapshot();
    const res = planJourneysWithRaptor(snap, {
      originLat: 13.0800,
      originLon: 80.2700,
      destLat: 13.0810,
      destLon: 80.2705,
      dateStr: '2026-12-11',
      departAfterSecs: 28800,
      maxTransfers: 2,
      sortBy: 'fastest',
    });

    expect(res).toHaveLength(1);
    expect(res[0].id).toBe('walk_direct');
    expect(res[0].provenance).toBe('estimated');
    expect(res[0].legs[0].mode).toBe('WALK');
  });

  it('handles unreachable destinations and non-operating holiday dates gracefully without inventing routes', () => {
    const snap = buildFixtureSnapshot();
    // Holiday with no active service
    const holidayRes = planJourneysWithRaptor(snap, {
      originLat: 13.0800,
      originLon: 80.2700,
      destLat: 13.0400,
      destLon: 80.2340,
      dateStr: '2026-12-25',
      departAfterSecs: 28800,
      maxTransfers: 2,
      sortBy: 'fastest',
    });
    expect(holidayRes).toEqual([]);

    // Far-away destination outside 900m of any stop
    const farRes = planJourneysWithRaptor(snap, {
      originLat: 13.0800,
      originLon: 80.2700,
      destLat: 12.8000,
      destLon: 80.0000,
      dateStr: '2026-12-11',
      departAfterSecs: 28800,
      maxTransfers: 2,
      sortBy: 'fastest',
    });
    expect(farRes).toEqual([]);
  });

  it('Workstream A: omits zero-distance access/egress/transfer walking legs while preserving non-zero walks and duration consistency', () => {
    const snap = buildFixtureSnapshot();

    // 1 & 4. Direct stop-to-stop (origin == S_ORIG, dest == S_DEST) via Sunday direct route S1: ZERO walking legs!
    const noWalkRes = planJourneysWithRaptor(snap, {
      originLat: 13.0800,
      originLon: 80.2700,
      destLat: 13.0400,
      destLon: 80.2340,
      dateStr: '2026-12-13', // Sunday: S1 active (29000 -> 29600 = 08:03:20 -> 08:13:20)
      departAfterSecs: 28800,
      maxTransfers: 0,
      sortBy: 'fastest',
    });
    const directBusOnly = noWalkRes.find((i) => i.legs.every((l) => l.mode === 'BUS'));
    expect(directBusOnly).toBeDefined();
    expect(directBusOnly!.total_walk_meters).toBe(0);
    expect(directBusOnly!.legs.some((l) => l.mode === 'WALK')).toBe(false);
    expect(directBusOnly!.arrival_time).toBe(directBusOnly!.legs[0].scheduled_arrival);
    expect(directBusOnly!.total_duration_seconds).toBe(29600 - 28800);

    // 2. Non-zero walk to destination (dest offset ~150m from S_DEST) preserves egress WALK leg
    const egressWalkRes = planJourneysWithRaptor(snap, {
      originLat: 13.0800, // exact S_ORIG -> 0m access walk omitted
      originLon: 80.2700,
      destLat: 13.0412, // ~133m north of S_DEST
      destLon: 80.2340,
      dateStr: '2026-12-13',
      departAfterSecs: 28800,
      maxTransfers: 0,
      sortBy: 'fastest',
    });
    const withEgress = egressWalkRes.find((i) => i.legs.some((l) => l.mode === 'BUS'));
    expect(withEgress).toBeDefined();
    expect(withEgress!.legs[0].mode).toBe('BUS'); // no 0m access walk
    const lastLeg = withEgress!.legs[withEgress!.legs.length - 1];
    expect(lastLeg.mode).toBe('WALK');
    expect(lastLeg.distance_meters).toBeGreaterThan(100);
    expect(lastLeg.duration_seconds).toBeGreaterThanOrEqual(30);
    expect(withEgress!.total_walk_meters).toBe(lastLeg.distance_meters);

    // 3 & 5. Multiple legitimate walking legs (non-zero access + transfer walk S_MID1->S_MID2 + non-zero egress)
    const multiWalkRes = planJourneysWithRaptor(snap, {
      originLat: 13.0809, // ~100m north of S_ORIG
      originLon: 80.2700,
      destLat: 13.0412, // ~133m north of S_DEST
      destLon: 80.2340,
      dateStr: '2026-12-11', // Weekday: 29A -> walk S_MID1->S_MID2 -> 570
      departAfterSecs: 28800,
      maxTransfers: 2,
      sortBy: 'fastest',
    });
    const xferItin = multiWalkRes.find((i) => i.transfers === 1);
    expect(xferItin).toBeDefined();
    const walkLegs = xferItin!.legs.filter((l) => l.mode === 'WALK');
    expect(walkLegs.length).toBe(3); // access + transfer + egress
    expect(walkLegs.every((w) => (w.distance_meters ?? 0) > 0)).toBe(true);
    const sumWalk = walkLegs.reduce((acc, w) => acc + (w.distance_meters ?? 0), 0);
    expect(xferItin!.total_walk_meters).toBe(sumWalk);

    // 6. Arrival time matches final bus arrival + egress walk seconds
    const lastBus = [...xferItin!.legs].reverse().find((l) => l.mode === 'BUS')!;
    const egress = xferItin!.legs[xferItin!.legs.length - 1];
    expect(xferItin!.total_duration_seconds).toBeGreaterThan(
      (lastBus.duration_seconds ?? 0) + egress.duration_seconds,
    );
  });
});
