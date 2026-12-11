# Phase 9: Map and Live Tracking Integration

This directory documents the geospatial MapLibre + OpenFreeMap implementation and the capability-gated GTFS-RT live tracking integration for **ZTransit**.

## Deliverables

| Deliverable | Location | Contents |
| --- | --- | --- |
| **1, 2 & 3. Interactive Map, Stop Markers & Route Visualisation** | [`TransitMap.tsx`](../../apps/web/src/components/TransitMap.tsx), [`geo.ts`](../../apps/web/src/utils/geo.ts), [`MapPage.tsx`](../../apps/web/src/pages/MapPage.tsx) | GPU-accelerated GeoJSON stop circle layers, Origin/Destination/Vehicle pins, solid bus & dashed walk paths, route overlay, and coordinate validation. |
| **4 & 5. Live Tracking Integration & Data Freshness** | [`gtfsRt.adapter.ts`](../../apps/api/src/modules/integrations/gtfsRt.adapter.ts), [`tracking.service.ts`](../../apps/api/src/modules/tracking/tracking.service.ts), [`LiveTrackingPage.tsx`](../../apps/web/src/pages/LiveTrackingPage.tsx), [`ProvenanceBadge.tsx`](../../apps/web/src/components/ProvenanceBadge.tsx) | Capability-gated `GET /api/vehicles` & `/api/vehicles/:id/location`, freshness SLAs (`<=90s` Live, `91-300s` Stale, `>300s` suppressed), and honest Chennai unavailability UI. |
| **6. Map Integration Documentation** | [`01-map-and-live-tracking-integration.md`](01-map-and-live-tracking-integration.md) | Tile policy compliance, client-side caching, coordinate validation, and GTFS-RT investigation findings. |
| **7. Testing Report** | [`02-testing-report.md`](02-testing-report.md), [`tracking-and-geo.test.ts`](../../apps/api/tests/unit/tracking-and-geo.test.ts) | Automated test results (`24/24` passed) and build/typecheck verification. |
