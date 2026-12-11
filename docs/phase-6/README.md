# Phase 6: ZTransit Backend Development

This directory documents the production-structured Node.js, Express, TypeScript, and PostgreSQL/PostGIS backend implemented under [`apps/api/`](../../apps/api/) and [`packages/shared/`](../../packages/shared/).

## Deliverables

| Deliverable | Location | Scope |
| --- | --- | --- |
| **1. Complete Backend Source Code** | [`apps/api/src/`](../../apps/api/src/app.ts), [`packages/shared/src/index.ts`](../../packages/shared/src/index.ts) | Modular monolith covering all 8 required services (`routes`, `stops`, `journey`, `schedules`, `geocoding`, `routing`, `tracking`, `health`) + `integrations` layer. |
| **2. Environment Configuration Template** | [`apps/api/.env.example`](../../apps/api/.env.example) | Zod-validated runtime configuration with isolated API keys & OSM User-Agent. |
| **3. Database Connection** | [`apps/api/src/db/pool.ts`](../../apps/api/src/db/pool.ts) | `pg.Pool` with parameterized queries, timeouts, and PostGIS health verification. |
| **4 & 5. REST Endpoints & External Integrations** | [`apps/api/src/modules/`](../../apps/api/src/modules/integrations/openrouteservice.adapter.ts) | All REST endpoints + genuine Nominatim (`1 RPS` mutex), Photon, HeiGIT ORS (daily quota + fallback), and gated GTFS-RT tracking. |
| **6. Error-Handling Middleware** | [`apps/api/src/middleware/errorHandler.ts`](../../apps/api/src/middleware/errorHandler.ts) | Centralized Zod + AppError + 404 + 500 JSON envelopes with Pino structured logging. |
| **7 & 8. Setup Guide & API Request Examples** | [`01-backend-setup-and-api-reference.md`](01-backend-setup-and-api-reference.md), [`postman/ZTransit-API.postman_collection.json`](../../postman/ZTransit-API.postman_collection.json) | Setup instructions, curl/JSON examples, and Postman collection. |
| **9. Automated Backend Tests** | [`apps/api/tests/`](../../apps/api/tests/integration/endpoints.test.ts) | Vitest + Supertest unit and live PostGIS integration test suites. |
