# Phase 7: ZTransit Journey Calculation Engine

This directory documents the **RAPTOR-based Time-Dependent Public Transport Journey Calculation Engine** implemented under [`apps/api/src/modules/journey/`](../../apps/api/src/modules/journey/raptorEngine.ts).

## Deliverables

| Deliverable | Location | Contents |
| --- | --- | --- |
| **1. Journey Calculation Engine** | [`raptorEngine.ts`](../../apps/api/src/modules/journey/raptorEngine.ts), [`timetableStore.ts`](../../apps/api/src/modules/journey/timetableStore.ts), [`journey.service.ts`](../../apps/api/src/modules/journey/journey.service.ts), [`journey.controller.ts`](../../apps/api/src/modules/journey/journey.controller.ts) | Time-dependent multi-criteria RAPTOR router, `TimetableSnapshot` hydrator, location resolution, walk-leg refinement, and ranking. |
| **2, 5 & 6. Algorithm Explanation, Edge Cases & Performance** | [`01-algorithm-and-architecture.md`](01-algorithm-and-architecture.md) | Evaluation of BFS, Dijkstra, Time-Dependent Shortest Path & RAPTOR; edge-case matrix; memory & latency benchmarks. |
| **3. Automated Unit & Integration Tests** | [`raptor-engine.test.ts`](../../apps/api/tests/unit/raptor-engine.test.ts), [`endpoints.test.ts`](../../apps/api/tests/integration/endpoints.test.ts) | Tests covering 0–2 transfers, `>= 5 min` buffer, Weekday/Weekend/Holiday calendars, `arriveBy`, `sortBy` ranking, `< 500 m` walk-only, and unreachable stops. |
| **4 & 7. Sample Verified Results & API Format** | [`02-verified-results-and-api-format.md`](02-verified-results-and-api-format.md) | Captured Chennai `mtc-gtfs-0.1` outputs, ranking examples, and `GET /api/journeys/search` response contract. |
