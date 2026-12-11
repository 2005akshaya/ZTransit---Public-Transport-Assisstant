# 1. Journey Calculation Algorithm, Edge Cases & Performance

**Engine:** Time-Dependent Multi-Criteria RAPTOR (`raptorEngine.ts`)  
**Dataset:** Verified Chennai MTC GTFS (`4,611` routes, `5,580` stops, `47,047` trips, `1,360,443` `stop_times`, `3,934` directional patterns)

---

## 1. Algorithm Evaluation & Selection

| Algorithm | How It Works | Verdict for ZTransit |
| --- | --- | --- |
| **Breadth-First Search (BFS)** | Explores unweighted stop-to-stop hops in $O(V + E)$. | **Rejected.** Ignores departure schedules, transfer wait times, and operating calendars—often recommending non-existent midnight transfers or slower paths. |
| **Static Dijkstra's Algorithm** | Shortest path on a static weighted graph using average edge times. | **Rejected.** Bus travel is **time-dependent** (a 10:00 AM transfer differs from a 06:00 AM transfer; a 2-minute transfer is invalid if the next bus leaves in 1 minute). Expanding every `(stop, time)` into a time-expanded DAG explodes node count to >1.4M nodes. |
| **Time-Dependent Shortest Path (TDSP)** | Dijkstra where edge cost is a function `f(t)` of departure time. | **Partial.** Good for single-criterion earliest arrival, but awkward for optimizing **transfers** (`0` vs `1` vs `2`) and **walking distance** simultaneously. |
| **Multi-Criteria RAPTOR (Round-Based Public Transit Router)** | **Selected.** Operates directly on route patterns (`3,934`) and sorted `Int32Array` trip timetables in `K` rounds (Round 1 = 0 transfers, Round 2 = 1 transfer, Round 3 = 2 transfers) without building a giant time-expanded graph. | **Optimal Fit.** Natively models `direction_id` stop sequences, `calendars` + `calendar_dates`, `>= 5 min (300s)` transfer buffers, and preserves per-round Pareto candidates for `fastest`, `fewest_transfers`, and `least_walking` ranking. |

---

## 2. Ten-Step Journey Calculation Pipeline

1. **Location Resolution (`journey.service.ts`):** Accepts `(originLat, originLon)` / `(destLat, destLon)` directly or resolves `originQuery` / `destQuery` via `GeocodingService` (local verified stops + Photon/Nominatim).
2. **Walk-Only Short-Circuit (`< 500 m`):** If straight-line distance `< 500 m`, returns a single `WALK` itinerary immediately (`provenance: "estimated"`).
3. **Nearby Source Stop Identification:** `findNearbySnapshotStops` scans stops within `900 m` (degree prefilter + Haversine), taking the closest `8` stops with `1.35x` street-detour walk estimates at `1.2 m/s`.
4. **Nearby Destination Stop Identification:** Same `900 m` / `8`-stop selection around destination.
5. **Service Calendar Matching (`resolveActiveServices`):** Evaluates `calendars` (`Mon–Sun` bitmask + `start_date..end_date`) and `calendar_dates` (`exception_type 1 = added, 2 = removed`) for the requested IST date.
6. **Direct Bus Route Identification (Round 1):** Scans all route patterns serving marked origin stops in boarding order (`boardPos < alightPos` strictly enforced).
7. **Transfer Identification (Rounds 2–3):** Relaxes precomputed `transfers_by_stop` (`<= 250 m` via PostGIS `ST_DWithin`) enforcing `boardTime >= alightTime + 300s` (`5 min` transfer buffer) + transfer walk duration.
8. **Arrival-Time Preference (`arriveTime`):** Probes candidate departure windows (`-30m`, `-45m`, `-60m`, `-90m`, `-120m` before `arriveBySecs`) and retains itineraries arriving `<= arriveBySecs`.
9. **Duration Estimation & Walk-Leg Refinement:** Computes leg-by-leg wait, ride, and walk times; attaches `duration_range_seconds` (`[0.9x, total + 0.35 * busRideSecs]`) to reflect Chennai traffic uncertainty without live GPS; refines walk GeoJSON geometries via `RoutingService` (HeiGIT ORS or heuristic fallback).
10. **Transparent Multi-Criteria Ranking (`rankItineraries`):**
    - `fastest`: `total_duration_seconds ASC → transfers ASC → total_walk_meters ASC`
    - `fewest_transfers`: `transfers ASC → total_duration_seconds ASC → total_walk_meters ASC`
    - `least_walking`: `total_walk_meters ASC → total_duration_seconds ASC → transfers ASC`

---

## 3. Edge-Case Handling

| Edge Case | Engine Behavior |
| --- | --- |
| **Origin & Destination `< 500 m` apart** | Returns single `WALK` itinerary (`id: "walk_direct"`, `provenance: "estimated"`). |
| **No stops within `900 m` of origin or destination** | Returns `200 OK` with `status: "no_route_found"`, `itineraries: []`, and explanatory `message`—never invents stops or routes. |
| **Holiday / Non-operating service date** | `resolveActiveServices` returns empty set → returns `no_route_found` gracefully. |
| **Tight transfer (`< 5 min + walk_time`)** | Strictly rejected by `minBoardTime = arrivalSecs + MIN_TRANSFER_BUFFER_SECS` (`300 s`). |
| **Invalid time or coordinates** | Rejected at Express gateway by Zod (`400 VALIDATION_ERROR`). |
| **Unresolvable text location** | Returns `404 NOT_FOUND` (`Location could not be resolved`). |

---

## 4. Performance Considerations

- **Memory Footprint:** `47,047` trips × `~29` stops average stored as `Int32Array` (`arrival_secs`, `departure_secs`) inside `3,934` `SnapshotPattern` objects uses ~15–25 MB for typed arrays plus stop/index maps (~80–120 MB total Node.js heap).
- **Cold Hydration vs. Warm Query Latency (Measured on `mtc-gtfs-0.1`):**
  - Cold PostgreSQL `TimetableSnapshot` hydration: `~20.4 s` (runs once in background at server boot via `server.ts`).
  - Warm RAPTOR `departTime` query: **`~257 ms`** (down from `2,122–3,271 ms` with Phase 6 SQL joins!).
  - Warm RAPTOR `arriveTime` query (5 departure windows): **`~818 ms`**.
