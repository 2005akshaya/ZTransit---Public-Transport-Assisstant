# ZTransit Phase 12: Hosting Evaluation & Production Deployment Guide

## 1. Hosting Evaluation (Verified Free & Low-Cost Options)

ZTransit consists of three runtime components:
1. **React + Vite Static Frontend (`apps/web`)**
2. **Node.js + Express + TypeScript Backend (`apps/api`)** — connects to PostgreSQL/PostGIS and holds an in-memory RAPTOR timetable snapshot (`1,360,443` `stop_times` rows for Chennai)
3. **PostgreSQL + PostGIS Database (`db/`)** — current local `ztransit` database size with `mtc-gtfs-0.1` loaded is **444 MB** (`SELECT pg_size_pretty(pg_database_size('ztransit'))`)

### 1.1 Frontend Hosting (`apps/web`)

| Provider | Free Tier Price | Bandwidth & Requests | Build Limits | Suitability for ZTransit |
|---|---|---|---|---|
| **Cloudflare Pages** *(Recommended)* | `$0/mo` | **Unlimited (unmetered)** static bandwidth; 100k req/day if using Pages Functions | 500 builds/mo, 1 concurrent, 20 min max, 25 MiB max asset | **Best fit** — no 100 GB cap, global CDN, no commercial restriction on static assets under Self-Serve ToS |
| **Vercel (Hobby)** | `$0/mo` (no card) | 100 GB Fast Data Transfer/mo, 1M CDN req/mo | 100 deploys/day, 1 concurrent, 45 min max | **Good for personal/academic demo** — strict non-commercial rule on Hobby plan |

### 1.2 Backend Hosting (`apps/api`)

| Provider | Free Tier Price | Compute / RAM | Sleep & Cold Start Behavior | Suitability for ZTransit |
|---|---|---|---|---|
| **Render (Free Web Service)** *(Recommended for demo)* | `$0/mo` | **512 MB RAM**, 0.1 CPU, 750 free instance hrs/mo | Spins down after **15 min** inactivity; ~1 min cold start | **Suitable for demo** with caveats: first `/api/journeys/search` loads RAPTOR snapshot into RAM — monitor 512 MB RSS limit carefully |
| **Self-hosted / Docker VPS** (e.g., Oracle Cloud Always Free / Hetzner ~€4/mo) | `$0–€4/mo` | Dedicated 1–2+ GB RAM | Always-on, zero cold start | **Best for production** — avoids 512 MB RAM cap and 15-min spin-down |

> **Important Backend Memory Note:** Because `getTimetableSnapshot('chennai')` loads `47,047` trips and `1,360,443` `stop_times` into RAM on first journey search, monitor RSS memory on 512 MB containers (Render Free) or pre-warm `/api/journeys/search` after deployment.

### 1.3 PostgreSQL + PostGIS Database Hosting

| Provider | Free Tier Price | Storage Cap | PostGIS Support | Expiration / Pause Policy | Suitability for ZTransit |
|---|---|---|---|---|---|
| **Render PostgreSQL (Free)** *(Short-term demo)* | `$0/mo` | **1 GB SSD**, 256 MB RAM, 100 conns | **Yes** (`CREATE EXTENSION postgis;` on PG 13+) | **Expires & deleted after 30 days** | Fits `444 MB` Chennai GTFS cleanly for a 30-day internship evaluation, not permanent |
| **Neon (Free)** | `$0/mo` | **512 MB – 1 GB** (tight for 444 MB + GiST) | **Yes** (`CREATE EXTENSION IF NOT EXISTS postgis;`) | Scales to zero (~300–500 ms cold start) | Very tight storage headroom for `444 MB` dataset; monitor size limit |
| **Supabase (Free)** | `$0/mo` | **500 MB DB**, 5 GB egress, ~500 MB RAM | **Yes** (`extensions` schema) | Pauses after **7 days** inactivity (manual 1-click restore) | Fits `444 MB` with only ~56 MB headroom; keep `pg_trgm` + `postgis` tight |
| **Docker PostGIS (`postgis/postgis:16-3.4`) on VPS** | Host cost | Host disk | **Yes** (pre-installed) | Always-on | **Best long-term option** (`db/docker-compose.yml` already configured) |

### Recommended Free Stack for Z3Connect Evaluation
- **Frontend:** Cloudflare Pages (or Vercel Hobby) — `apps/web`
- **Backend:** Render Free Web Service (Docker via `apps/api/Dockerfile`) — `apps/api`
- **Database:** Render Free PostgreSQL (1 GB, valid 30 days for evaluation) or Supabase Free (`500 MB` cap, pause after 7 days)

---

## 2. Production Deployment Tasks Checklist

### 2.1 Production Environment Variables

**Backend (`apps/api`):**
- `NODE_ENV=production`
- `PORT=3000` (or platform-injected `PORT`)
- `LOG_LEVEL=info`
- `DATABASE_URL=<cloud-postgres-connection-string>` (include `?sslmode=require` if required by managed Postgres)
- `CORS_ORIGIN=https://<your-frontend-domain>` (supports comma-separated origins)
- `ZTRANSIT_USER_AGENT=ZTransit-API/0.1 (contact: <your-email>)` (required by Nominatim usage policy)
- `ORS_API_KEY=<your-heigit-ors-key>` (optional; heuristic walk fallback activates automatically if unset)
- `EXTERNAL_API_TIMEOUT_MS=5000`
- `EXTERNAL_API_MAX_RETRIES=2`

**Frontend (`apps/web`):**
- `VITE_API_BASE_URL=https://<your-backend-domain>` (from `apps/web/.env.example`, no trailing slash)

### 2.2 Production Builds

From the repository root (`d:\ZTransit`):
```powershell
npm run typecheck
npm --workspace=packages/shared run build
npm run build:api
npm run build:web
```
Or using Docker for the backend (`apps/api/Dockerfile`, build context = repo root):
```powershell
docker build -f apps/api/Dockerfile -t ztransit-api:latest .
```

### 2.3 Database Migrations & GTFS Data Load

Run schema migrations against the target PostgreSQL + PostGIS database:
```powershell
psql "$DATABASE_URL" -f db/migrations/001_initial_schema.sql
psql "$DATABASE_URL" -f db/migrations/002_route_patterns.sql
```
Then load Chennai GTFS (`mtc-gtfs-0.1`) using the Python ingestion pipeline (`scripts/gtfs-ingest/ingest_gtfs.py` with `DATABASE_URL` pointing to the cloud DB).

### 2.4 CORS, Security & Production Logging Verification

- **CORS (`apps/api/src/app.ts`):** `cors({ origin: env.CORS_ORIGIN.split(',').map((s) => s.trim()), methods: ['GET'] })`.
- **Security Headers & Rate Limiting:** `helmet()` enabled, `x-powered-by` disabled, `express-rate-limit` mounted on `/api`, `zod` query validation on all endpoints, and `ORS_API_KEY` kept strictly server-side.
- **Production Logging (`apps/api/src/common/logger.ts` + `app.ts`):** `pino` + `pino-http` structured JSON logs with `X-Request-Id` correlation and automatic redaction of `req.headers.authorization`, `req.headers.x-api-key`, `headers.authorization`, and `apiKey`.

### 2.5 Post-Deployment Verification Commands

Replace `<API_URL>` with your deployed backend URL:
```powershell
# 1. Health & PostGIS + data counts
curl "<API_URL>/api/health"

# 2. Route & spatial stop queries
curl "<API_URL>/api/routes?city=chennai&q=21G&limit=5"
curl "<API_URL>/api/stops/nearby?city=chennai&lat=13.0827&lon=80.2707&radius=600"

# 3. Third-party geocoding (Nominatim/Photon) & journey planner (RAPTOR)
curl "<API_URL>/api/geocoding/search?city=chennai&q=T.%20Nagar&mode=autocomplete"
curl "<API_URL>/api/journeys/search?city=chennai&originQuery=Adyar&destQuery=Central"

# 4. Honest live-tracking unavailability & validation error handling
curl "<API_URL>/api/vehicles?city=chennai"
curl "<API_URL>/api/routes/nonexistent-id?city=chennai"
```
