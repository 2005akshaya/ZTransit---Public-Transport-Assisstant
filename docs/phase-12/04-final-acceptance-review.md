# ZTransit Phase 12: Final Acceptance Review

## 1. Deliverable Status Summary

| # | Deliverable | Status | Location / Evidence | Honest Notes |
|---|---|---|---|---|
| 1 | **Working Deployed Application** | **Build & Local Runtime Verified; Cloud Push Pending User Accounts** | `apps/api/Dockerfile`, `apps/web/vercel.json`, `apps/web/.env.example`, `docs/phase-12/01-hosting-evaluation-and-deployment-guide.md` | Production builds (`npm run typecheck`, `build:api`, `build:web`) and local Docker PostGIS + Express + Vite stack are verified. Live cloud deployment (e.g., Cloudflare Pages + Render) requires user-authenticated cloud provider accounts. |
| 2 | **GitHub Repository** | **Local Git Ready (`main`)** | `d:\ZTransit\.git`, `.gitignore`, `README.md` | Clean `main` branch with `.gitignore` excluding `.env`, `node_modules`, `.venv`, `__pycache__`, and `.zip` archives. Needs `git remote add origin` + `git push -u origin main` by user. |
| 3 | **API Documentation** | **Complete** | `docs/phase-11/01-api-integrations-documentation.md`, `README.md` | Covers all internal REST endpoints and 12-point documentation for Nominatim, Photon, OpenRouteService, OpenFreeMap, and GTFS. |
| 4 | **Postman Collection** | **Complete** | `postman/ZTransit-API.postman_collection.json`, `postman/ZTransit-Local.postman_environment.json` | Importable collection with assertions for positive and negative scenarios. |
| 5 | **Architecture Diagrams** | **Complete** | `README.md`, `docs/phase-4/`, `docs/phase-5/` | Mermaid system architecture, component workflow, and PostGIS ER schema documented. |
| 6 | **Testing Evidence** | **Verified (`30/30` Passing)** | `apps/api/tests/`, `docs/phase-10/02-qa-and-test-results-report.md`, `poc/output/` | `npm run test:api` passes `30/30` tests across 5 suites (RAPTOR unit, adapter/validation unit, external API resilience unit, tracking/geo unit, and live PostGIS/OSM integration). |
| 7 | **Project Demonstration Script** | **Complete** | `docs/phase-12/02-project-demonstration-script.md` | Structured 5–7 minute walkthrough covering all 11 required evaluation points. |
| 8 | **Technical Interview Preparation** | **Complete** | `docs/phase-12/03-technical-interview-qa.md` | Covers all 13 required topics with fresher-friendly, implementation-accurate answers. |

---

## 2. Incomplete, Deferred, or Intentionally Gated Features (Honest Assessment)

1. **Live Vehicle Tracking for Chennai (`live_available: false`):**
   - **Status:** Intentionally gated (`provenance: "unavailable"`).
   - **Reason:** No verified public MTC Chennai GTFS-Realtime vehicle-position feed exists. In accordance with project integrity rules, ZTransit does **not** fabricate GPS positions or label static schedules as live tracking.
2. **Cloud Hosting Deployment:**
   - **Status:** Deployment artifacts (`apps/api/Dockerfile`, `apps/web/vercel.json`, `apps/web/.env.example`, `VITE_API_BASE_URL` support, and `npm run build` outputs) are built and verified locally, but not pushed to external cloud providers because external provider credentials/accounts are not present in this environment.
   - **Operational Caveat for Free Tiers:** The loaded Chennai GTFS database is **444 MB** (close to Supabase's `500 MB` and Neon's `512 MB–1 GB` free caps; fits Render's `1 GB` free Postgres which expires after `30 days`), and Render's `512 MB` free web service RAM is tight for the in-memory `1.36M`-row `stop_times` RAPTOR snapshot.
3. **UI PNG Screenshots:**
   - **Status:** Not captured as `.png` files in `docs/screenshots/`.
   - **Reason:** Browser automation in this environment had no filesystem write access; captured JSON API validation outputs and frontend verification checklists are linked in `README.md` instead.
4. **Walking Directions with `ORS_API_KEY`:**
   - **Status:** Graceful fallback active when `ORS_API_KEY` is unset (`provenance: "estimated"`), and full HeiGIT OpenRouteService integration activates automatically when a valid key is configured in `apps/api/.env`.
