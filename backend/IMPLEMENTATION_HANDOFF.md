# Backend Handoff

This document explains:

- what has been implemented
- how the backend is meant to work
- what data is already live
- what data still needs to be added next

## What We Built

The backend now supports the London bus hackathon stack:

- `TfL Unified API` for live arrivals, route lookups, route sequence, and live vehicles
- `DuckDB` for operational history and baseline storage
- `TfL route performance CSV import` for route-level EWT and mileage baseline
- `TomTom Traffic Flow + Incidents` for upstream corridor risk
- `Open-Meteo` for weather risk
- `GTFS import support` for static route and stop data
- `Recorder jobs` so we can capture live TfL arrivals every 30 seconds or on a custom interval

## What Is Working Now

### Live TfL

These endpoints are working:

- `GET /api/tfl/route/:routeId/arrivals`
- `GET /api/tfl/route/:routeId/vehicles`
- `GET /api/routes`
- `GET /api/routes/:routeId`
- `GET /api/routes/:routeId/sequence`
- `GET /api/routes/:routeId/arrivals`
- `GET /api/routes/:routeId/vehicles`
- `GET /api/vehicles/:vehicleId/arrivals`

Important detail:

- Route `55` was tested live.
- Vehicle results are enriched with route stop coordinates, so vehicles now return usable `lat/lon` values even when TfL does not provide direct coordinates in the prediction payload.

### Weather

This endpoint is working:

- `GET /api/weather/london`

Behavior:

- uses Open-Meteo
- caches responses
- returns current conditions plus a short hourly preview

### Corridor Risk

This endpoint is working:

- `GET /api/corridor/route/:routeId/signals`

Behavior:

- derives a corridor from the TfL route sequence
- calls TomTom flow
- calls TomTom incidents
- calls Open-Meteo
- normalizes the result into a clean signal list

Signals currently include:

- `speed_collapse`
- `traffic_incident`
- `road_closure`
- `weather_risk`

Important detail:

- the signal output was cleaned up so it returns a ranked top set instead of dumping every incident in the full corridor bounding box

### Recorder Jobs

These endpoints are working:

- `GET /api/recorders`
- `GET /api/recorders/:jobId`
- `POST /api/recorders`
- `POST /api/recorders/:jobId/start`
- `POST /api/recorders/:jobId/pause`
- `POST /api/recorders/:jobId/stop`

The recorder worker is also working:

- `npm run recorder:once`
- `npm run recorder:worker`

Behavior:

- creates jobs for one route or many routes
- supports custom interval seconds
- fetches live TfL arrivals
- writes snapshots into DuckDB table `arrival_snapshots`

### Route Performance Baseline

This endpoint is working:

- `GET /api/baseline/route/:routeId`

The import command is working:

- `npm run import:route-performance -- --file=./data/imports/route-performance.csv`

Behavior:

- loads official route-level baseline rows into DuckDB table `route_performance`
- supports the fields:
  - `route_id`
  - `period`
  - `year_band`
  - `ewt_min`
  - `mileage_operated_pct`
  - `minimum_ewt_standard`
  - `source`

Current imported baseline data in the repo:

- [route-performance-route-55.csv](C:/Users/anton/Desktop/SanLondonTest/backend/data/imports/route-performance-route-55.csv:1)
- this contains Route `55` period history for:
  - `24_25_to_25_26`
  - `23_24_to_24_25`

Important detail:

- Route `55` baseline has now been normalized into importer format and is ready to use
- the current schema stores `minimum_ewt_standard`
- the current schema does not yet store the separate mileage minimum standard `98.00`

### GTFS Static Import

The import path exists and has now been validated with a real GTFS folder:

- `npm run import:gtfs -- --path=./data/imports/gtfs.zip`
- `npm run import:gtfs -- --path=./data/london_gtfs`

Supported files:

- `routes.txt`
- `trips.txt`
- `stop_times.txt`
- `stops.txt`
- `calendar.txt`
- `calendar_dates.txt`

Current static lookup endpoint:

- `GET /api/static/route/:routeId/stops`

Imported GTFS dataset now present in the workspace:

- `backend/data/london_gtfs`

What was verified from that import:

- `gtfs_routes`, `gtfs_trips`, `gtfs_stop_times`, `gtfs_stops`, `gtfs_calendar`, and `gtfs_calendar_dates` loaded into DuckDB
- `gtfs_stop_times` imported with `18,918,914` rows
- Route `55` resolves from `gtfs_routes`
- Route `55` static stop lookup returned `49` stops for a trip pattern

Example Route `55` stops returned from GTFS:

- Great Titchfield Street / Oxford Circus Station
- Tottenham Court Road Station
- Tottenham Court Road Station / New Oxford Street
- Museum Street
- Bloomsbury Square

## How The Backend Is Meant To Work

## 1. Live operational layer

TfL is the live source of truth.

For any route:

- fetch live arrivals
- deduplicate vehicle positions
- expose route and stop sequence data

This powers:

- current route state
- near-term operational view
- live dashboard calls

## 2. Recorder layer

The recorder converts the live TfL feed into short-term operational history.

Flow:

1. create a recorder job
2. worker checks for due jobs
3. worker calls TfL arrivals for each route in the job
4. worker inserts rows into `arrival_snapshots`
5. future queries can use that table as short-term history

This is the replacement for the earlier idea of inventing 30 days of historical per-bus delay data.

## 3. Static schedule layer

GTFS is meant to provide:

- route structure
- stop sequence
- trip patterns
- stop metadata
- timetable context

This is useful when we want to compare:

- scheduled pattern vs live arrivals
- route structure vs upstream corridor risk
- stop lookup and route/stop joins

## 4. Historical baseline layer

The TfL route performance report is meant to provide:

- EWT baseline
- mileage operated percentage
- route-level reliability trend

This is not per-bus telemetry.

It is meant for statements like:

- `Route 55 has historically exceeded its EWT standard`
- `This route's baseline reliability is weak even before current disruption`

## 5. Risk layer

TomTom and Open-Meteo provide the upstream risk context.

TomTom gives:

- traffic flow
- incidents
- closures

Open-Meteo gives:

- rain
- precipitation
- wind
- visibility
- general weather friction

The corridor endpoint combines these into explainable signals that can be shown in the app or used in alerting.

## Storage

Primary storage is DuckDB.

Current DuckDB tables:

- `arrival_snapshots`
- `route_performance`
- `recorder_jobs`

The backend also still has older SQLite delay code from the earlier version, but that is no longer the main data path for the hackathon stack.

## Current Acceptance State

The following was tested successfully against a clean local backend instance:

- live Route `55` arrivals returned data
- live Route `55` vehicles returned data
- all tested Route `55` vehicles had coordinates
- weather endpoint returned data and cached correctly
- corridor signals endpoint returned live signals and refreshed on demand
- recorder worker inserted live Route `55` snapshots into DuckDB
- route performance baseline query returned sane values for Route `55`
- GTFS import succeeded from `backend/data/london_gtfs`
- Route `55` static GTFS stop lookup returned data

Example acceptance outcomes from the latest run:

- `arrivalsCount = 25`
- `vehiclesCount = 19`
- `vehiclesWithCoordinates = 19`
- `weatherCachedSecondCall = true`
- `corridorSignalsCount = 8`
- `corridorHighestSeverity = critical`
- `snapshotCount for route 55 = 295`
- latest baseline sample for `55`:
  - `ewt_min = 1.33`
  - `mileage_operated_pct = 95.86`
- GTFS `stop_times` row count:
  - `18,918,914`
- Route `55` static stop pattern:
  - `49` stops returned from one GTFS trip pattern

## What Data We Still Need Next

This is the important next-data checklist.

### 1. Full route performance coverage

We now have normalized Route `55` baseline data.

What is still missing is wider coverage if you want more than Route `55`.

We need:

- the full TfL bus route performance file, or
- additional normalized route CSV rows for every route you want in the demo

Expected header:

```csv
route_id,period,year_band,ewt_min,mileage_operated_pct,minimum_ewt_standard,source
```

Place it in:

- `backend/data/imports/route-performance.csv`

Then run:

```bash
npm run import:route-performance -- --file=./data/imports/route-performance.csv
```

### 2. Mileage minimum standard storage

Your Route `55` source includes two standards:

- EWT minimum standard `1.30`
- mileage minimum standard `98.00`

Right now we only store:

- `minimum_ewt_standard`

What is still missing if you want full baseline fidelity:

- add a `minimum_mileage_standard_pct` column
- expose it in the baseline endpoint

This is not blocking for the current demo, but it is a real schema gap.

### 3. Longer-lived recorder data

The recorder works now, but it only becomes useful when it is allowed to run over time.

We need:

- the worker running continuously
- one or more active recorder jobs
- enough capture duration to build meaningful operational history

Minimum practical next step:

- run a Route `55` job for a few hours

Better next step:

- keep it running through the hackathon period

### 4. Route list to monitor

The system supports multiple routes, but we need to decide which ones to track.

We need:

- a final route list for recording
- at minimum `55`
- any backup or comparison routes you want in the demo

### 5. Optional corridor configuration

The current corridor logic derives geometry from TfL route sequence automatically.

That is good enough for now, but later we may want a curated config for:

- cleaner corridor names
- fixed TomTom probe points
- route-specific distance-ahead tuning

This is optional, not blocking.

## What To Do Next

Recommended next sequence:

1. import the Route `55` baseline CSV or the full TfL route performance file
2. decide whether the mileage minimum standard also needs to be stored
3. create a recorder job for Route `55`
4. run the recorder worker continuously
5. verify `arrival_snapshots` is growing over time
6. decide whether additional routes should also be captured

## Useful Commands

Start the API:

```bash
npm start
```

Run the worker once:

```bash
npm run recorder:once
```

Run the worker continuously:

```bash
npm run recorder:worker
```

Import route performance:

```bash
npm run import:route-performance -- --file=./data/imports/route-performance-route-55.csv
```

Import GTFS:

```bash
npm run import:gtfs -- --path=./data/london_gtfs
```

Check Route 55 snapshot count:

```sql
SELECT COUNT(*) FROM arrival_snapshots WHERE route_id = '55';
```

Check Route 55 baseline:

```sql
SELECT route_id, ewt_min, mileage_operated_pct
FROM route_performance
WHERE route_id = '55';
```

Test live arrivals:

```bash
curl "http://localhost:3001/api/tfl/route/55/arrivals"
```

Test weather:

```bash
curl "http://localhost:3001/api/weather/london"
```

Test corridor signals:

```bash
curl "http://localhost:3001/api/corridor/route/55/signals"
```

## Bottom Line

The backend is now set up to support:

- live London bus monitoring
- short-term operational history from recurring live snapshots
- official route-level reliability baseline
- upstream traffic and weather risk

What we need next is not more backend code first.

What we need next is:

- broader route performance coverage beyond Route `55`
- optional storage for mileage minimum standard
- recorder runtime collecting data over time
