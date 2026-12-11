# 1. Map Integration & Live Tracking Architecture

**Map Stack:** MapLibre GL JS + OpenFreeMap (`https://tiles.openfreemap.org/styles/liberty`)  
**Tracking Standard:** GTFS-RT (Capability-Gated per Agency / City)

---

## 1. Interactive Map & Rendering Efficiency (`TransitMap.tsx`)

1. **Single Map Instance Lifecycle:** `TransitMap` mounts one `maplibregl.Map` instance per view and updates GeoJSON sources in place (`setData(...)`) rather than destroying/re-creating the WebGL canvas on filter or hub changes.
2. **GPU-Accelerated Stop Layer:** Instead of creating dozens of heavy DOM `maplibregl.Marker` nodes, bus stops are rendered via a single WebGL GeoJSON `circle` layer (`ztransit-stops-src` / `ztransit-stops-circles`) with click-to-inspect popups—keeping mobile rendering smooth even with 35–100+ stops visible.
3. **Origin, Destination & Vehicle Pins:** Distinct DOM markers (`kind: 'origin' | 'destination' | 'vehicle'`) highlight trip endpoints (`#16a34a` green, `#dc2626` red) and genuine live buses (`#059669` emerald).
4. **Route & Walking Path Visualisation:**
   - **Bus Legs / Routes:** Solid `#1d4ed8` lines (or dashed stop-to-stop connectors when `shapes.txt` is absent in static GTFS).
   - **Walking Legs:** Dashed `#64748b` lines (`line-dasharray: [2, 2]`).
5. **Coordinate Validation (`geo.ts`):** Every marker and line vertex passes `isValidCoordinate(lat, lon)` (`Number.isFinite`, `lat ∈ [-90, 90]`, `lon ∈ [-180, 180]`, excluding `(0, 0)`) before reaching MapLibre `LngLatBounds` or `GeoJSON`.
6. **Tile Policy Compliance & Caching:**
   - Uses OpenFreeMap (commercial-friendly, zero API key, CORS `*`) with mandatory `© OpenStreetMap contributors (ODbL) via OpenFreeMap` attribution footer.
   - `MapPage` caches per-hub nearby stops (`hubCacheRef`) and route geometries (`routeCacheRef`) in memory so switching Chennai hubs or re-selecting routes avoids redundant `/api/stops/nearby` and `/api/routes/:id` calls.

---

## 2. Live Tracking Investigation & Honesty Rules

- **MTC Chennai Status:** Empirical Phase 3 verification confirmed **no official public GTFS-RT feed** exists for MTC Chennai (`mtcbus.tn.gov.in` is HTML-only; Mobility Database's India RT catalog lists only `in-delhi-delhi-buses-rt-vp-3669.json` for Delhi).
- **Zero-Fabrication Enforcement:**
  - `cities.supports_live_tracking` is `FALSE` for `chennai`.
  - `GET /api/vehicles?city=chennai` returns `200 OK` with `live_available: false, provenance: "unavailable", vehicles: []`.
  - `GET /api/vehicles/:id/location?city=chennai` returns `501 Not Implemented` with `live_available: false, provenance: "unavailable"`.
  - `LiveTrackingPage.tsx` never animates fake bus icons or labels static schedules as live.
- **Future/Enabled City Readiness (`gtfsRt.adapter.ts`):** When an agency with `supports_live_tracking = TRUE` is onboarded, `parseGtfsRtJsonVehicles` enforces coordinate validation, route/trip association, and strict freshness SLAs:
  - `<= 90 s` → `live`
  - `91–300 s` → `stale`
  - `> 300 s` or future clock skew `> 60 s` → suppressed.
