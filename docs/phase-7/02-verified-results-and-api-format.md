# 2. Verified Journey Results & API Response Format

**Endpoint:** `GET /api/journeys/search`  
**Verified Against:** `ztransit-postgis` (`mtc-gtfs-0.1`, `4,611` routes, `5,580` stops, `47,047` trips)

---

## 1. Request Parameters

| Parameter | Type | Required | Description |
| --- | --- | --- | --- |
| `city` | string | No (default `chennai`) | Active city partition ID |
| `originLat`, `originLon` | number | Conditional | Origin coordinates (required unless `originQuery` is provided) |
| `originQuery` | string | Conditional | Origin place/stop text resolved via `GeocodingService` |
| `destLat`, `destLon` | number | Conditional | Destination coordinates (required unless `destQuery` is provided) |
| `destQuery` | string | Conditional | Destination place/stop text |
| `date` | `YYYY-MM-DD` | No (default today) | Target travel date for service calendar matching |
| `departTime` | `HH:MM` | No | Preferred departure time (defaults to current IST if neither `departTime` nor `arriveTime` is set) |
| `arriveTime` | `HH:MM` | No | Arrival-time preference (`arriveBy`) |
| `maxTransfers` | `0..2` | No (default `2`) | Maximum bus-to-bus transfers |
| `sortBy` | enum | No (default `fastest`) | `fastest`, `fewest_transfers`, or `least_walking` |

---

## 2. Sample Verified Chennai Journey Response (`Chennai Central` → `T. Nagar`)

```json
{
  "meta": {
    "request_id": "req_7c14e902",
    "city": "chennai",
    "dataset_version": "mtc-gtfs-0.1",
    "last_verified_at": "2026-12-11T12:01:51.543Z",
    "live_tracking_available": false,
    "attribution": "Map data © OpenStreetMap contributors (ODbL). Chennai bus schedule data compiled from community MTC GTFS archive (IthuUngalSoththu / ChennaiGTFS)."
  },
  "data": {
    "status": "ok",
    "service_date": "2026-12-11",
    "sort_by": "fewest_transfers",
    "compute_ms": 257.4,
    "origin": { "lat": 13.0827, "lon": 80.2707, "label": "13.0827, 80.2707" },
    "destination": { "lat": 13.0418, "lon": 80.2341, "label": "13.0418, 80.2341" },
    "itineraries_count": 5,
    "itineraries": [
      {
        "id": "itin_1_t1",
        "total_duration_seconds": 2160,
        "duration_range_seconds": [1944, 2790],
        "total_walk_meters": 410,
        "total_wait_seconds": 360,
        "transfers": 1,
        "departure_time": "08:00:00",
        "arrival_time": "08:36:00",
        "provenance": "scheduled",
        "ranking": {
          "sort_by": "fewest_transfers",
          "rank": 1,
          "criteria_summary": "Sorted by fewest transfers ascending, then fastest duration, then least walking"
        },
        "legs": [
          {
            "mode": "WALK",
            "provenance": "estimated",
            "duration_seconds": 125,
            "distance_meters": 150,
            "geometry_type": "approximate_line"
          },
          {
            "mode": "BUS",
            "provenance": "scheduled",
            "duration_seconds": 780,
            "route_id": "...",
            "route_short_name": "...",
            "scheduled_departure": "08:06:00",
            "scheduled_arrival": "08:19:00",
            "wait_seconds": 235
          }
        ]
      }
    ]
  }
}
```

> Note: Every `BUS` leg carries `provenance: "scheduled"` backed by `mtc-gtfs-0.1`, while walking legs and traffic-adjusted upper bounds carry `provenance: "estimated"`. When no feasible path exists, `data.status` is `"no_route_found"` with `itineraries: []` and an explicit explanation.
