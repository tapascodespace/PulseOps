# Post-Side Dataset Handoff

This file is for whoever works on the backend POST/import side next.

Scope:

- which datasets exist now
- the columns the current backend reads/writes
- what counts as input
- what comes out in API responses
- which parts are POST-related vs read-only

## Quick Summary

Current write flows:

- `POST /api/recorders` creates recorder jobs
- recorder worker writes live TfL snapshots into DuckDB
- `npm run import:route-performance -- --file=...` imports normalized route baseline CSV
- `npm run import:qsi-current-quarter -- --file=...` imports current-quarter QSI PDF into DuckDB
- `npm run import:delays -- --file=...` imports sample/manual delay CSV or JSON into SQLite
- `npm run import:gtfs -- --path=...` imports GTFS text files into DuckDB

Current read flows:

- `GET /api/baseline/route/:routeId`
- `GET /api/routes/:routeId/delays/summary`
- `GET /api/delays/routes/average`
- `GET /api/static/route/:routeId/stops`
- `GET /api/tfl/route/:routeId/arrivals`
- `GET /api/tfl/route/:routeId/vehicles`

Important:

- there is no generic dataset upload POST endpoint yet
- imports are currently done by CLI scripts, not HTTP POSTs

## 1. Route Performance Dataset

Purpose:

- historical route baseline
- used for EWT and mileage trend/history
- returned by `GET /api/baseline/route/:routeId`

Source files:

- `backend/data/imports/route-performance-route-55.csv`
- `backend/data/imports/route-performance-routes.csv`
- `backend/data/imports/route-performance.csv`

Expected import header:

```csv
route_id,period,year_band,ewt_min,mileage_operated_pct,minimum_ewt_standard,minimum_mileage_standard_pct,source
```

Columns and usage:

| Column | Required | Meaning | Used as |
| --- | --- | --- | --- |
| `route_id` | yes | TfL route id, for example `55` | primary lookup key |
| `period` | yes | TfL period label, `P11` to `P10` | trend ordering |
| `year_band` | yes | normalized year range, for example `24_25_to_25_26` | trend grouping |
| `ewt_min` | no | excess waiting time in minutes | main reliability metric |
| `mileage_operated_pct` | no | operated mileage percentage | route performance metric |
| `minimum_ewt_standard` | no | threshold for acceptable EWT | used to compute `exceedsStandard` |
| `minimum_mileage_standard_pct` | no | threshold for acceptable mileage % | stored now, not yet used in summary logic |
| `source` | yes | provenance, for example `tfl_route_report` or `tfl_route_report_pdf` | dedupe/import identity |

Stored DuckDB table:

- `route_performance`

Stored columns are the same names as above.

Output shape used by API:

```json
{
  "routeId": "55",
  "count": 26,
  "latest": {
    "routeId": "55",
    "period": "P10",
    "yearBand": "24_25_to_25_26",
    "ewtMin": 1.2,
    "mileageOperatedPct": 98.1,
    "minimumEwtStandard": 1.3,
    "minimumMileageStandardPct": 98,
    "source": "tfl_route_report"
  },
  "trendSummary": {
    "exceedsStandard": false,
    "message": "This route is within or below its latest EWT standard."
  },
  "periods": [...]
}
```

Notes for POST/import work:

- importer accepts canonical header above
- legacy CSV without `minimum_mileage_standard_pct` is still accepted, but that field becomes `null`
- duplicate identity is effectively `route_id + period + year_band + source`

## 2. Current Quarter QSI Dataset

Purpose:

- current-quarter service quality snapshot from TfL PDF
- also returned by `GET /api/baseline/route/:routeId`

Source:

- PDF import via `npm run import:qsi-current-quarter -- --file=...`

Stored DuckDB table:

- `qsi_current_quarter`

Columns and usage:

| Column | Meaning | Used as |
| --- | --- | --- |
| `route_id` | TfL route id | route lookup |
| `quarter` | quarter label from PDF | display and grouping |
| `report_range` | report date range from PDF | display |
| `service_class` | `high_frequency` or `low_frequency` | decides which metric family applies |
| `comparison_metric` | `ewt` or `on_time_pct` | tells frontend how to interpret `comparison_value` |
| `comparison_value` | main comparable metric value | display/highlight metric |
| `scheduled_waiting_time_min` | scheduled wait | high-frequency only |
| `excess_waiting_time_min` | excess wait | high-frequency only |
| `average_waiting_time_min` | average wait | high-frequency only |
| `awt_swt_ratio` | average/scheduled ratio | high-frequency only |
| `wait_under_10_pct` | waits under 10 min | high-frequency only |
| `wait_10_to_20_pct` | waits 10-20 min | high-frequency only |
| `wait_20_to_30_pct` | waits 20-30 min | high-frequency only |
| `wait_over_30_pct` | waits over 30 min | high-frequency only |
| `long_gaps_pct` | long gap share | high-frequency only |
| `on_time_pct` | on-time share | low-frequency only |
| `non_arrival_or_not_linked_pct` | missed/non-linked share | low-frequency only |
| `early_pct` | early departures share | low-frequency only |
| `late_pct` | late share | low-frequency only |
| `source` | provenance | dedupe/import identity |

Output shape in baseline endpoint:

```json
{
  "currentQuarterQsi": {
    "count": 1,
    "records": [
      {
        "routeId": "55",
        "quarter": "Quarter 1",
        "reportRange": "1 April 2026 to 30 June 2026",
        "serviceClass": "high_frequency",
        "comparisonMetric": "ewt",
        "comparisonValue": 1.4,
        "scheduledWaitingTimeMin": 4.5,
        "excessWaitingTimeMin": 1.4,
        "averageWaitingTimeMin": 5.9,
        "awtSwtRatio": 1.31,
        "waitUnder10Pct": 80.1,
        "wait10To20Pct": 12.2,
        "wait20To30Pct": 4.5,
        "waitOver30Pct": 3.2,
        "longGapsPct": 2.1,
        "onTimePct": null,
        "nonArrivalOrNotLinkedPct": null,
        "earlyPct": null,
        "latePct": null,
        "source": "tfl_qsi_current_quarter_pdf"
      }
    ]
  }
}
```

Notes for POST/import work:

- no HTTP upload route exists yet
- importer parses PDF text directly and writes normalized rows
- duplicate identity is `route_id + quarter + report_range + service_class + source`

## 3. Manual Delay Sample Dataset

Purpose:

- simple imported historical delay samples
- used by:
  - `GET /api/routes/:routeId/delays/summary`
  - `GET /api/delays/routes/average`

Source file example:

- `backend/data/imports/delay-sample.csv`

Accepted input fields:

| Input field | Required | Meaning |
| --- | --- | --- |
| `route_id` or `routeId` | yes | route id |
| `sampled_at` or `sampledAt` | yes | ISO timestamp |
| `delay_seconds` or `delaySeconds` | yes | delay value in seconds |
| `direction` | no | inbound/outbound/etc |
| `service_type` or `serviceType` | no | `Regular`, `Night`, etc |

SQLite table:

- `route_delay_samples`

Stored columns:

| Stored column | Comes from | Meaning |
| --- | --- | --- |
| `id` | auto | row id |
| `route_id` | input | route id |
| `sampled_at` | input | normalized ISO timestamp |
| `delay_seconds` | input | numeric delay |
| `direction` | input | optional direction |
| `service_type` | input | optional service type |
| `source_file` | importer | basename of imported file |
| `meta_json` | importer | full original row payload |
| `created_at` | DB default | insert timestamp |

Uniqueness rule:

- unique on `route_id + sampled_at + source_file`

Output shape for route summary:

```json
{
  "routeId": "55",
  "days": 30,
  "sampleCount": 12,
  "avgDelaySeconds": 64.5,
  "minDelaySeconds": 10,
  "maxDelaySeconds": 180,
  "p50DelaySeconds": 55,
  "p95DelaySeconds": 170,
  "firstSampleAt": "2026-04-01T08:00:00.000Z",
  "lastSampleAt": "2026-04-25T08:00:00.000Z"
}
```

Output shape for average-by-route:

```json
{
  "days": 30,
  "count": 2,
  "routes": [
    {
      "routeId": "25",
      "avgDelaySeconds": 90,
      "sampleCount": 2,
      "firstSampleAt": "2026-04-20T09:15:00.000Z",
      "lastSampleAt": "2026-04-22T09:15:00.000Z"
    }
  ]
}
```

Notes for POST/import work:

- still CLI-only import, no POST endpoint
- JSON array import is also supported with the same logical fields

## 4. Recorder Job Dataset

Purpose:

- this is the only actual POST-created backend dataset right now
- drives recurring live TfL snapshot capture

Create endpoint:

- `POST /api/recorders`

Request body:

```json
{
  "routes": ["55"],
  "intervalSeconds": 30,
  "startAt": "2026-04-25T09:00:00Z",
  "endAt": "2026-04-25T11:00:00Z",
  "notes": "Hackathon capture"
}
```

Request fields:

| Field | Required | Meaning |
| --- | --- | --- |
| `routes` | yes | array of route ids |
| `intervalSeconds` | no | polling interval, must be `15` to `3600` |
| `startAt` | no | first scheduled run time, defaults to now |
| `endAt` | no | optional stop time, must be after `startAt` |
| `notes` | no | free text |

DuckDB table:

- `recorder_jobs`

Stored columns:

| Column | Meaning |
| --- | --- |
| `job_id` | UUID |
| `routes_json` | JSON array of route ids |
| `interval_seconds` | polling interval |
| `start_at` | start timestamp |
| `end_at` | optional end timestamp |
| `status` | `active`, `paused`, or `stopped` |
| `notes` | optional notes |
| `last_error` | latest run error if any |
| `created_at` | created timestamp |
| `updated_at` | last update timestamp |
| `last_run_at` | last execution time |
| `next_run_at` | next scheduled run |
| `stopped_at` | stop timestamp |

Create response:

```json
{
  "jobId": "uuid",
  "routes": ["55"],
  "intervalSeconds": 30,
  "startAt": "2026-04-25T09:00:00.000Z",
  "endAt": "2026-04-25T11:00:00.000Z",
  "status": "active",
  "notes": "Hackathon capture",
  "lastError": null,
  "createdAt": "2026-04-25T08:59:00.000Z",
  "updatedAt": "2026-04-25T08:59:00.000Z",
  "lastRunAt": null,
  "nextRunAt": "2026-04-25T09:00:00.000Z",
  "stoppedAt": null
}
```

Related POST endpoints:

- `POST /api/recorders/:jobId/start`
- `POST /api/recorders/:jobId/pause`
- `POST /api/recorders/:jobId/stop`

These do not take a body. They just update status and return the updated job.

## 5. Arrival Snapshot Dataset

Purpose:

- generated by recorder jobs from live TfL arrivals
- gives short-term operational history

Writer:

- recorder worker, not direct user POST body

DuckDB table:

- `arrival_snapshots`

Stored columns:

| Column | Source | Meaning |
| --- | --- | --- |
| `captured_at` | worker runtime | when snapshot was taken |
| `route_id` | recorder job route | route being captured |
| `vehicle_id` | TfL prediction | vehicle id |
| `trip_id` | TfL prediction | trip id |
| `stop_id` | TfL prediction `naptanId` | next stop id |
| `stop_name` | TfL prediction `stationName` | next stop name |
| `direction` | TfL prediction | direction text |
| `time_to_station_sec` | TfL prediction `timeToStation` | ETA in seconds |
| `expected_arrival` | TfL prediction `expectedArrival` | ETA timestamp |

Current usage:

- stored for future analytics/history queries
- not yet exposed in a dedicated read endpoint

## 6. GTFS Static Dataset

Purpose:

- route-stop structure and scheduled stop metadata
- used by `GET /api/static/route/:routeId/stops`

Import source files:

- `routes.txt`
- `trips.txt`
- `stop_times.txt`
- `stops.txt`
- `calendar.txt`
- `calendar_dates.txt`

Important:

- importer loads every column from each GTFS text file into DuckDB as raw varchar columns
- current backend only uses a subset of those columns

Columns currently used by the code:

| Table | Columns used now | Why |
| --- | --- | --- |
| `gtfs_routes` | `route_id`, `route_short_name`, `route_long_name` | match route lookup |
| `gtfs_trips` | `trip_id`, `route_id` | choose one trip pattern |
| `gtfs_stop_times` | `trip_id`, `stop_sequence`, `stop_id`, `arrival_time`, `departure_time` | ordered stop list |
| `gtfs_stops` | `stop_id`, `stop_name`, `stop_lat`, `stop_lon` | stop metadata |

Output shape:

```json
{
  "routeId": "55",
  "count": 49,
  "stops": [
    {
      "routeLabel": "55",
      "tripId": "some_trip",
      "stopSequence": "1",
      "stopId": "490000173A",
      "stopName": "Oxford Circus Station",
      "stopLat": "51.5152",
      "stopLon": "-0.1419",
      "arrivalTime": "05:10:00",
      "departureTime": "05:10:00"
    }
  ]
}
```

Notes for POST/import work:

- no POST endpoint yet
- if someone builds upload APIs later, keep raw import tables and add validation before load

## 7. Live TfL Payloads Used By Read Endpoints

These are not stored as imported datasets by default, but they matter for output contracts.

Routes/arrivals output fields:

| Output field | Comes from |
| --- | --- |
| `predictionId` | TfL `id` |
| `tripId` | TfL `tripId` |
| `vehicleId` | TfL `vehicleId` |
| `routeId` | TfL `lineId` |
| `routeName` | TfL `lineName` |
| `stopPointId` | TfL `naptanId` |
| `stopName` | TfL `stationName` |
| `stopIndicator` | TfL `platformName` |
| `direction` | TfL `direction` |
| `destination` | TfL `destinationName` |
| `towards` | TfL `towards` |
| `etaSeconds` | TfL `timeToStation` |
| `expectedArrival` | TfL `expectedArrival` |
| `mode` | TfL `modeName` |
| `bearing` | TfL `bearing` |
| `timestamp` | TfL `timestamp` |
| `lat` | TfL `lat` |
| `lon` | TfL `lon` |

Vehicle output fields:

| Output field | Comes from |
| --- | --- |
| `vehicleId` | TfL |
| `tripId` | TfL |
| `routeId` | TfL |
| `routeName` | TfL |
| `destination` | TfL |
| `nextStopPointId` | TfL |
| `nextStopName` | TfL |
| `etaSeconds` | TfL |
| `bearing` | TfL |
| `lat` | TfL direct or route sequence stop fallback |
| `lon` | TfL direct or route sequence stop fallback |
| `positionSource` | `"prediction"` or `"stopPoint"` |
| `timestamp` | TfL |

## Recommended Next POST-Side Work

If the next person is building backend POST APIs, the highest-value additions are:

1. `POST /api/imports/route-performance`
   Accept CSV upload or file reference, validate header, then call the existing importer.

2. `POST /api/imports/qsi-current-quarter`
   Accept PDF upload or file reference, run the PDF importer, return import summary.

3. `POST /api/imports/delays`
   Accept CSV/JSON payload, reuse the same validation rules already in `import-delays.ts`.

4. `POST /api/imports/gtfs`
   Accept zip path/upload, import to raw GTFS tables, return imported table names.

5. Add import result responses with:
   `rowsRead`, `inserted`, `skipped`, `errors`, `source`, `table`

That would let the frontend or an ops tool work with the backend write side without needing CLI access.
