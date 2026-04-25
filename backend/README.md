# PulseOPS Backend

PulseOPS is the backend data and API layer for a London bus operations dashboard. It combines live TfL bus data, official route-performance baselines, current-quarter QSI reports, GTFS static schedule data, road traffic, weather, CCTV/JamCam telemetry, and local recorder jobs into one Fastify API.

The backend is built with:

- `Node.js`, `TypeScript`, and `Fastify` for the API
- `DuckDB` for route baselines, QSI, GTFS, recorder jobs, arrival snapshots, and JamCam telemetry
- `SQLite` for imported/manual delay samples
- TfL, TomTom, and Open-Meteo as external live data providers

## What The Backend Does

The system answers operational questions such as:

- what buses are arriving on a route right now
- which vehicles are visible on a route and where they are
- what the route stop sequence looks like
- whether a route has historically exceeded its EWT standard
- what the latest current-quarter QSI record says for a route
- what traffic, incidents, CCTV/JamCam telemetry, and weather look like around a corridor
- how many live snapshots have been captured by recorder jobs

## Architecture At A Glance

There are seven main layers:

1. **Live TfL layer**
   - route lists
   - route metadata
   - route stop sequences
   - live arrivals
   - live vehicle views

2. **Recorder layer**
   - stores repeated TfL arrival snapshots
   - creates short-term operational history from live data

3. **Historical baseline layer**
   - imports official TfL route-performance data
   - stores route-level EWT and mileage history

4. **Current-quarter QSI layer**
   - imports the latest TfL QSI PDF
   - stores current high-frequency and low-frequency service-quality metrics

5. **Static schedule layer**
   - imports GTFS files
   - exposes route-stop structure and selected trip patterns

6. **Risk context layer**
   - uses TomTom traffic flow and incidents
   - uses Open-Meteo weather
   - derives corridor risk signals

7. **Camera/JamCam layer**
   - loads TfL JamCam catalog data
   - matches cameras to route corridors
   - stores or compares lightweight telemetry signals
   - contributes camera-derived signals to corridor risk output

## Repository Layout

Important backend files and folders:

- `src/server.ts` — starts the Fastify server
- `src/routes.ts` — registers HTTP endpoints and response normalization
- `src/config.ts` — environment configuration
- `src/lib/` — API clients, import helpers, storage logic, and normalization code
- `src/recorder-worker.ts` — recurring live-arrival capture worker
- `src/jamcam-worker.ts` — JamCam telemetry worker
- `src/import-*.ts` — CLI dataset importers
- `src/download-route-performance.ts` — route-performance PDF downloader
- `src/normalize-route-performance.ts` — route-performance PDF-to-CSV normalizer
- `src/query-duckdb.ts` — ad hoc DuckDB query helper
- `data/` — local datasets, generated databases, imports, and raw source files

## Prerequisites

- Node.js `18+`
- npm
- `TFL_APP_KEY`
- optional `TOMTOM_API_KEY` for TomTom traffic and incident endpoints

## Environment

Create `backend/.env`.

Minimum:

```env
TFL_APP_KEY=your_tfl_key
```

Common local setup:

```env
PORT=3001
TFL_APP_ID=
TFL_APP_KEY=your_tfl_key
TOMTOM_API_KEY=your_tomtom_key
DUCKDB_PATH=./data/pulseops.duckdb
SQLITE_PATH=./data/app.db
RECORDER_POLL_SECONDS=5
DEFAULT_RECORDER_INTERVAL_SECONDS=30
TRAFFIC_CACHE_TTL_SECONDS=120
WEATHER_CACHE_TTL_SECONDS=600
OPEN_METEO_LONDON_LAT=51.5072
OPEN_METEO_LONDON_LON=-0.1276
MEMORY_PROVIDER=duckdb
MUBIT_API_KEY=
MUBIT_PROJECT_ID=
CODAPH_PROJECT_ID=
MUBIT_RUN_ID=
MUBIT_MODE=agent_routed
MUBIT_TRANSPORT=auto
MUBIT_ENDPOINT=
MUBIT_HTTP_ENDPOINT=
MUBIT_GRPC_ENDPOINT=
OUTCOME_EVALUATOR_POLL_SECONDS=60
OUTCOME_EVALUATOR_MIN_AGE_MINUTES=10
OUTCOME_EVALUATOR_MAX_AGE_MINUTES=15
JAMCAM_CV_PYTHON=python3
JAMCAM_CV_TIMEOUT_MS=20000
JAMCAM_IMAGE_SNAPSHOT_DELAY_MS=2000
JAMCAM_CV_MAX_FRAMES=8
```

Notes:

- `TFL_APP_KEY` is required at startup.
- TomTom-backed endpoints need `TOMTOM_API_KEY`.
- `MEMORY_PROVIDER` defaults to `duckdb`; set it to `mubit` when `MUBIT_API_KEY` is configured. `MUBIT_RUN_ID` is optional and defaults to `pulseops-operational-memory`.
- The official `@mubit-ai/sdk` is the primary Mubit integration. Codaph is only a diagnostic fallback for recall if SDK recall fails and a project id is available.
- Mubit is only for operational learning summaries. Do not send raw JamCam images, videos, optical-flow frames, or high-frequency telemetry to Mubit.
- JamCam CCTV analysis requires Python with `cv2` and `numpy` available to `JAMCAM_CV_PYTHON`, plus `ffmpeg` on `PATH` for live MP4 video decoding.
- Storage folders are created automatically when possible.
- DuckDB and SQLite paths default to files under `./data/`.

## Install, Build, Test, Run

From `backend/`:

```bash
npm install
npm run build
npm test
npm run dev
```

Production-style local run:

```bash
npm run build
npm start
```

The API listens on `http://localhost:3001` by default.

## Useful Commands

```bash
npm run build
npm run dev
npm test
npm start

npm run download:route-performance
npm run normalize:route-performance
npm run import:route-performance
npm run import:qsi-current-quarter
npm run import:gtfs
npm run import:delays

npm run recorder:once
npm run recorder:worker
npm run jamcam:worker
npm run jamcam:worker -- --routes=55 --once --no-fallback
npm run outcome:evaluator:once
npm run outcome:evaluator

npm run duckdb:query -- --sql="SELECT 1"
```

## Fastest Local Bootstrap

```bash
npm install
npm run build
npm run import:route-performance -- --file=./data/imports/route-performance-routes.csv
npm run import:qsi-current-quarter -- --file=./data/raw/current-quarter.pdf
npm run import:gtfs -- --path=./data/itm_london_gtfs
npm run import:delays -- --file=./data/imports/delay-sample.csv
npm run dev
```

Then verify:

```bash
curl "http://localhost:3001/health"
curl "http://localhost:3001/api/routes?mode=bus&query=55&serviceType=Regular&limit=10"
curl "http://localhost:3001/api/baseline/route/55"
curl "http://localhost:3001/api/corridor/route/55/signals"
```

## Data Flow

### Live TfL

Source: TfL Unified API.

Used for:

- route lookup
- route metadata
- stop sequences
- live arrivals
- vehicle views
- recorder snapshots

Flow:

1. An API endpoint requests live TfL data.
2. `src/routes.ts` normalizes the response.
3. Vehicle views deduplicate arrivals by vehicle.
4. When TfL prediction coordinates are missing, stop coordinates from route sequence data are used as a fallback.

### Route Performance Baseline

Source:

- route-specific TfL `QSI & Mileage Performance Results` PDFs
- normalized CSV files under `data/imports/`

Purpose:

- official historical route reliability baseline
- EWT trend and mileage operated history
- route-level context for `GET /api/baseline/route/:routeId`

Canonical CSV header:

```csv
route_id,period,year_band,ewt_min,mileage_operated_pct,minimum_ewt_standard,minimum_mileage_standard_pct,source
```

Workflow from normalized CSV:

```bash
npm run import:route-performance -- --file=./data/imports/route-performance-routes.csv
```

Workflow from raw PDFs:

```bash
npm run download:route-performance -- --routes=55,N55,SL1,390
npm run normalize:route-performance -- --input=./data/raw/routes --out=./data/imports/route-performance-routes.csv
npm run import:route-performance -- --file=./data/imports/route-performance-routes.csv
```

DuckDB table:

- `route_performance`

Duplicate identity:

- `route_id + period + year_band + source`

### Current-Quarter QSI

Source:

- TfL quarterly QSI PDF, normally `data/raw/current-quarter.pdf`

Import:

```bash
npm run import:qsi-current-quarter -- --file=./data/raw/current-quarter.pdf
```

DuckDB table:

- `qsi_current_quarter`

Important fields:

- `route_id`
- `quarter`
- `report_range`
- `service_class`
- `comparison_metric`
- `comparison_value`
- high-frequency waiting-time metrics
- low-frequency punctuality metrics
- `source`

Duplicate identity:

- `route_id + quarter + report_range + service_class + source`

### GTFS Static Schedule

Source:

- GTFS zip file, or extracted GTFS directory

Import from zip:

```bash
npm run import:gtfs -- --path=./data/imports/gtfs.zip
```

Import from folder:

```bash
npm run import:gtfs -- --path=./data/itm_london_gtfs
```

Required GTFS files:

- `routes.txt`
- `trips.txt`
- `stop_times.txt`
- `stops.txt`
- `calendar.txt`
- `calendar_dates.txt`

DuckDB tables:

- `gtfs_routes`
- `gtfs_trips`
- `gtfs_stop_times`
- `gtfs_stops`
- `gtfs_calendar`
- `gtfs_calendar_dates`

Used by:

- `GET /api/static/route/:routeId/stops`

### Manual Delay Samples

Source:

- CSV or JSON array

Import:

```bash
npm run import:delays -- --file=./data/imports/delay-sample.csv
npm run import:delays -- --file=./path/to/delays.json
```

Accepted fields:

- `route_id` or `routeId`
- `sampled_at` or `sampledAt`
- `delay_seconds` or `delaySeconds`
- optional `direction`
- optional `service_type` or `serviceType`

SQLite table:

- `route_delay_samples`

Uniqueness rule:

- `route_id + sampled_at + source_file`

Used by:

- `GET /api/routes/:routeId/delays/summary`
- `GET /api/delays/routes/average`

### Recorder Jobs And Arrival Snapshots

Recorder jobs are the main write-side API feature. They convert repeated live TfL polling into local short-term history.

Create a recorder job:

```bash
curl -X POST "http://localhost:3001/api/recorders" \
  -H "content-type: application/json" \
  -d '{"routes":["55"],"intervalSeconds":30,"notes":"Hackathon capture"}'
```

Run due jobs once:

```bash
npm run recorder:once
```

Run continuously:

```bash
npm run recorder:worker
```

DuckDB tables:

- `recorder_jobs`
- `arrival_snapshots`

Arrival snapshot fields include:

- capture time
- route id
- vehicle id
- trip id
- stop id/name
- direction
- time to station
- expected arrival

### TomTom And Open-Meteo Risk

TomTom provides:

- traffic flow
- incidents
- closures

Open-Meteo provides:

- current conditions
- precipitation/rain
- wind
- visibility-related weather context
- hourly preview

The corridor endpoint combines these into ranked signals such as:

- `speed_collapse`
- `traffic_incident`
- `road_closure`
- `weather_risk`

### JamCam / Camera Telemetry

The JamCam module fetches the live TfL JamCam catalog, matches cameras to route corridors, and analyzes real TfL JamCam media in memory. For `videoUrl` MP4s, the Python helper invokes `ffmpeg`, reads the HTTPS MP4 directly, pipes decoded `bgr24` frames to stdout, converts them to numpy arrays, and runs OpenCV optical-flow/frame-difference summaries. If video decoding fails and an `imageUrl` is available, the helper can compare two live image snapshots as a real CCTV backup input.

Used for:

- listing TfL JamCam catalog entries
- matching cameras to a route corridor
- reading or comparing recent `opencv_optical_flow` telemetry
- adding camera-derived signals to corridor risk output

Related API routes:

- `GET /api/jamcams`
- `GET /api/cameras/route/:routeId`
- `GET /api/cameras/route/:routeId/telemetry`
- `GET /api/cameras/route/:routeId/summary`
- `GET /jamcam-viewer/:routeId`

Worker:

```bash
JAMCAM_CV_PYTHON=./.venv/bin/python npm run jamcam:worker -- --routes=55 --once
JAMCAM_CV_PYTHON=./.venv/bin/python npm run jamcam:worker -- --routes=55 --once --no-fallback
JAMCAM_CV_PYTHON=./.venv/bin/python npm run jamcam:worker -- --routes=55 --interval=30 --no-fallback
```

Successful CCTV rows are inserted into `jamcam_telemetry` with `telemetry_source = 'opencv_optical_flow'` and `fallback_reason = NULL`. Recent successful rows include summary metadata such as `sourceType = video`, `decoder = ffmpeg_rawvideo_pipe`, and `framesAnalyzed`; no URLs or frame payloads are stored in telemetry metadata. The metadata fallback path is not used for fake telemetry. In default mode, cameras that cannot be fetched or decoded are skipped and reported in `analysisFailures`; `--no-fallback` makes the worker fail if real CCTV analysis cannot run for any selected camera or produces no telemetry.

Raw JamCam images, videos, frames, and optical-flow arrays stay in process memory only and are not written to DuckDB, local files, logs, or Mubit. Mubit receives only summarized `camera_observation` lesson fields such as telemetry source, analyzer version, severity, confidence, delay impact, and aggregate motion/queue/blockage scores. The memory metadata sanitizer drops media-like keys including `imageUrl`, `videoUrl`, `frame`, `frames`, `optical_flow`, `raw`, `payload`, `sourceJson`, and nested variants before local persistence or Mubit remember calls.

The built-in viewer is intentionally simple:

```text
http://localhost:3001/jamcam-viewer/55
```

It displays the matched TfL JamCam MP4 clips and refreshes every 30 seconds. The visible stats are currently placeholders (`AI pending` / `AI placeholder`) because the next step is to replace the heuristic CV summary display with an AI vision interpretation layer. The backend still records OpenCV summary telemetry for facts and operational memory, but the UI does not present those heuristic numbers as final user-facing intelligence.

Current verified behavior:

- strict worker mode can insert real `opencv_optical_flow` rows with `fallback_reason = NULL`
- latest route 55 smoke tests used `sourceType = video` and `decoder = ffmpeg_rawvideo_pipe`
- Mubit SDK health reports configured API key, project id, run id, and SDK availability when `MEMORY_PROVIDER=mubit`
- Mubit recall returns via provider `mubit`
- local memory copies and Mubit remember payloads are sanitized so raw JamCam media fields are not included

Known missing work:

- the viewer does not yet show final AI-derived congestion stats; it shows placeholders
- no object detection, vehicle counting, bus identification, lane segmentation, or true blockage classification is implemented yet
- TfL public JamCam MP4s are short refreshed clips, not continuous livestreams
- historical `image_metadata_fallback` rows may exist in an old local DuckDB file, but new strict runs insert only real CCTV rows

### Operational Memory

PulseOPS separates facts from lessons:

- DuckDB remains the source of truth for facts such as `arrival_snapshots`, `jamcam_telemetry`, `corridor_signals`, `route_performance`, and `qsi_current_quarter`.
- Memory stores learning events and lessons: observed signals, predictions, recommendations, 10-15 minute outcomes, and whether recommendations worked.
- `DuckDbMemoryProvider` is the default local provider.
- `MubitMemoryProvider` is optional behind `MEMORY_PROVIDER=mubit` and uses the official `@mubit-ai/sdk` first.
- `NoopMemoryProvider` is the safe fallback for disabled or incomplete external memory config.

Memory event types:

- `camera_observation`
- `prediction_created`
- `prediction_outcome`
- `intervention_outcome`
- `route_pattern_lesson`

Operational memory integrations:

- the JamCam worker writes summarized `camera_observation` events after telemetry extraction
- the corridor risk endpoint writes `prediction_created` events and persists generated facts to `corridor_signals`
- the outcome evaluator compares predictions with later `arrival_snapshots` and writes `prediction_outcome` lessons
- `GET /api/corridor/route/:routeId/signals` includes compact `memoryContext`

Primary Mubit recall/remember uses the official SDK:

```ts
client.remember(...)
client.recall(...)
```

If SDK recall fails, and `codaph` plus `MUBIT_PROJECT_ID` or `CODAPH_PROJECT_ID` are present, the backend can attempt this diagnostic fallback:

```bash
codaph mubit query "<query>" --json --mubit-project-id "<projectId>"
```

`MUBIT_API_KEY` is never logged by the backend.

Run the evaluator once:

```bash
npm run outcome:evaluator:once
```

Run it continuously:

```bash
npm run outcome:evaluator
```

## API Reference

### Health

`GET /health`

Returns provider configuration, base URLs, and configured database paths.

### Live TfL

`GET /api/routes`

Query params:

- `mode`, default `bus`
- `query`
- `serviceType`, `Regular` or `Night`
- `limit`

`GET /api/routes/:routeId`

Returns route metadata and statuses.

`GET /api/routes/:routeId/sequence`

Query params:

- `direction`, one of `inbound`, `outbound`, `all`
- `serviceType`, `Regular` or `Night`

`GET /api/routes/:routeId/arrivals`

`GET /api/tfl/route/:routeId/arrivals`

Query params:

- `stopPointId`
- `limit`

`GET /api/routes/:routeId/vehicles`

`GET /api/tfl/route/:routeId/vehicles`

Query params:

- `limit`

`GET /api/vehicles/:vehicleId/arrivals`

Returns all current arrivals associated with a vehicle id.

### Baselines And History

`GET /api/baseline/route/:routeId`

Returns:

- latest route-performance row
- trend summary
- all imported route-performance periods
- current-quarter QSI records
- coverage flags

`GET /api/static/route/:routeId/stops`

Returns one GTFS-derived selected trip pattern and ordered stops.

`GET /api/routes/:routeId/delays/summary`

Query params:

- `days`

`GET /api/delays/routes/average`

Query params:

- `days`
- `limit`

### Road Segments, Weather, And Corridor Risk

`GET /api/road-segments`

Lists configured road segments.

`GET /api/road-segments/:segmentId/traffic`

Query params:

- `refresh=true`

`GET /api/road-segments/:segmentId/weather`

Query params:

- `refresh=true`

`GET /api/road-segments/:segmentId/conditions`

Query params:

- `refresh=true`

`GET /api/weather/london`

Query params:

- `refresh=true`

`GET /api/corridor/route/:routeId/signals`

Combines TomTom traffic, TomTom incidents, Open-Meteo weather, camera/JamCam signals, and operational memory context for a route corridor.

Query params:

- `refresh=true`

### Cameras / JamCams

`GET /api/jamcams`

Lists the JamCam catalog known to the backend.

`GET /api/cameras/route/:routeId`

Returns cameras matched to a route corridor.

`GET /api/cameras/route/:routeId/telemetry`

Returns matched cameras with recent telemetry where available.

`GET /api/cameras/route/:routeId/summary`

Returns a route-level camera telemetry summary.

### Recorder Jobs

`GET /api/recorders`

Lists recorder jobs.

`GET /api/recorders/:jobId`

Returns one recorder job and total snapshot count.

`POST /api/recorders`

Request body:

```json
{
  "routes": ["55"],
  "intervalSeconds": 30,
  "startAt": "2026-04-25T12:00:00.000Z",
  "endAt": null,
  "notes": "Hackathon capture"
}
```

Validation:

- `routes` is required
- `intervalSeconds` must be between `15` and `3600` when provided
- `startAt` defaults to now
- `endAt` must be after `startAt` when provided

Status endpoints:

- `POST /api/recorders/:jobId/start`
- `POST /api/recorders/:jobId/pause`
- `POST /api/recorders/:jobId/stop`

These endpoints do not require a body. They update status and return the updated job.

## Storage

### DuckDB Tables

Core tables:

- `arrival_snapshots`
- `route_performance`
- `qsi_current_quarter`
- `recorder_jobs`
- `corridor_signals`
- `agent_memory_events`
- `agent_lessons`
- `gtfs_routes`
- `gtfs_trips`
- `gtfs_stop_times`
- `gtfs_stops`
- `gtfs_calendar`
- `gtfs_calendar_dates`

JamCam/camera tables:

- `jamcam_cameras`
- `jamcam_telemetry`

### SQLite Tables

- `route_delay_samples`

## Validation And Sanity Checks

Health:

```bash
curl "http://localhost:3001/health"
```

Route baseline:

```bash
curl "http://localhost:3001/api/baseline/route/55"
```

GTFS static stops:

```bash
curl "http://localhost:3001/api/static/route/55/stops"
```

Live arrivals:

```bash
curl "http://localhost:3001/api/tfl/route/55/arrivals"
```

Vehicle positions:

```bash
curl "http://localhost:3001/api/tfl/route/55/vehicles"
```

Weather:

```bash
curl "http://localhost:3001/api/weather/london"
```

Corridor signals:

```bash
curl "http://localhost:3001/api/corridor/route/55/signals"
```

JamCam catalog:

```bash
curl "http://localhost:3001/api/jamcams"
```

Ad hoc DuckDB query:

```bash
npm run duckdb:query -- --sql="SELECT COUNT(*) AS count FROM route_performance"
```

Useful SQL:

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

## What Data Belongs In Git

Recommended to keep in the repo:

- small normalized CSVs in `data/imports/`
- `data/raw/current-quarter.pdf` if small enough and required for reproducible import
- tiny route-performance PDF samples for parser validation

Recommended to keep local-only:

- generated DuckDB files such as `data/pulseops.duckdb`
- generated SQLite files such as `data/app.db`
- full GTFS extracted folders because they can be very large
- the full raw route-performance PDF corpus

Practical rule:

- commit small reproducible inputs
- do not commit generated databases or heavy source corpora

## Current Working State

The backend currently supports:

- live London bus monitoring through TfL
- live route arrivals and vehicle views
- coordinate fallback for vehicle output using route stop data
- route sequence and route metadata lookups
- official route-level reliability baselines
- current-quarter QSI import and lookup
- GTFS import and static route-stop lookup
- manual delay sample import and summaries
- recorder jobs for short-term operational history
- TomTom traffic and incident risk
- Open-Meteo weather risk
- derived corridor signals
- JamCam/camera route matching and telemetry summaries

## Known Behaviors And Limitations

- Dataset imports are CLI-driven; there is no general HTTP upload/import endpoint yet.
- `GET /api/static/route/:routeId/stops` returns one selected GTFS trip pattern, not every route variant.
- Route performance data is route-level historical baseline data, not per-bus telemetry.
- Some raw TfL route PDFs contain sparse or malformed cells; the normalizer preserves missing values as `null` where possible.
- TomTom features require `TOMTOM_API_KEY`.
- The server requires `TFL_APP_KEY` at startup.
- Recorder data becomes useful only after workers run long enough to collect meaningful history.
- JamCam telemetry depends on the available catalog/telemetry inputs and worker state.

## Recommended Next Work

Highest-value backend/data additions:

1. Add HTTP import endpoints:
   - `POST /api/imports/route-performance`
   - `POST /api/imports/qsi-current-quarter`
   - `POST /api/imports/delays`
   - `POST /api/imports/gtfs`

2. Standardize import responses with:
   - `rowsRead`
   - `inserted`
   - `skipped`
   - `errors`
   - `source`
   - `table`

3. Run recorder workers continuously for selected routes.

4. Decide the final route list for monitoring.

5. Broaden route-performance coverage beyond Route `55`.

6. Keep improving camera/JamCam telemetry quality and signal weighting.

## Bottom Line

PulseOPS now has the backend foundation for a London bus operations product: live TfL state, official route baselines, current QSI context, GTFS structure, local operational history, traffic/weather risk, and camera-assisted corridor signals. The next major step is less about core backend plumbing and more about running imports/workers continuously, broadening route coverage, and exposing import workflows through safe POST APIs.
