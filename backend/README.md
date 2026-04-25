# Backend API

This backend is the data and API layer for the London bus project.

It combines:

- live TfL bus data
- imported historical route-performance baselines
- imported current-quarter QSI data
- optional GTFS static schedule data
- optional manual delay samples
- TomTom traffic and incidents
- Open-Meteo weather
- recorder jobs that turn live arrivals into short-term history

The service is built with `Node.js`, `TypeScript`, and `Fastify`. It uses:

- `DuckDB` for route baselines, GTFS, QSI, and recorder snapshots
- `SQLite` for imported delay samples and lightweight local app state

## What This Backend Does

There are four main data layers:

1. Live operational data from TfL.
2. Historical baseline data imported from TfL route reports.
3. Risk context from TomTom and Open-Meteo.
4. Local recorder history captured from repeated TfL polling.

That means the backend can answer questions like:

- what buses are arriving on route `55` right now
- which vehicles are currently visible on a route
- what the route stop sequence looks like
- whether a route has historically exceeded its EWT standard
- what the latest current-quarter QSI record says for a route
- what traffic, incidents, and weather look like around a route corridor
- how many live snapshots have been captured for a recorder job

## Repository Layout

Important folders and files:

- `src/server.ts`
  Starts the Fastify server.
- `src/routes.ts`
  Registers all HTTP endpoints.
- `src/lib/`
  External API clients, import logic, storage logic, and normalization code.
- `data/raw/`
  Raw source files before normalization or import.
- `data/imports/`
  Small normalized CSV inputs used for import.
- `data/pulseops.duckdb`
  DuckDB file for route performance, GTFS, QSI, and recorder snapshots.
- `data/app.db`
  SQLite file for manual delay samples.

Useful docs already in the repo:

- [IMPLEMENTATION_HANDOFF.md](/Users/antonioaciob/Desktop/SanLondonTest/backend/IMPLEMENTATION_HANDOFF.md:1)
- [POST_SIDE_DATASET_HANDOFF.md](/Users/antonioaciob/Desktop/SanLondonTest/backend/POST_SIDE_DATASET_HANDOFF.md:1)
- [data/README.md](/Users/antonioaciob/Desktop/SanLondonTest/backend/data/README.md:1)

## Prerequisites

- Node.js `18+` recommended
- npm
- a valid `TFL_APP_KEY`
- optional `TOMTOM_API_KEY` if you want traffic and incident endpoints

## Setup

From the `backend` folder:

```bash
npm install
```

Create a `.env` file in `backend/.env`.

Minimum required values:

```env
TFL_APP_KEY=your_tfl_key
```

Common full local setup:

```env
PORT=3001
TFL_APP_KEY=your_tfl_key
TFL_APP_ID=
TOMTOM_API_KEY=your_tomtom_key
DUCKDB_PATH=./data/pulseops.duckdb
SQLITE_PATH=./data/app.db
RECORDER_POLL_SECONDS=5
DEFAULT_RECORDER_INTERVAL_SECONDS=30
TRAFFIC_CACHE_TTL_SECONDS=120
WEATHER_CACHE_TTL_SECONDS=600
OPEN_METEO_LONDON_LAT=51.5072
OPEN_METEO_LONDON_LON=-0.1276
```

Notes:

- `TFL_APP_KEY` is required at startup.
- `TOMTOM_API_KEY` is optional, but TomTom-backed endpoints will not work without it.
- `DUCKDB_PATH` and `SQLITE_PATH` default to files under `./data/`.
- storage folders are created automatically if missing.

## Install, Build, Run

Development:

```bash
npm run dev
```

Production-style local run:

```bash
npm run build
npm start
```

The server listens on `http://localhost:3001` by default.

## End-To-End Flow

The backend is designed to work in this order:

1. Configure `.env` and install dependencies.
2. Start the API and confirm `/health` works.
3. Use live TfL endpoints immediately.
4. Import baseline datasets so `/api/baseline/route/:routeId` becomes useful.
5. Optionally import GTFS so static stop lookups work.
6. Optionally import delay samples if you want delay summary endpoints.
7. Optionally create recorder jobs and run the recorder worker for live history capture.

If you want the shortest realistic bootstrap:

1. `npm install`
2. create `backend/.env`
3. `npm run dev`
4. `curl http://localhost:3001/health`
5. `npm run import:route-performance -- --file=./data/imports/route-performance-routes.csv`
6. `npm run import:qsi-current-quarter -- --file=./data/raw/current-quarter.pdf`
7. `curl http://localhost:3001/api/baseline/route/55`

## Data Sources And How They Flow

### 1. Live TfL Data

Source:

- TfL Unified API

Used for:

- route list and route lookup
- route stop sequence
- live arrivals
- live vehicle view
- recorder snapshots

Flow:

1. API endpoint requests live TfL data.
2. Response is normalized in `src/routes.ts`.
3. For vehicle views, stop coordinates from route sequence data are used when prediction coordinates are missing.

### 2. Historical Route Performance Baseline

Source:

- route-specific TfL `QSI & Mileage Performance Results` PDFs
- or already-normalized CSV files in `data/imports`

Flow:

1. download route PDFs into `data/raw/routes/`
2. normalize those PDFs into a CSV
3. import the CSV into DuckDB table `route_performance`
4. read the data through `/api/baseline/route/:routeId`

### 3. Current-Quarter QSI

Source:

- quarterly TfL QSI PDF in `data/raw/current-quarter.pdf`

Flow:

1. import the PDF into DuckDB table `qsi_current_quarter`
2. read it through `/api/baseline/route/:routeId`

### 4. GTFS Static Data

Source:

- GTFS zip or extracted directory

Flow:

1. import GTFS text files into DuckDB tables
2. read route stops through `/api/static/route/:routeId/stops`

### 5. Manual Delay Samples

Source:

- local CSV or JSON file

Flow:

1. import delay file into SQLite table `route_delay_samples`
2. read summaries through delay endpoints

### 6. Recorder Snapshots

Source:

- repeated live TfL arrival polling

Flow:

1. create a recorder job
2. run `recorder:worker` or `recorder:once`
3. worker polls due jobs and stores snapshots in DuckDB table `arrival_snapshots`
4. inspect counts through recorder endpoints or direct DuckDB queries

## What Data Belongs In Git

Recommended to keep in the repo:

- normalized CSVs in `data/imports/`
- `data/raw/current-quarter.pdf`
- optionally a tiny raw route sample for parser validation

Recommended to keep local-only:

- `data/itm_london_gtfs/` because it is about `1.5 GB`
- `data/pulseops.duckdb`
- `data/app.db`
- the full `data/raw/routes/` PDF corpus

Practical rule:

- keep small reproducible inputs in Git
- keep generated databases and heavy source corpora out of Git

For this project, the useful small raw validation set is:

- `performance-route-55.pdf`
- `performance-route-N55.pdf`
- `performance-route-SL1.pdf`
- `performance-route-390.pdf`

Those four files are tiny and can be recreated locally with:

```bash
npm run download:route-performance -- --routes=55,N55,SL1,390
```

## Commands

Available npm scripts:

```bash
npm run build
npm run dev
npm start

npm run download:route-performance
npm run normalize:route-performance
npm run import:route-performance
npm run import:qsi-current-quarter
npm run import:gtfs
npm run import:delays

npm run recorder:once
npm run recorder:worker

npm run duckdb:query -- --sql="SELECT 1"
```

## Route Performance: Full Start-To-Finish Workflow

This is the main historical baseline pipeline.

### Option A: Use an existing normalized CSV

If you already have a normalized CSV:

```bash
npm run import:route-performance -- --file=./data/imports/route-performance-routes.csv
```

Expected header:

```csv
route_id,period,year_band,ewt_min,mileage_operated_pct,minimum_ewt_standard,minimum_mileage_standard_pct,source
```

### Option B: Start from raw per-route PDFs

Download all route PDFs:

```bash
npm run download:route-performance
```

Download selected routes only:

```bash
npm run download:route-performance -- --routes=55,N55,SL1
```

Force refresh of already-downloaded files:

```bash
npm run download:route-performance -- --routes=55,390 --refresh
```

Normalize raw PDFs into a CSV:

```bash
npm run normalize:route-performance -- --input=./data/raw/routes --out=./data/imports/route-performance-routes.csv
```

Then import that CSV:

```bash
npm run import:route-performance -- --file=./data/imports/route-performance-routes.csv
```

What the normalizer does:

- scans PDF pages that match the TfL `QSI & Mileage Performance Results` layout
- extracts route id, period, year band, EWT, mileage operated, and minimum standards
- writes normalized rows to CSV
- now preserves sparse cells as `null` instead of failing the whole route when the PDF contains values like `#N/A` or a missing cell

If you only want the exact small raw validation set instead of the full route corpus:

```bash
npm run download:route-performance -- --routes=55,N55,SL1,390
```

If you want a single local zip for those four raw PDFs:

```bash
zip -j ./data/raw/route-sample-pdfs.zip \
  ./data/raw/routes/performance-route-55.pdf \
  ./data/raw/routes/performance-route-N55.pdf \
  ./data/raw/routes/performance-route-SL1.pdf \
  ./data/raw/routes/performance-route-390.pdf
```

That is small enough for handoff, but the full GTFS source and full route corpus should still be kept outside normal Git history.

Relevant files:

- [src/download-route-performance.ts](/Users/antonioaciob/Desktop/SanLondonTest/backend/src/download-route-performance.ts:1)
- [src/normalize-route-performance.ts](/Users/antonioaciob/Desktop/SanLondonTest/backend/src/normalize-route-performance.ts:1)
- [src/import-route-performance.ts](/Users/antonioaciob/Desktop/SanLondonTest/backend/src/import-route-performance.ts:1)
- [src/lib/route-performance-raw.ts](/Users/antonioaciob/Desktop/SanLondonTest/backend/src/lib/route-performance-raw.ts:1)
- [src/lib/route-performance.ts](/Users/antonioaciob/Desktop/SanLondonTest/backend/src/lib/route-performance.ts:1)

## Current-Quarter QSI: Start-To-Finish

Import the quarterly PDF:

```bash
npm run import:qsi-current-quarter -- --file=./data/raw/current-quarter.pdf
```

If `--file` is omitted, the command defaults to `./data/raw/current-quarter.pdf`.

What it writes:

- DuckDB table `qsi_current_quarter`

Used by:

- `GET /api/baseline/route/:routeId`

Relevant files:

- [src/import-qsi-current-quarter.ts](/Users/antonioaciob/Desktop/SanLondonTest/backend/src/import-qsi-current-quarter.ts:1)
- [src/lib/qsi-current-quarter.ts](/Users/antonioaciob/Desktop/SanLondonTest/backend/src/lib/qsi-current-quarter.ts:1)

## GTFS Import: Start-To-Finish

Import from a zip:

```bash
npm run import:gtfs -- --path=./data/imports/gtfs.zip
```

Import from an extracted folder:

```bash
npm run import:gtfs -- --path=./data/itm_london_gtfs
```

Important:

- the GTFS source folder is intentionally local-only because of size
- if you need to share GTFS, use an external file host or provide acquisition instructions rather than committing it to the repo

To get the GTFS data:

1. Open `https://data.bus-data.dft.gov.uk/timetable/download/`
2. Scroll to `Download regional and national data sets in GTFS format`
3. Click `London - Download timetables data in GTFS format`
4. Either extract it into `./data/itm_london_gtfs` or import the downloaded zip directly

Required GTFS files:

- `routes.txt`
- `trips.txt`
- `stop_times.txt`
- `stops.txt`
- `calendar.txt`
- `calendar_dates.txt`

What it writes:

- `gtfs_routes`
- `gtfs_trips`
- `gtfs_stop_times`
- `gtfs_stops`
- `gtfs_calendar`
- `gtfs_calendar_dates`

Used by:

- `GET /api/static/route/:routeId/stops`

Relevant files:

- [src/import-gtfs.ts](/Users/antonioaciob/Desktop/SanLondonTest/backend/src/import-gtfs.ts:1)
- [src/lib/gtfs.ts](/Users/antonioaciob/Desktop/SanLondonTest/backend/src/lib/gtfs.ts:1)

## Delay Sample Import: Start-To-Finish

Import a CSV:

```bash
npm run import:delays -- --file=./data/imports/delay-sample.csv
```

JSON arrays are also supported:

```bash
npm run import:delays -- --file=./path/to/delays.json
```

Accepted fields:

- `route_id` or `routeId`
- `sampled_at` or `sampledAt`
- `delay_seconds` or `delaySeconds`
- optional `direction`
- optional `service_type` or `serviceType`

What it writes:

- SQLite table `route_delay_samples`

Used by:

- `GET /api/routes/:routeId/delays/summary`
- `GET /api/delays/routes/average`

Relevant files:

- [src/import-delays.ts](/Users/antonioaciob/Desktop/SanLondonTest/backend/src/import-delays.ts:1)
- [src/lib/db.ts](/Users/antonioaciob/Desktop/SanLondonTest/backend/src/lib/db.ts:1)

## Recorder Jobs: Start-To-Finish

Create a job:

```bash
curl -X POST "http://localhost:3001/api/recorders" \
  -H "content-type: application/json" \
  -d '{"routes":["55"],"intervalSeconds":30,"notes":"Hackathon capture"}'
```

Run due jobs once:

```bash
npm run recorder:once
```

Run the worker loop:

```bash
npm run recorder:worker
```

Pause a job:

```bash
curl -X POST "http://localhost:3001/api/recorders/<jobId>/pause"
```

Restart a job:

```bash
curl -X POST "http://localhost:3001/api/recorders/<jobId>/start"
```

Stop a job permanently:

```bash
curl -X POST "http://localhost:3001/api/recorders/<jobId>/stop"
```

What it writes:

- DuckDB table `arrival_snapshots`

Relevant files:

- [src/recorder-worker.ts](/Users/antonioaciob/Desktop/SanLondonTest/backend/src/recorder-worker.ts:1)
- [src/lib/recorders.ts](/Users/antonioaciob/Desktop/SanLondonTest/backend/src/lib/recorders.ts:1)

## API Reference

### Health

`GET /health`

Returns:

- provider configuration status
- configured base URLs
- active SQLite and DuckDB paths

Example:

```bash
curl "http://localhost:3001/health"
```

### Live TfL Endpoints

`GET /api/routes`

- list routes by mode
- supports `mode`, `query`, `serviceType`, `limit`

Example:

```bash
curl "http://localhost:3001/api/routes?mode=bus&query=55&serviceType=Regular&limit=10"
```

`GET /api/routes/:routeId`

- route metadata and statuses

`GET /api/routes/:routeId/sequence`

- route stop branches
- supports `direction` and `serviceType`

`GET /api/routes/:routeId/arrivals`
`GET /api/tfl/route/:routeId/arrivals`

- live arrivals for a route
- supports `stopPointId` and `limit`

`GET /api/routes/:routeId/vehicles`
`GET /api/tfl/route/:routeId/vehicles`

- deduplicated vehicles for a route
- supports `limit`

`GET /api/vehicles/:vehicleId/arrivals`

- all arrivals currently associated with a vehicle id

### Baseline And Historical Endpoints

`GET /api/baseline/route/:routeId`

Returns:

- latest route-performance row
- trend summary
- all imported route-performance periods
- current-quarter QSI records
- coverage flags

Example:

```bash
curl "http://localhost:3001/api/baseline/route/55"
```

`GET /api/static/route/:routeId/stops`

- GTFS-derived stop sequence for one selected trip pattern

`GET /api/routes/:routeId/delays/summary`

- manual imported delay summary
- supports `days`

`GET /api/delays/routes/average`

- average delay by route
- supports `days` and `limit`

### Road Segment And Risk Endpoints

`GET /api/road-segments`

- lists configured road segments

`GET /api/road-segments/:segmentId/traffic`

- TomTom flow for one segment
- supports `refresh=true`

`GET /api/road-segments/:segmentId/weather`

- weather for one segment
- supports `refresh=true`

`GET /api/road-segments/:segmentId/conditions`

- combined traffic and weather for one segment
- supports `refresh=true`

`GET /api/weather/london`

- London weather with cache metadata
- supports `refresh=true`

`GET /api/corridor/route/:routeId/signals`

- derived risk signals for a route corridor
- combines TomTom traffic, TomTom incidents, and Open-Meteo weather
- supports `refresh=true`

### Recorder Endpoints

`GET /api/recorders`

- list recorder jobs

`GET /api/recorders/:jobId`

- one recorder job plus total snapshot count

`POST /api/recorders`

- create a new job

Expected request body:

```json
{
  "routes": ["55"],
  "intervalSeconds": 30,
  "startAt": "2026-04-25T12:00:00.000Z",
  "endAt": null,
  "notes": "Hackathon capture"
}
```

`POST /api/recorders/:jobId/start`
`POST /api/recorders/:jobId/pause`
`POST /api/recorders/:jobId/stop`

- update recorder job status

## Storage

### DuckDB Tables

- `arrival_snapshots`
- `route_performance`
- `qsi_current_quarter`
- `recorder_jobs`
- `gtfs_routes`
- `gtfs_trips`
- `gtfs_stop_times`
- `gtfs_stops`
- `gtfs_calendar`
- `gtfs_calendar_dates`

### SQLite Tables

- `route_delay_samples`

## Validation And Sanity Checks

### Basic health check

```bash
curl "http://localhost:3001/health"
```

### Check baseline data is present

```bash
curl "http://localhost:3001/api/baseline/route/55"
```

### Check GTFS stops work

```bash
curl "http://localhost:3001/api/static/route/55/stops"
```

### Run an ad hoc DuckDB query

```bash
npm run duckdb:query -- --sql="SELECT COUNT(*) AS count FROM route_performance"
```

Useful queries:

```sql
SELECT COUNT(*) AS count FROM route_performance;
```

```sql
SELECT route_id, period, year_band, ewt_min, mileage_operated_pct
FROM route_performance
WHERE route_id = '55'
ORDER BY year_band DESC, period;
```

```sql
SELECT route_id, quarter, report_range, comparison_metric, comparison_value
FROM qsi_current_quarter
WHERE route_id = '55';
```

```sql
SELECT COUNT(*) AS count
FROM arrival_snapshots
WHERE route_id = '55';
```

## Known Behaviors And Limitations

- There is no general HTTP upload endpoint for datasets yet. Imports are CLI-driven.
- `GET /api/static/route/:routeId/stops` selects one trip pattern, not every variant.
- Route performance data is route-level historical baseline data, not per-bus telemetry.
- Some raw TfL route PDFs contain sparse or malformed cells. The normalizer now preserves missing values as `null` where possible instead of failing the entire route.
- TomTom features depend on `TOMTOM_API_KEY`.
- The server requires `TFL_APP_KEY` at startup.

## Recommended Local Bootstrap

If you want everything working in a practical order:

1. `npm install`
2. create `backend/.env` with at least `TFL_APP_KEY`
3. `npm run dev`
4. import route baseline CSV or raw route PDFs
5. import the current-quarter PDF
6. import GTFS if static stops are needed
7. import delay samples if delay summary endpoints are needed
8. create recorder jobs and run the worker if you want live history

Minimal command sequence:

```bash
npm install
npm run build
npm run import:route-performance -- --file=./data/imports/route-performance-routes.csv
npm run import:qsi-current-quarter -- --file=./data/raw/current-quarter.pdf
npm run import:gtfs -- --path=./data/itm_london_gtfs
npm run import:delays -- --file=./data/imports/delay-sample.csv
npm run dev
```
