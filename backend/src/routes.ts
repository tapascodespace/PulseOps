import { randomUUID } from "node:crypto";
import { FastifyInstance, FastifyReply } from "fastify";
import { config } from "./config";
import { fetchWithCache, MemoryCache } from "./lib/cache";
import { buildFallbackAiDecision, requestAiDecision } from "./lib/ai-service";
import {
    buildCorridorSignals,
    deriveRouteCorridor,
    UpstreamCorridorSignal,
} from "./lib/corridor-signals";
import { delayDatabase } from "./lib/db";
import { duckDbExecute, duckDbQuery, coerceNumber } from "./lib/duckdb";
import { getGtfsRouteStops } from "./lib/gtfs";
import { ExternalApiError } from "./lib/http";
import { getRouteGeometry, RouteGeometryError } from "./lib/route-geometry";
import {
    compareJamCamTelemetry,
    getJamCamCatalog,
    getMatchedJamCamsWithTelemetry,
    isFreshJamCamTelemetry,
    summarizeRouteJamCams,
    type JamCamMatchedCamera,
} from "./lib/jamcams";
import { LocationWeather, openMeteoClient } from "./lib/open-meteo";
import { getMemoryHealth, getMemoryProvider, type MemoryLesson } from "./lib/memory";
import {
    createRecorderJob,
    getRecorderJob,
    listRecorderJobs,
    updateRecorderJobStatus,
} from "./lib/recorders";
import { buildRouteDecisionRequest } from "./lib/route-decision";
import { getRoadSegment, listRoadSegments } from "./lib/road-segments";
import { getQsiCurrentQuarterByRoute } from "./lib/qsi-current-quarter";
import { getRoutePerformance } from "./lib/route-performance";
import { TomTomIncident, tomtomIncidentsClient } from "./lib/tomtom-incidents";
import { TrafficConditions, tomtomClient } from "./lib/tomtom";
import {
    RouteDirection,
    ServiceType,
    TflApiError,
    TflLine,
    TflPrediction,
    TflRouteSequence,
    tflClient,
} from "./lib/tfl";

const VALID_ID = /^[A-Za-z0-9_-]+$/;
const VALID_QUERY = /^[A-Za-z0-9 _-]+$/;
const DEFAULT_MODE = "bus";
const trafficCache = new MemoryCache<TrafficConditions>();
const weatherCache = new MemoryCache<LocationWeather>();
const incidentsCache = new MemoryCache<TomTomIncident[]>();

type NormalizedVehicle = ReturnType<typeof normalizeVehicles>[number];
const vehicleBulkCache = new MemoryCache<NormalizedVehicle[]>();
const VEHICLE_BULK_CACHE_TTL_MS = 30_000;

type RouteListQuery = {
    mode?: string;
    query?: string;
    serviceType?: ServiceType;
    limit?: string;
};

type RouteParams = {
    routeId: string;
};

type VehicleParams = {
    vehicleId: string;
};

type SegmentParams = {
    segmentId: string;
};

type JobParams = {
    jobId: string;
};

type RouteArrivalsQuery = {
    stopPointId?: string;
    limit?: string;
};

type RouteSequenceQuery = {
    direction?: RouteDirection;
    serviceType?: ServiceType;
};

type RouteGeometryQuery = {
    direction?: RouteDirection;
    serviceType?: ServiceType;
};

type DelaySummaryQuery = {
    days?: string;
};

type DelayAverageQuery = {
    days?: string;
    limit?: string;
};

type RefreshQuery = {
    refresh?: string;
};

type AiDecisionQuery = RefreshQuery & {
    question?: string;
};

type CreateRecorderBody = {
    routes?: string[];
    intervalSeconds?: number;
    startAt?: string;
    endAt?: string | null;
    notes?: string;
};

function assertId(value: string, label: string): string {
    const normalized = value.trim();

    if (!normalized || !VALID_ID.test(normalized)) {
        throw new Error(`Invalid ${label}`);
    }

    return normalized;
}

function parseOptionalQuery(value?: string): string | undefined {
    if (!value) {
        return undefined;
    }

    const normalized = value.trim();

    if (!normalized) {
        return undefined;
    }

    if (normalized.length > 50 || !VALID_QUERY.test(normalized)) {
        throw new Error("Invalid query");
    }

    return normalized;
}

function parseOptionalQuestion(value?: string): string | undefined {
    if (!value) {
        return undefined;
    }

    const normalized = value.trim();

    if (!normalized) {
        return undefined;
    }

    if (normalized.length > 500) {
        throw new Error("Question must be 500 characters or fewer");
    }

    return normalized;
}

function parseLimit(value?: string, fallback = 25, max = 100): number {
    if (!value) {
        return fallback;
    }

    const parsed = Number(value);

    if (!Number.isInteger(parsed) || parsed < 1 || parsed > max) {
        throw new Error(`Limit must be between 1 and ${max}`);
    }

    return parsed;
}

function parsePositiveDays(value?: string): number {
    return parseLimit(value, 30, 365);
}

function parseServiceType(value?: ServiceType): ServiceType {
    return value === "Night" ? "Night" : "Regular";
}

function parseDirection(value?: RouteDirection): RouteDirection {
    if (value === "inbound" || value === "outbound" || value === "all") {
        return value;
    }

    return "all";
}

function parseRefresh(value?: string): boolean {
    return value === "true" || value === "1";
}

function normalizeStatuses(line: TflLine) {
    return (line.lineStatuses ?? []).map((status) => ({
        severity: status.statusSeverityDescription ?? null,
        reason: status.reason ?? null,
    }));
}

function normalizeRoutes(line: TflLine) {
    const seen = new Set<string>();

    return (line.routeSections ?? []).flatMap((section) => {
        const normalized = {
            name: section.name ?? null,
            direction: section.direction ?? null,
            origin: section.originator ?? null,
            destination: section.destination ?? null,
            serviceType: section.serviceType ?? null,
        };
        const key = JSON.stringify(normalized);

        if (seen.has(key)) {
            return [];
        }

        seen.add(key);
        return [normalized];
    });
}

function normalizeLine(line: TflLine) {
    return {
        id: line.id ?? null,
        name: line.name ?? null,
        mode: line.modeName ?? null,
        statuses: normalizeStatuses(line),
        routes: normalizeRoutes(line),
    };
}

function normalizePrediction(prediction: TflPrediction) {
    return {
        predictionId: prediction.id ?? null,
        tripId: prediction.tripId ?? null,
        vehicleId: prediction.vehicleId ?? null,
        routeId: prediction.lineId ?? null,
        routeName: prediction.lineName ?? null,
        stopPointId: prediction.naptanId ?? null,
        stopName: prediction.stationName ?? null,
        stopIndicator: prediction.platformName ?? null,
        direction: prediction.direction ?? null,
        destination: prediction.destinationName ?? null,
        towards: prediction.towards ?? null,
        etaSeconds: prediction.timeToStation ?? null,
        expectedArrival: prediction.expectedArrival ?? null,
        mode: prediction.modeName ?? null,
        bearing: prediction.bearing ?? null,
        timestamp: prediction.timestamp ?? null,
        lat: prediction.lat ?? null,
        lon: prediction.lon ?? null,
    };
}

function normalizeArrivals(
    predictions: TflPrediction[],
    options: { stopPointId?: string; limit: number },
) {
    return predictions
        .filter((prediction) =>
            options.stopPointId
                ? prediction.naptanId === options.stopPointId
                : true,
        )
        .sort((left, right) => {
            const leftEta = left.timeToStation ?? Number.MAX_SAFE_INTEGER;
            const rightEta = right.timeToStation ?? Number.MAX_SAFE_INTEGER;
            return leftEta - rightEta;
        })
        .slice(0, options.limit)
        .map(normalizePrediction);
}

function buildStopPointCoordinateIndex(sequence: TflRouteSequence) {
    const index = new Map<string, { lat: number | null; lon: number | null }>();

    for (const branch of sequence.stopPointSequences ?? []) {
        for (const stop of branch.stopPoint ?? []) {
            if (!stop.id || index.has(stop.id)) {
                continue;
            }

            index.set(stop.id, {
                lat: stop.lat ?? null,
                lon: stop.lon ?? null,
            });
        }
    }

    return index;
}

function normalizeVehicles(
    predictions: TflPrediction[],
    limit: number,
    stopPointCoordinates?: Map<string, { lat: number | null; lon: number | null }>,
) {
    const byVehicle = new Map<string, TflPrediction>();

    for (const prediction of predictions) {
        const vehicleId = prediction.vehicleId?.trim();

        if (!vehicleId) {
            continue;
        }

        const existing = byVehicle.get(vehicleId);
        const currentEta = prediction.timeToStation ?? Number.MAX_SAFE_INTEGER;
        const existingEta = existing?.timeToStation ?? Number.MAX_SAFE_INTEGER;

        if (!existing || currentEta < existingEta) {
            byVehicle.set(vehicleId, prediction);
        }
    }

    return [...byVehicle.values()]
        .sort((left, right) => {
            const leftEta = left.timeToStation ?? Number.MAX_SAFE_INTEGER;
            const rightEta = right.timeToStation ?? Number.MAX_SAFE_INTEGER;
            return leftEta - rightEta;
        })
        .slice(0, limit)
        .map((prediction) => {
            const stopCoordinates = prediction.naptanId
                ? stopPointCoordinates?.get(prediction.naptanId)
                : undefined;
            const lat = prediction.lat ?? stopCoordinates?.lat ?? null;
            const lon = prediction.lon ?? stopCoordinates?.lon ?? null;
            const positionSource =
                prediction.lat !== undefined && prediction.lon !== undefined
                    ? "prediction"
                    : stopCoordinates
                      ? "stopPoint"
                      : null;

            return {
                vehicleId: prediction.vehicleId ?? null,
                tripId: prediction.tripId ?? null,
                routeId: prediction.lineId ?? null,
                routeName: prediction.lineName ?? null,
                destination: prediction.destinationName ?? null,
                nextStopPointId: prediction.naptanId ?? null,
                nextStopName: prediction.stationName ?? null,
                etaSeconds: prediction.timeToStation ?? null,
                bearing: prediction.bearing ?? null,
                lat,
                lon,
                positionSource,
                timestamp: prediction.timestamp ?? null,
            };
        });
}

function normalizeSequence(sequence: TflRouteSequence) {
    return {
        routeId: sequence.lineId ?? null,
        routeName: sequence.lineName ?? null,
        direction: sequence.direction ?? null,
        branches: (sequence.stopPointSequences ?? []).map((branch) => ({
            branchId: branch.branchId ?? null,
            serviceType: branch.serviceType ?? null,
            direction: branch.direction ?? null,
            stopPoints: (branch.stopPoint ?? []).map((stop) => ({
                id: stop.id ?? null,
                name: stop.name ?? null,
                lat: stop.lat ?? null,
                lon: stop.lon ?? null,
                indicator: stop.indicator ?? stop.stopLetter ?? null,
                towards: stop.towards ?? null,
                zone: stop.zone ?? null,
            })),
        })),
    };
}

function routeScore(route: ReturnType<typeof normalizeLine>, query?: string): number {
    if (!query) {
        return 0;
    }

    const routeId = route.id?.toLowerCase() ?? "";
    const routeName = route.name?.toLowerCase() ?? "";
    const search = query.toLowerCase();

    if (routeId === search) {
        return 0;
    }

    if (routeId.startsWith(search)) {
        return 1;
    }

    if (routeName.startsWith(search)) {
        return 2;
    }

    if (routeId.includes(search)) {
        return 3;
    }

    if (routeName.includes(search)) {
        return 4;
    }

    return 5;
}

function filterAndSortRoutes(routes: TflLine[], query?: string, limit = 50) {
    const normalizedQuery = query?.toLowerCase();
    const filtered = routes
        .map(normalizeLine)
        .filter((route) => {
            if (!normalizedQuery) {
                return true;
            }

            const id = route.id?.toLowerCase() ?? "";
            const name = route.name?.toLowerCase() ?? "";
            return id.includes(normalizedQuery) || name.includes(normalizedQuery);
        })
        .sort((left, right) => {
            const score = routeScore(left, query) - routeScore(right, query);

            if (score !== 0) {
                return score;
            }

            return (left.id ?? "").localeCompare(right.id ?? "", undefined, {
                numeric: true,
                sensitivity: "base",
            });
        });

    return filtered.slice(0, limit);
}

function normalizeSegmentWeather(weather: LocationWeather, segmentId: string) {
    return {
        segmentId,
        provider: weather.provider,
        current: weather.current,
        hourlyPreview: weather.hourlyPreview,
    };
}

function normalizeLondonWeather(weather: LocationWeather) {
    return {
        location: "London",
        provider: weather.provider,
        current: weather.current,
        hourlyPreview: weather.hourlyPreview,
    };
}

function normalizeJamCamTelemetry(match: JamCamMatchedCamera) {
    return match.latestTelemetry
        ? {
              sampledAt: match.latestTelemetry.sampledAt,
              routeId: match.latestTelemetry.routeId,
              jamcamId: match.latestTelemetry.jamcamId,
              telemetrySource: match.latestTelemetry.telemetrySource,
              analyzerVersion: match.latestTelemetry.analyzerVersion,
              averageMotionScore: match.latestTelemetry.averageMotionScore,
              stoppedVehicleRatio: match.latestTelemetry.stoppedVehicleRatio,
              queueDensity: match.latestTelemetry.queueDensity,
              junctionBlockageProbability:
                  match.latestTelemetry.junctionBlockageProbability,
              severity: match.latestTelemetry.severity,
              confidence: match.latestTelemetry.confidence,
              delayImpactMin: match.latestTelemetry.delayImpactMin,
              fallbackReason: match.latestTelemetry.fallbackReason,
              inputModifiedAt: match.latestTelemetry.inputModifiedAt,
          }
        : null;
}

function normalizeJamCamMatch(match: JamCamMatchedCamera) {
    return {
        rank: match.rank,
        distanceToRouteM: match.distanceToRouteM,
        inCorridor: match.inCorridor,
        jamcamId: match.camera.jamcamId,
        commonName: match.camera.commonName,
        lat: match.camera.lat,
        lon: match.camera.lon,
        available: match.camera.available,
        imageUrl: match.camera.imageUrl,
        videoUrl: match.camera.videoUrl,
        view: match.camera.view,
        payloadModifiedAt: match.camera.payloadModifiedAt,
        lastSeenAt: match.camera.lastSeenAt,
        latestTelemetry: normalizeJamCamTelemetry(match),
    };
}

function buildJamCamCorridorSignals(
    routeId: string,
    corridor: string,
    distanceAheadKm: number,
    matches: JamCamMatchedCamera[],
): UpstreamCorridorSignal[] {
    const telemetryMatches = matches
        .filter(
            (match): match is JamCamMatchedCamera & {
                latestTelemetry: NonNullable<JamCamMatchedCamera["latestTelemetry"]>;
            } => match.latestTelemetry !== null,
        )
        .filter((match) => isFreshJamCamTelemetry(match.latestTelemetry))
        .sort((left, right) =>
            compareJamCamTelemetry(left.latestTelemetry, right.latestTelemetry),
        );

    if (telemetryMatches.length === 0) {
        return [
            {
                routeId,
                corridor,
                distanceAheadKm,
                signalType: "scripted_camera_signal",
                severity: "low",
                confidence: 0.55,
                delayImpactMin: 3,
                source: "scripted_demo",
                description: `JamCam telemetry is not yet fresh for ${corridor}; using scripted camera fallback.`,
                updatedAt: new Date().toISOString(),
            },
        ];
    }

    return telemetryMatches.slice(0, 3).map((match) => ({
        routeId,
        corridor,
        distanceAheadKm,
        signalType: "camera_observed_congestion",
        severity: match.latestTelemetry.severity,
        confidence: match.latestTelemetry.confidence,
        delayImpactMin: match.latestTelemetry.delayImpactMin,
        source: "tfl_jamcam_cv",
        description: `TfL JamCam ${match.camera.commonName} indicates ${match.latestTelemetry.severity} congestion.`,
        updatedAt: match.latestTelemetry.sampledAt,
    }));
}

async function persistCorridorSignalsAndPredictions(
    signals: UpstreamCorridorSignal[],
): Promise<void> {
    await Promise.all(
        signals.map(async (signal) => {
            const predictionId = randomUUID();
            const createdAt = new Date().toISOString();
            const evaluationDueAt = new Date(Date.now() + 10 * 60_000).toISOString();

            await duckDbExecute(
                `
                    INSERT INTO corridor_signals (
                        prediction_id,
                        route_id,
                        corridor,
                        distance_ahead_km,
                        signal_type,
                        severity,
                        confidence,
                        delay_impact_min,
                        source,
                        description,
                        updated_at,
                        created_at,
                        meta_json
                    )
                    VALUES (
                        $predictionId,
                        $routeId,
                        $corridor,
                        $distanceAheadKm,
                        $signalType,
                        $severity,
                        $confidence,
                        $delayImpactMin,
                        $source,
                        $description,
                        $updatedAt,
                        $createdAt,
                        $metaJson
                    )
                `,
                {
                    predictionId,
                    routeId: signal.routeId,
                    corridor: signal.corridor,
                    distanceAheadKm: signal.distanceAheadKm,
                    signalType: signal.signalType,
                    severity: signal.severity,
                    confidence: signal.confidence,
                    delayImpactMin: signal.delayImpactMin,
                    source: signal.source,
                    description: signal.description,
                    updatedAt: signal.updatedAt,
                    createdAt,
                    metaJson: JSON.stringify({
                        source: signal.source,
                        generatedBy: "corridor-risk-engine",
                    }),
                },
            );

            await getMemoryProvider().remember({
                eventType: "prediction_created",
                routeId: signal.routeId,
                corridor: signal.corridor,
                signalType: signal.signalType,
                predictionId,
                prediction: signal.description,
                recommendation:
                    signal.severity === "critical" || signal.severity === "high"
                        ? "Escalate corridor monitoring and prepare route intervention if live arrivals degrade."
                        : "Monitor corridor conditions and compare against live arrival snapshots.",
                occurredAt: createdAt,
                evaluationDueAt,
                metadata: {
                    severity: signal.severity,
                    confidence: signal.confidence,
                    delayImpactMin: signal.delayImpactMin,
                    source: signal.source,
                    distanceAheadKm: signal.distanceAheadKm,
                },
            });
        }),
    );
}

function summarizeMemoryLessons(lessons: MemoryLesson[]) {
    return lessons.map((lesson) => ({
        lessonId: lesson.lessonId,
        routeId: lesson.routeId,
        corridor: lesson.corridor,
        cameraId: lesson.cameraId,
        signalType: lesson.signalType,
        lesson: lesson.lesson,
        confidence: lesson.confidence,
        worked: lesson.worked,
        createdAt: lesson.createdAt,
    }));
}

function renderJamCamViewer(routeId: string): string {
    const routeJson = JSON.stringify(routeId);

    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PulseOPS JamCam Viewer · Route ${routeId}</title>
<style>
:root {
    color-scheme: dark;
    --ink: #f4f0e8;
    --muted: #a9a092;
    --panel: rgba(16, 18, 17, 0.82);
    --line: rgba(244, 240, 232, 0.14);
    --green: #92ff9d;
    --amber: #ffc857;
    --red: #ff5a4f;
    --blue: #58c7ff;
}
* { box-sizing: border-box; }
body {
    margin: 0;
    min-height: 100vh;
    background:
        radial-gradient(circle at 20% 0%, rgba(88, 199, 255, 0.18), transparent 34rem),
        radial-gradient(circle at 90% 10%, rgba(255, 200, 87, 0.12), transparent 28rem),
        linear-gradient(135deg, #090b0c 0%, #151512 55%, #070808 100%);
    color: var(--ink);
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
}
main { padding: 24px; }
.topbar {
    display: flex;
    gap: 18px;
    align-items: end;
    justify-content: space-between;
    margin-bottom: 22px;
}
h1 {
    margin: 0;
    font-family: Georgia, "Times New Roman", serif;
    font-size: clamp(30px, 5vw, 64px);
    font-weight: 500;
    letter-spacing: -0.06em;
}
.subtitle {
    margin-top: 8px;
    color: var(--muted);
    max-width: 840px;
    line-height: 1.45;
}
.controls {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 10px;
}
button, .pill {
    border: 1px solid var(--line);
    border-radius: 999px;
    background: rgba(244, 240, 232, 0.08);
    color: var(--ink);
    padding: 10px 14px;
    font: inherit;
}
button { cursor: pointer; }
button:hover { border-color: rgba(146, 255, 157, 0.7); }
.grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(340px, 1fr));
    gap: 16px;
}
.card {
    overflow: hidden;
    border: 1px solid var(--line);
    border-radius: 22px;
    background: var(--panel);
    box-shadow: 0 24px 70px rgba(0, 0, 0, 0.36);
}
.media {
    position: relative;
    background: #000;
    aspect-ratio: 11 / 9;
}
video, img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
}
.badge {
    position: absolute;
    top: 12px;
    left: 12px;
    display: flex;
    gap: 8px;
    align-items: center;
}
.severity {
    border-radius: 999px;
    padding: 7px 10px;
    color: #070808;
    font-size: 12px;
    font-weight: 800;
    text-transform: uppercase;
}
.low { background: var(--green); }
.medium { background: var(--amber); }
.high, .critical { background: var(--red); }
.pending { background: var(--blue); }
.source {
    border-radius: 999px;
    padding: 7px 10px;
    background: rgba(0, 0, 0, 0.62);
    color: var(--ink);
    font-size: 12px;
}
.body { padding: 15px; }
.name {
    display: flex;
    justify-content: space-between;
    gap: 12px;
    margin-bottom: 12px;
}
.name strong { line-height: 1.25; }
.name span { color: var(--muted); font-size: 12px; white-space: nowrap; }
.metrics {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
}
.metric {
    border: 1px solid var(--line);
    border-radius: 14px;
    padding: 10px;
    background: rgba(255, 255, 255, 0.035);
}
.metric label {
    display: block;
    color: var(--muted);
    font-size: 11px;
    text-transform: uppercase;
    letter-spacing: 0.08em;
}
.metric b { display: block; margin-top: 4px; font-size: 19px; }
.placeholder-stat b {
    color: var(--muted);
    font-size: 15px;
    font-weight: 600;
}
.placeholder-stat .bar i {
    width: 100%;
    background: linear-gradient(90deg, rgba(88, 199, 255, 0.18), rgba(244, 240, 232, 0.24));
}
.bar {
    height: 5px;
    margin-top: 8px;
    overflow: hidden;
    border-radius: 999px;
    background: rgba(244, 240, 232, 0.12);
}
.bar i {
    display: block;
    height: 100%;
    width: 0%;
    border-radius: inherit;
    background: linear-gradient(90deg, var(--blue), var(--green), var(--amber), var(--red));
}
.empty {
    padding: 48px;
    border: 1px dashed var(--line);
    border-radius: 22px;
    color: var(--muted);
}
.error {
    margin-bottom: 16px;
    border-color: rgba(255, 90, 79, 0.45);
    color: #ffd8d5;
}
@media (max-width: 760px) {
    main { padding: 14px; }
    .topbar { align-items: start; flex-direction: column; }
    .controls { justify-content: flex-start; }
}
</style>
</head>
<body>
<main>
    <section class="topbar">
        <div>
            <h1>Route ${routeId} JamCams</h1>
            <div class="subtitle">Live TfL MP4 clips with placeholder operational stats. The browser plays TfL media directly; the AI vision layer will replace these placeholders with interpreted congestion outputs.</div>
        </div>
        <div class="controls">
            <span class="pill" id="status">loading</span>
            <button id="refresh" type="button">Refresh now</button>
        </div>
    </section>
    <section id="message"></section>
    <section class="grid" id="grid"></section>
</main>
<script>
const routeId = ${routeJson};
const grid = document.getElementById("grid");
const statusEl = document.getElementById("status");
const message = document.getElementById("message");
const refreshButton = document.getElementById("refresh");

function pct(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return "—";
    return Math.round(value * 100) + "%";
}

function minutes(value) {
    if (typeof value !== "number" || !Number.isFinite(value)) return "—";
    return value + " min";
}

function metric(label, value, numeric) {
    const width = typeof numeric === "number" && Number.isFinite(numeric)
        ? Math.max(0, Math.min(100, Math.round(numeric * 100)))
        : 0;
    return '<div class="metric"><label>' + label + '</label><b>' + value + '</b><div class="bar"><i style="width:' + width + '%"></i></div></div>';
}

function placeholderMetric(label) {
    return '<div class="metric placeholder-stat"><label>' + label + '</label><b>AI placeholder</b><div class="bar"><i></i></div></div>';
}

function renderCard(camera) {
    const t = camera.latestTelemetry;
    const video = camera.videoUrl
        ? '<video src="' + camera.videoUrl + '?v=' + Date.now() + '" autoplay muted loop playsinline controls></video>'
        : '<img src="' + camera.imageUrl + '?v=' + Date.now() + '" alt="">';
    return '<article class="card">' +
        '<div class="media">' + video +
        '<div class="badge"><span class="severity pending">AI pending</span><span class="source">' + (t?.telemetrySource || "video feed") + '</span></div>' +
        '</div>' +
        '<div class="body">' +
        '<div class="name"><strong>' + camera.commonName + '</strong><span>#' + camera.rank + '</span></div>' +
        '<div class="metrics">' +
        placeholderMetric("motion") +
        placeholderMetric("stopped") +
        placeholderMetric("queue") +
        placeholderMetric("blockage") +
        placeholderMetric("confidence") +
        placeholderMetric("delay impact") +
        '</div></div></article>';
}

async function load() {
    statusEl.textContent = "refreshing…";
    message.innerHTML = "";
    try {
        const response = await fetch("/api/cameras/route/" + encodeURIComponent(routeId) + "/telemetry?refresh=true", { cache: "no-store" });
        if (!response.ok) throw new Error(await response.text());
        const payload = await response.json();
        grid.innerHTML = payload.cameras.map(renderCard).join("");
        statusEl.textContent = payload.telemetryCount + "/" + payload.count + " analyzed · " + new Date().toLocaleTimeString();
        if (!payload.telemetryCount) {
            message.innerHTML = '<div class="empty error">No telemetry yet. Start the JamCam worker with --no-fallback in another terminal.</div>';
        }
    } catch (error) {
        statusEl.textContent = "error";
        message.innerHTML = '<div class="empty error">' + String(error.message || error) + '</div>';
    }
}

refreshButton.addEventListener("click", load);
load();
setInterval(load, 30000);
</script>
</body>
</html>`;
}

async function buildMemoryContext(
    routeId: string,
    corridor: string,
    signals: UpstreamCorridorSignal[],
    jamcamMatches: JamCamMatchedCamera[],
): Promise<{
    provider: string;
    routeLessons: ReturnType<typeof summarizeMemoryLessons>;
    signalLessons: ReturnType<typeof summarizeMemoryLessons>;
    cameraLessons: ReturnType<typeof summarizeMemoryLessons>;
}> {
    const provider = getMemoryProvider();
    const topSignalType = signals[0]?.signalType;
    const topCameraId = jamcamMatches.find((match) => match.latestTelemetry !== null)?.camera
        .jamcamId;
    const [routeLessons, signalLessons, cameraLessons] = await Promise.all([
        provider.recall({ routeId, corridor, limit: 5 }),
        topSignalType
            ? provider.recall({ routeId, corridor, signalType: topSignalType, limit: 3 })
            : Promise.resolve({ provider: "noop", count: 0, lessons: [] }),
        topCameraId
            ? provider.recall({ routeId, corridor, cameraId: topCameraId, limit: 3 })
            : Promise.resolve({ provider: "noop", count: 0, lessons: [] }),
    ]);

    return {
        provider: routeLessons.provider,
        routeLessons: summarizeMemoryLessons(routeLessons.lessons),
        signalLessons: summarizeMemoryLessons(signalLessons.lessons),
        cameraLessons: summarizeMemoryLessons(cameraLessons.lessons),
    };
}

function sendUpstreamError(error: unknown, reply: FastifyReply) {
    if (error instanceof RouteGeometryError) {
        reply.code(error.statusCode).send({
            error: error.message,
            code: error.code,
            details: error.details,
        });
        return;
    }

    if (error instanceof TflApiError || error instanceof ExternalApiError) {
        reply.code(error.statusCode).send({
            error: error.message,
            details: error.details ?? null,
        });
        return;
    }

    if (error instanceof Error) {
        reply.code(400).send({
            error: error.message,
        });
        return;
    }

    reply.code(500).send({
        error: "Unexpected server error",
    });
}

export async function registerRoutes(app: FastifyInstance): Promise<void> {
    app.get<{ Params: RouteParams }>("/jamcam-viewer/:routeId", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            reply.type("text/html; charset=utf-8").send(renderJamCamViewer(routeId));
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get("/health", async () => ({
        ok: true,
        service: "pulseops-backend",
        providers: {
            tfl: {
                configured: Boolean(config.tflAppKey),
                baseUrl: config.tflBaseUrl,
            },
            tomtom: {
                configured: tomtomClient.configured(),
                baseUrl: config.tomtomBaseUrl,
            },
            tomtomIncidents: {
                configured: tomtomIncidentsClient.configured(),
                baseUrl: config.tomtomBaseUrl,
            },
            openMeteo: {
                configured: openMeteoClient.configured(),
                baseUrl: config.openMeteoBaseUrl,
            },
            memory: await getMemoryHealth(),
        },
        storage: {
            sqlitePath: delayDatabase.path,
            duckDbPath: config.duckDbPath,
        },
    }));

    app.get<{ Querystring: RouteListQuery }>("/api/routes", async (request, reply) => {
        try {
            const mode = assertId(request.query.mode ?? DEFAULT_MODE, "mode");
            const query = parseOptionalQuery(request.query.query);
            const serviceType = parseServiceType(request.query.serviceType);
            const limit = parseLimit(request.query.limit, 50, 200);
            const routes = await tflClient.getRoutesByMode(mode, serviceType);
            const items = filterAndSortRoutes(routes, query, limit);

            return {
                mode,
                query: query ?? null,
                serviceType,
                count: items.length,
                routes: items,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{ Params: RouteParams }>("/api/routes/:routeId", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const route = await tflClient.getRoute(routeId);

            if (!route) {
                reply.code(404).send({
                    error: "Route not found",
                });
                return;
            }

            const routeCatalog = route.modeName
                ? await tflClient.getRoutesByMode(route.modeName, "Regular")
                : [];
            const routeWithSections = routeCatalog.find(
                (candidate) => candidate.id === routeId,
            );

            return normalizeLine({
                ...route,
                routeSections: routeWithSections?.routeSections ?? route.routeSections,
            });
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: RouteParams;
        Querystring: RouteSequenceQuery;
    }>("/api/routes/:routeId/sequence", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const direction = parseDirection(request.query.direction);
            const serviceType = parseServiceType(request.query.serviceType);
            const sequence = await tflClient.getRouteSequence(
                routeId,
                direction,
                serviceType,
            );

            return normalizeSequence(sequence);
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: RouteParams;
        Querystring: RouteGeometryQuery;
    }>("/api/routes/:routeId/geometry", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const direction = parseDirection(request.query.direction);
            const serviceType = parseServiceType(request.query.serviceType);

            return await getRouteGeometry({
                routeId,
                direction: direction === "all" ? undefined : direction,
                serviceType,
            });
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: RouteParams;
        Querystring: RouteArrivalsQuery;
    }>("/api/routes/:routeId/arrivals", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const stopPointId = request.query.stopPointId
                ? assertId(request.query.stopPointId, "stopPointId")
                : undefined;
            const limit = parseLimit(request.query.limit, 25, 100);
            const arrivals = await tflClient.getRouteArrivals(routeId);
            const items = normalizeArrivals(arrivals, { stopPointId, limit });

            return {
                routeId,
                stopPointId: stopPointId ?? null,
                count: items.length,
                arrivals: items,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: RouteParams;
        Querystring: RouteArrivalsQuery;
    }>("/api/routes/:routeId/vehicles", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const limit = parseLimit(request.query.limit, 25, 100);
            const [arrivals, sequence] = await Promise.all([
                tflClient.getRouteArrivals(routeId),
                tflClient.getRouteSequence(routeId, "all", "Regular"),
            ]);
            const stopPointCoordinates = buildStopPointCoordinateIndex(sequence);
            const items = normalizeVehicles(arrivals, limit, stopPointCoordinates);

            return {
                routeId,
                count: items.length,
                vehicles: items,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.post<{
        Body: { routeIds: string[] };
    }>("/api/vehicles/viewport", async (request, reply) => {
        try {
            const routeIds = request.body?.routeIds;

            if (!Array.isArray(routeIds) || routeIds.length === 0) {
                reply.code(400).send({ error: "routeIds array is required" });
                return;
            }

            const validIds = routeIds
                .filter((id): id is string => typeof id === "string" && VALID_ID.test(id))
                .slice(0, 20);

            const failedRoutes: string[] = [];
            const allVehicles: (NormalizedVehicle & { routeId: string })[] = [];

            // Process in batches of 5 to limit concurrent TfL calls
            for (let i = 0; i < validIds.length; i += 5) {
                const batch = validIds.slice(i, i + 5);
                const results = await Promise.allSettled(
                    batch.map(async (routeId) => {
                        const { value: vehicles } = await fetchWithCache({
                            cache: vehicleBulkCache,
                            key: `vehicles:${routeId}`,
                            ttlMs: VEHICLE_BULK_CACHE_TTL_MS,
                            refresh: false,
                            load: async () => {
                                const [arrivals, sequence] = await Promise.all([
                                    tflClient.getRouteArrivals(routeId),
                                    tflClient.getRouteSequence(routeId, "all", "Regular"),
                                ]);
                                const stopCoords = buildStopPointCoordinateIndex(sequence);
                                return normalizeVehicles(arrivals, 50, stopCoords);
                            },
                        });
                        return { routeId, vehicles };
                    }),
                );

                for (const result of results) {
                    if (result.status === "fulfilled") {
                        for (const v of result.value.vehicles) {
                            allVehicles.push({ ...v, routeId: result.value.routeId });
                        }
                    } else {
                        failedRoutes.push(batch[results.indexOf(result)]);
                    }
                }
            }

            return {
                routeIds: validIds,
                totalVehicles: allVehicles.length,
                failedRoutes,
                vehicles: allVehicles,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: VehicleParams;
        Querystring: RouteArrivalsQuery;
    }>("/api/vehicles/:vehicleId/arrivals", async (request, reply) => {
        try {
            const vehicleId = assertId(request.params.vehicleId, "vehicleId");
            const limit = parseLimit(request.query.limit, 25, 100);
            const arrivals = await tflClient.getVehicleArrivals(vehicleId);
            const items = normalizeArrivals(arrivals, { limit });

            return {
                vehicleId,
                count: items.length,
                arrivals: items,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: RouteParams;
        Querystring: RouteArrivalsQuery;
    }>("/api/tfl/route/:routeId/arrivals", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const stopPointId = request.query.stopPointId
                ? assertId(request.query.stopPointId, "stopPointId")
                : undefined;
            const limit = parseLimit(request.query.limit, 25, 100);
            const arrivals = await tflClient.getRouteArrivals(routeId);
            const items = normalizeArrivals(arrivals, { stopPointId, limit });

            return {
                routeId,
                stopPointId: stopPointId ?? null,
                count: items.length,
                arrivals: items,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: RouteParams;
        Querystring: RouteArrivalsQuery;
    }>("/api/tfl/route/:routeId/vehicles", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const limit = parseLimit(request.query.limit, 25, 100);
            const [arrivals, sequence] = await Promise.all([
                tflClient.getRouteArrivals(routeId),
                tflClient.getRouteSequence(routeId, "all", "Regular"),
            ]);
            const stopPointCoordinates = buildStopPointCoordinateIndex(sequence);
            const items = normalizeVehicles(arrivals, limit, stopPointCoordinates);

            return {
                routeId,
                count: items.length,
                vehicles: items,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: RouteParams;
        Querystring: DelaySummaryQuery;
    }>("/api/routes/:routeId/delays/summary", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const days = parsePositiveDays(request.query.days);

            return delayDatabase.getRouteDelaySummary(routeId, days);
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Querystring: DelayAverageQuery;
    }>("/api/delays/routes/average", async (request, reply) => {
        try {
            const days = parsePositiveDays(request.query.days);
            const limit = parseLimit(request.query.limit, 100, 500);
            const routes = delayDatabase.getAverageDelayByRoute(days, limit);

            return {
                days,
                count: routes.length,
                routes,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{ Params: RouteParams }>("/api/baseline/route/:routeId", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const periods = await getRoutePerformance(routeId);
            const qsiCurrentQuarter = await getQsiCurrentQuarterByRoute(routeId);
            const latest = periods[0] ?? null;
            const exceedsStandard =
                latest !== null &&
                latest.ewtMin !== null &&
                latest.minimumEwtStandard !== null &&
                latest.ewtMin > latest.minimumEwtStandard;

            return {
                routeId,
                count: periods.length,
                latest,
                trendSummary: latest
                    ? {
                          exceedsStandard,
                          message: exceedsStandard
                              ? "This route has historically exceeded its EWT standard."
                              : "This route is within or below its latest EWT standard.",
                      }
                    : null,
                periods,
                routePerformance: {
                    count: periods.length,
                    latest,
                    trendSummary: latest
                        ? {
                              exceedsStandard,
                              message: exceedsStandard
                                  ? "This route has historically exceeded its EWT standard."
                                  : "This route is within or below its latest EWT standard.",
                          }
                        : null,
                    periods,
                },
                currentQuarterQsi: {
                    count: qsiCurrentQuarter.length,
                    records: qsiCurrentQuarter,
                },
                coverage: {
                    hasRoutePerformance: periods.length > 0,
                    hasCurrentQuarterQsi: qsiCurrentQuarter.length > 0,
                },
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: RouteParams;
        Querystring: AiDecisionQuery;
    }>("/api/ai/routes/:routeId/decision", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const question = parseOptionalQuestion(request.query.question);
            const decisionRequest = await buildRouteDecisionRequest({
                routeId,
                question,
            });

            try {
                return await requestAiDecision(decisionRequest);
            } catch (error) {
                if (error instanceof ExternalApiError) {
                    return buildFallbackAiDecision(decisionRequest);
                }

                throw error;
            }
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{ Params: RouteParams }>("/api/static/route/:routeId/stops", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const stops = await getGtfsRouteStops(routeId);

            return {
                routeId,
                count: stops.length,
                stops,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get("/api/road-segments", async () => {
        const segments = listRoadSegments();

        return {
            count: segments.length,
            segments,
        };
    });

    app.get<{
        Params: SegmentParams;
        Querystring: RefreshQuery;
    }>("/api/road-segments/:segmentId/traffic", async (request, reply) => {
        try {
            const segmentId = assertId(request.params.segmentId, "segmentId");
            const segment = getRoadSegment(segmentId);

            if (!segment) {
                reply.code(404).send({
                    error: "Road segment not found",
                });
                return;
            }

            const refresh = parseRefresh(request.query.refresh);
            const result = await fetchWithCache({
                cache: trafficCache,
                key: `segment:${segment.segmentId}`,
                ttlMs: config.trafficCacheTtlSeconds * 1000,
                refresh,
                load: () => tomtomClient.getTrafficConditions(segment),
            });

            return {
                ...result.value,
                ...result.meta,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: SegmentParams;
        Querystring: RefreshQuery;
    }>("/api/road-segments/:segmentId/weather", async (request, reply) => {
        try {
            const segmentId = assertId(request.params.segmentId, "segmentId");
            const segment = getRoadSegment(segmentId);

            if (!segment) {
                reply.code(404).send({
                    error: "Road segment not found",
                });
                return;
            }

            const refresh = parseRefresh(request.query.refresh);
            const result = await fetchWithCache({
                cache: weatherCache,
                key: `segment:${segment.segmentId}`,
                ttlMs: config.weatherCacheTtlSeconds * 1000,
                refresh,
                load: () => openMeteoClient.getSegmentWeather(segment),
            });

            return {
                ...normalizeSegmentWeather(result.value, segment.segmentId),
                ...result.meta,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: SegmentParams;
        Querystring: RefreshQuery;
    }>("/api/road-segments/:segmentId/conditions", async (request, reply) => {
        try {
            const segmentId = assertId(request.params.segmentId, "segmentId");
            const segment = getRoadSegment(segmentId);

            if (!segment) {
                reply.code(404).send({
                    error: "Road segment not found",
                });
                return;
            }

            const refresh = parseRefresh(request.query.refresh);
            const [traffic, weather] = await Promise.all([
                fetchWithCache({
                    cache: trafficCache,
                    key: `segment:${segment.segmentId}`,
                    ttlMs: config.trafficCacheTtlSeconds * 1000,
                    refresh,
                    load: () => tomtomClient.getTrafficConditions(segment),
                }),
                fetchWithCache({
                    cache: weatherCache,
                    key: `segment:${segment.segmentId}`,
                    ttlMs: config.weatherCacheTtlSeconds * 1000,
                    refresh,
                    load: () => openMeteoClient.getSegmentWeather(segment),
                }),
            ]);

            return {
                segment,
                traffic: {
                    ...traffic.value,
                    ...traffic.meta,
                },
                weather: {
                    ...normalizeSegmentWeather(weather.value, segment.segmentId),
                    ...weather.meta,
                },
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{ Querystring: RefreshQuery }>("/api/weather/london", async (request, reply) => {
        try {
            const refresh = parseRefresh(request.query.refresh);
            const result = await fetchWithCache({
                cache: weatherCache,
                key: "weather:london",
                ttlMs: config.weatherCacheTtlSeconds * 1000,
                refresh,
                load: () =>
                    openMeteoClient.getWeatherForLocation({
                        locationId: "london",
                        lat: config.openMeteoLondonLat,
                        lon: config.openMeteoLondonLon,
                        timezone: "Europe/London",
                    }),
            });

            return {
                ...normalizeLondonWeather(result.value),
                ...result.meta,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{ Querystring: RefreshQuery }>("/api/jamcams", async (request, reply) => {
        try {
            const refresh = parseRefresh(request.query.refresh);
            const cameras = await getJamCamCatalog({ refresh });

            return {
                count: cameras.length,
                cameras: cameras.map((camera) => ({
                    jamcamId: camera.jamcamId,
                    commonName: camera.commonName,
                    lat: camera.lat,
                    lon: camera.lon,
                    available: camera.available,
                    imageUrl: camera.imageUrl,
                    videoUrl: camera.videoUrl,
                    view: camera.view,
                    payloadModifiedAt: camera.payloadModifiedAt,
                    lastSeenAt: camera.lastSeenAt,
                })),
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: RouteParams;
        Querystring: RefreshQuery;
    }>("/api/cameras/route/:routeId", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const refresh = parseRefresh(request.query.refresh);
            const matches = await getMatchedJamCamsWithTelemetry(routeId, {
                refreshCatalog: refresh,
            });

            return {
                routeId,
                count: matches.length,
                cameras: matches.map(normalizeJamCamMatch),
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: RouteParams;
        Querystring: RefreshQuery;
    }>("/api/cameras/route/:routeId/telemetry", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const refresh = parseRefresh(request.query.refresh);
            const matches = await getMatchedJamCamsWithTelemetry(routeId, {
                refreshCatalog: refresh,
            });
            const telemetry = [...matches]
                .sort((left, right) => {
                    if (left.latestTelemetry && right.latestTelemetry) {
                        return compareJamCamTelemetry(
                            left.latestTelemetry,
                            right.latestTelemetry,
                        );
                    }

                    if (left.latestTelemetry) {
                        return -1;
                    }

                    if (right.latestTelemetry) {
                        return 1;
                    }

                    return left.rank - right.rank;
                })
                .map(normalizeJamCamMatch);

            return {
                routeId,
                count: telemetry.length,
                telemetryCount: telemetry.filter((item) => item.latestTelemetry !== null).length,
                cameras: telemetry,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: RouteParams;
        Querystring: RefreshQuery;
    }>("/api/cameras/route/:routeId/summary", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const refresh = parseRefresh(request.query.refresh);
            const summary = await summarizeRouteJamCams(routeId, {
                refreshCatalog: refresh,
            });

            return summary;
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: RouteParams;
        Querystring: RefreshQuery;
    }>("/api/corridor/route/:routeId/signals", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const refresh = parseRefresh(request.query.refresh);
            const corridor = await deriveRouteCorridor(routeId);

            const [traffic, incidents, weather] = await Promise.all([
                fetchWithCache({
                    cache: trafficCache,
                    key: `route-traffic:${routeId}`,
                    ttlMs: config.trafficCacheTtlSeconds * 1000,
                    refresh,
                    load: () =>
                        tomtomClient.getTrafficConditionsAt({
                            segmentId: routeId,
                            lat: corridor.flowLat,
                            lon: corridor.flowLon,
                            zoom: corridor.zoom,
                        }),
                }),
                fetchWithCache({
                    cache: incidentsCache,
                    key: `route-incidents:${routeId}`,
                    ttlMs: config.trafficCacheTtlSeconds * 1000,
                    refresh,
                    load: () => tomtomIncidentsClient.getIncidents(corridor.bbox),
                }),
                fetchWithCache({
                    cache: weatherCache,
                    key: `route-weather:${routeId}`,
                    ttlMs: config.weatherCacheTtlSeconds * 1000,
                    refresh,
                    load: () =>
                        openMeteoClient.getWeatherForLocation({
                            locationId: routeId,
                            lat: corridor.centerLat,
                            lon: corridor.centerLon,
                            timezone: "Europe/London",
                        }),
                }),
            ]);
            const jamcamMatches = await getMatchedJamCamsWithTelemetry(routeId, {
                refreshCatalog: refresh,
            });
            const jamcamSignals = buildJamCamCorridorSignals(
                routeId,
                corridor.corridor,
                corridor.distanceAheadKm,
                jamcamMatches,
            );

            const corridorSignals = buildCorridorSignals(routeId, {
                corridor,
                traffic: traffic.value,
                incidents: incidents.value,
                weather: weather.value,
                additionalSignals: jamcamSignals,
            });
            await persistCorridorSignalsAndPredictions(corridorSignals.signals);
            const memoryContext = await buildMemoryContext(
                routeId,
                corridorSignals.corridor,
                corridorSignals.signals,
                jamcamMatches,
            );

            return {
                ...corridorSignals,
                memoryContext,
                cache: {
                    traffic: traffic.meta,
                    incidents: incidents.meta,
                    weather: weather.meta,
                },
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get("/api/recorders", async (_request, reply) => {
        try {
            const jobs = await listRecorderJobs();

            return {
                count: jobs.length,
                jobs,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{ Params: JobParams }>("/api/recorders/:jobId", async (request, reply) => {
        try {
            const jobId = assertId(request.params.jobId, "jobId");
            const job = await getRecorderJob(jobId);

            if (!job) {
                reply.code(404).send({
                    error: "Recorder job not found",
                });
                return;
            }

            const snapshotCounts = await Promise.all(
                job.routes.map((routeId) =>
                    duckDbQuery<{ count: unknown }>(
                        `
                            SELECT COUNT(*) AS count
                            FROM arrival_snapshots
                            WHERE route_id = $routeId
                        `,
                        { routeId },
                    ),
                ),
            );
            const snapshotCount = snapshotCounts.reduce(
                (total, rows) => total + (coerceNumber(rows[0]?.count) ?? 0),
                0,
            );

            return {
                ...job,
                snapshotCount,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.post<{ Body: CreateRecorderBody }>("/api/recorders", async (request, reply) => {
        try {
            const body = request.body ?? {};
            const job = await createRecorderJob({
                routes: body.routes ?? [],
                intervalSeconds: body.intervalSeconds,
                startAt: body.startAt,
                endAt: body.endAt,
                notes: body.notes,
            });

            reply.code(201).send(job);
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.post<{ Params: JobParams }>("/api/recorders/:jobId/start", async (request, reply) => {
        try {
            const jobId = assertId(request.params.jobId, "jobId");
            const job = await updateRecorderJobStatus(jobId, "active");

            if (!job) {
                reply.code(404).send({
                    error: "Recorder job not found",
                });
                return;
            }

            return job;
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.post<{ Params: JobParams }>("/api/recorders/:jobId/pause", async (request, reply) => {
        try {
            const jobId = assertId(request.params.jobId, "jobId");
            const job = await updateRecorderJobStatus(jobId, "paused");

            if (!job) {
                reply.code(404).send({
                    error: "Recorder job not found",
                });
                return;
            }

            return job;
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.post<{ Params: JobParams }>("/api/recorders/:jobId/stop", async (request, reply) => {
        try {
            const jobId = assertId(request.params.jobId, "jobId");
            const job = await updateRecorderJobStatus(jobId, "stopped");

            if (!job) {
                reply.code(404).send({
                    error: "Recorder job not found",
                });
                return;
            }

            return job;
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });
}
