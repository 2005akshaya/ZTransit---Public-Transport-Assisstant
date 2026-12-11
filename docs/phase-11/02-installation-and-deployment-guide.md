# Complete Installation, Environment & Run Guide

---

## 1. Prerequisites

- **Node.js** `22+` & **npm** (verified on `v24.18.0` / `npm 11.16.0`)
- **Python** `3.11+` (verified on `3.11.9`) for GTFS validation & ingestion
- **Docker Desktop** (or PostgreSQL `15+` with PostGIS `3.3+` and `pg_trgm`)

---

## 2. Step-by-Step Installation

### 1. Clone & Install Node.js Workspaces
```powershell
git clone <your-repo-url> ztransit
cd ztransit
npm install
npm --workspace=packages/shared run build
```

### 2. Start PostgreSQL + PostGIS
```powershell
docker compose up -d postgres
```
*(If the volume was initialized previously without schema, apply migrations manually:)*
```powershell
Get-Content db\migrations\001_init_postgis_schema.sql | docker exec -i ztransit-postgis psql -U ztransit -d ztransit
Get-Content db\seeds\001_seed_chennai_metadata.sql | docker exec -i ztransit-postgis psql -U ztransit -d ztransit
```

### 3. Validate & Import Chennai GTFS Data
```powershell
python -m venv scripts\gtfs-ingest\.venv
scripts\gtfs-ingest\.venv\Scripts\python.exe -m pip install "psycopg[binary]"
scripts\gtfs-ingest\.venv\Scripts\python.exe scripts\gtfs-ingest\validate_gtfs.py --zip poc\data\mtc-gtfs.zip --city chennai
$env:DATABASE_URL="postgresql://ztransit:ztransit_dev_password@127.0.0.1:5432/ztransit"
scripts\gtfs-ingest\.venv\Scripts\python.exe scripts\gtfs-ingest\import_gtfs.py --zip poc\data\mtc-gtfs.zip --city chennai --source chennai-mtc-community-gtfs --version mtc-gtfs-0.1
```

### 4. Configure Backend Environment
```powershell
Copy-Item apps\api\.env.example apps\api\.env
```
Update `apps/api/.env` with your local `DATABASE_URL`, `ZTRANSIT_USER_AGENT`, and optional `ORS_API_KEY`.

---

## 3. Running Frontend & Backend

Open two terminals in the repository root:

```powershell
# Terminal 1: Backend API (http://127.0.0.1:3000)
npm run dev:api

# Terminal 2: React Frontend (http://localhost:5173, proxies /api -> :3000)
npm run dev:web
```

---

## 4. Running Tests & Production Builds

```powershell
# Typecheck shared, api, and web
npm run typecheck

# Run all 30 unit & live PostGIS integration tests
npm run test:api

# Production builds
npm run build:api
npm run build:web
```
