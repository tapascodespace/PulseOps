import {
    coerceNumber,
    coerceString,
    duckDbQuery,
    ensureDuckDbSchema,
    withDuckDbConnection,
} from "./duckdb";
import {
    analyzeJamCamMedia,
    type JamCamCvAnalysis,
    type JamCamCvAnalyzeRequest,
} from "./jamcam-cv";
import { getMemoryProvider } from "./memory";
import {
    TflAdditionalProperty,
    TflPlace,
    TflRouteSequence,
    tflClient,
} from "./tfl";

const JAMCAM_PLACE_TYPE = "JamCam";
const DEFAULT_CORRIDOR_BUFFER_METERS = 250;
const DEFAULT_TARGET_CAMERAS = 6;
const MIN_ROUTE_CAMERAS = 5;
const MAX_ROUTE_CAMERAS = 8;
const FRESH_TELEMETRY_WINDOW_MS = 30 * 60 * 1000;

export type JamCamSeverity = "low" | "medium" | "high" | "critical";
export type JamCamTelemetrySource = "opencv_optical_flow" | "image_metadata_fallback";

export type JamCamCamera = {
    jamcamId: string;
    commonName: string;
    lat: number;
    lon: number;
    available: boolean;
    imageUrl: string | null;
    videoUrl: string | null;
    view: string | null;
    payloadModifiedAt: string | null;
    fetchedAt: string;
    lastSeenAt: string;
    sourceJson: string;
};

export type JamCamTelemetry = {
    sampledAt: string;
    routeId: string;
    jamcamId: string;
    telemetrySource: JamCamTelemetrySource;
    analyzerVersion: string;
    averageMotionScore: number;
    stoppedVehicleRatio: number;
    queueDensity: number;
    junctionBlockageProbability: number;
    severity: JamCamSeverity;
    confidence: number;
    delayImpactMin: number;
    fallbackReason: string | null;
    inputModifiedAt: string | null;
    metaJson: string;
};

export type JamCamMatchedCamera = {
    rank: number;
    distanceToRouteM: number;
    inCorridor: boolean;
    camera: JamCamCamera;
    latestTelemetry: JamCamTelemetry | null;
};

export type JamCamRouteSummary = {
    routeId: string;
    matchedCameraCount: number;
    telemetryCount: number;
    highestSeverity: JamCamSeverity | null;
    estimatedDelayImpactMin: number;
    averageConfidence: number | null;
    latestTelemetryAt: string | null;
    oldestTelemetryAt: string | null;
    stale: boolean;
};

type RoutePoint = {
    lat: number;
    lon: number;
};

type AdditionalPropertyMap = {
    available: boolean;
    imageUrl: string | null;
    videoUrl: string | null;
    view: string | null;
    modifiedAt: string | null;
};

export type JamCamAnalysisFailure = {
    routeId: string;
    jamcamId: string;
    reason: string;
};

export type JamCamTelemetryAnalyzer = (
    request: JamCamCvAnalyzeRequest,
) => Promise<JamCamCvAnalysis>;

function parseBooleanText(value: string | undefined): boolean {
    return value?.trim().toLowerCase() === "true";
}

function roundTo(value: number, digits = 3): number {
    return Number(value.toFixed(digits));
}

function normalizeTimestamp(value: string | null): string | null {
    if (!value) {
        return null;
    }

    const trimmed = value.trim();

    if (!trimmed) {
        return null;
    }

    if (trimmed.includes("T")) {
        return trimmed;
    }

    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/.test(trimmed)) {
        return `${trimmed.replace(" ", "T")}Z`;
    }

    return trimmed;
}

function buildAdditionalPropertyMap(
    properties: TflAdditionalProperty[] | undefined,
): AdditionalPropertyMap {
    let available = false;
    let imageUrl: string | null = null;
    let videoUrl: string | null = null;
    let view: string | null = null;
    let modifiedAt: string | null = null;

    for (const property of properties ?? []) {
        const key = property.key?.trim();
        const value = property.value?.trim();

        if (!key) {
            continue;
        }

        if (property.modified && (!modifiedAt || property.modified > modifiedAt)) {
            modifiedAt = property.modified;
        }

        if (key === "available") {
            available = parseBooleanText(value);
        } else if (key === "imageUrl") {
            imageUrl = value ?? null;
        } else if (key === "videoUrl") {
            videoUrl = value ?? null;
        } else if (key === "view") {
            view = value ?? null;
        }
    }

    return {
        available,
        imageUrl,
        videoUrl,
        view,
        modifiedAt: normalizeTimestamp(modifiedAt),
    };
}

export function normalizeJamCamPlace(
    place: TflPlace,
    fetchedAt = new Date().toISOString(),
): JamCamCamera | null {
    const jamcamId = place.id?.trim();

    if (!jamcamId || typeof place.lat !== "number" || typeof place.lon !== "number") {
        return null;
    }

    const properties = buildAdditionalPropertyMap(place.additionalProperties);

    return {
        jamcamId,
        commonName: place.commonName?.trim() || jamcamId,
        lat: place.lat,
        lon: place.lon,
        available: properties.available,
        imageUrl: properties.imageUrl,
        videoUrl: properties.videoUrl,
        view: properties.view,
        payloadModifiedAt: properties.modifiedAt,
        fetchedAt,
        lastSeenAt: fetchedAt,
        sourceJson: JSON.stringify(place),
    };
}

export async function fetchLiveJamCamCatalog(): Promise<JamCamCamera[]> {
    const fetchedAt = new Date().toISOString();
    const places = await tflClient.getPlacesByType(JAMCAM_PLACE_TYPE);

    return places
        .map((place) => normalizeJamCamPlace(place, fetchedAt))
        .filter((camera): camera is JamCamCamera => camera !== null);
}

function mapCameraRow(row: Record<string, unknown>): JamCamCamera {
    return {
        jamcamId: coerceString(row.jamcamId) ?? "",
        commonName: coerceString(row.commonName) ?? "",
        lat: coerceNumber(row.lat) ?? 0,
        lon: coerceNumber(row.lon) ?? 0,
        available: coerceString(row.available)?.toLowerCase() === "true",
        imageUrl: coerceString(row.imageUrl),
        videoUrl: coerceString(row.videoUrl),
        view: coerceString(row.view),
        payloadModifiedAt: normalizeTimestamp(coerceString(row.payloadModifiedAt)),
        fetchedAt:
            normalizeTimestamp(coerceString(row.fetchedAt)) ??
            new Date(0).toISOString(),
        lastSeenAt:
            normalizeTimestamp(coerceString(row.lastSeenAt)) ??
            new Date(0).toISOString(),
        sourceJson: coerceString(row.sourceJson) ?? "{}",
    };
}

function mapTelemetryRow(row: Record<string, unknown>): JamCamTelemetry {
    return {
        sampledAt:
            normalizeTimestamp(coerceString(row.sampledAt)) ??
            new Date(0).toISOString(),
        routeId: coerceString(row.routeId) ?? "",
        jamcamId: coerceString(row.jamcamId) ?? "",
        telemetrySource:
            (coerceString(row.telemetrySource) as JamCamTelemetrySource | null) ??
            "image_metadata_fallback",
        analyzerVersion: coerceString(row.analyzerVersion) ?? "jamcam-v1",
        averageMotionScore: coerceNumber(row.averageMotionScore) ?? 0,
        stoppedVehicleRatio: coerceNumber(row.stoppedVehicleRatio) ?? 0,
        queueDensity: coerceNumber(row.queueDensity) ?? 0,
        junctionBlockageProbability: coerceNumber(row.junctionBlockageProbability) ?? 0,
        severity: (coerceString(row.severity) as JamCamSeverity | null) ?? "low",
        confidence: coerceNumber(row.confidence) ?? 0,
        delayImpactMin: Math.round(coerceNumber(row.delayImpactMin) ?? 0),
        fallbackReason: coerceString(row.fallbackReason),
        inputModifiedAt: normalizeTimestamp(coerceString(row.inputModifiedAt)),
        metaJson: coerceString(row.metaJson) ?? "{}",
    };
}

export async function replaceJamCamCatalog(cameras: JamCamCamera[]): Promise<void> {
    await ensureDuckDbSchema();

    await withDuckDbConnection(async (connection) => {
        await connection.run("DELETE FROM jamcam_cameras");

        for (const camera of cameras) {
            await connection.run(
                `
                    INSERT INTO jamcam_cameras (
                        jamcam_id,
                        common_name,
                        lat,
                        lon,
                        available,
                        image_url,
                        video_url,
                        view,
                        payload_modified_at,
                        fetched_at,
                        last_seen_at,
                        source_json
                    )
                    VALUES (
                        $jamcamId,
                        $commonName,
                        $lat,
                        $lon,
                        $available,
                        $imageUrl,
                        $videoUrl,
                        $view,
                        $payloadModifiedAt,
                        $fetchedAt,
                        $lastSeenAt,
                        $sourceJson
                    )
                `,
                {
                    jamcamId: camera.jamcamId,
                    commonName: camera.commonName,
                    lat: camera.lat,
                    lon: camera.lon,
                    available: camera.available,
                    imageUrl: camera.imageUrl,
                    videoUrl: camera.videoUrl,
                    view: camera.view,
                    payloadModifiedAt: camera.payloadModifiedAt,
                    fetchedAt: camera.fetchedAt,
                    lastSeenAt: camera.lastSeenAt,
                    sourceJson: camera.sourceJson,
                },
            );
        }
    });
}

export async function refreshJamCamCatalog(): Promise<JamCamCamera[]> {
    const cameras = await fetchLiveJamCamCatalog();
    await replaceJamCamCatalog(cameras);
    return cameras;
}

export async function listStoredJamCams(): Promise<JamCamCamera[]> {
    const rows = await duckDbQuery<Record<string, unknown>>(`
        SELECT
            jamcam_id AS jamcamId,
            common_name AS commonName,
            lat,
            lon,
            available,
            image_url AS imageUrl,
            video_url AS videoUrl,
            view,
            payload_modified_at AS payloadModifiedAt,
            fetched_at AS fetchedAt,
            last_seen_at AS lastSeenAt,
            source_json AS sourceJson
        FROM jamcam_cameras
        ORDER BY common_name ASC, jamcam_id ASC
    `);

    return rows.map(mapCameraRow);
}

export async function getJamCamCatalog(options?: {
    refresh?: boolean;
}): Promise<JamCamCamera[]> {
    if (options?.refresh) {
        return refreshJamCamCatalog();
    }

    const existing = await listStoredJamCams();
    return existing.length > 0 ? existing : refreshJamCamCatalog();
}

function extractRoutePoints(sequence: TflRouteSequence): RoutePoint[] {
    const seen = new Set<string>();
    const points: RoutePoint[] = [];

    for (const branch of sequence.stopPointSequences ?? []) {
        for (const stop of branch.stopPoint ?? []) {
            if (typeof stop.lat !== "number" || typeof stop.lon !== "number") {
                continue;
            }

            const key = `${stop.lat.toFixed(6)},${stop.lon.toFixed(6)}`;

            if (seen.has(key)) {
                continue;
            }

            seen.add(key);
            points.push({
                lat: stop.lat,
                lon: stop.lon,
            });
        }
    }

    if (points.length < 2) {
        throw new Error(`No route geometry available for route ${sequence.lineId ?? "unknown"}`);
    }

    return points;
}

function toMeters(point: RoutePoint, originLat: number): { x: number; y: number } {
    const radians = Math.PI / 180;
    const latScale = 111_320;
    const lonScale = Math.cos(originLat * radians) * 111_320;

    return {
        x: point.lon * lonScale,
        y: point.lat * latScale,
    };
}

function distancePointToSegmentMeters(
    point: RoutePoint,
    segmentStart: RoutePoint,
    segmentEnd: RoutePoint,
): number {
    const originLat = (segmentStart.lat + segmentEnd.lat + point.lat) / 3;
    const p = toMeters(point, originLat);
    const a = toMeters(segmentStart, originLat);
    const b = toMeters(segmentEnd, originLat);
    const dx = b.x - a.x;
    const dy = b.y - a.y;

    if (dx === 0 && dy === 0) {
        return Math.hypot(p.x - a.x, p.y - a.y);
    }

    const projection = ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy);
    const t = Math.max(0, Math.min(1, projection));
    const nearestX = a.x + t * dx;
    const nearestY = a.y + t * dy;

    return Math.hypot(p.x - nearestX, p.y - nearestY);
}

export function distanceToRouteMeters(
    point: RoutePoint,
    routePoints: RoutePoint[],
): number {
    let minDistance = Number.POSITIVE_INFINITY;

    for (let index = 0; index < routePoints.length - 1; index += 1) {
        const distance = distancePointToSegmentMeters(
            point,
            routePoints[index],
            routePoints[index + 1],
        );
        minDistance = Math.min(minDistance, distance);
    }

    return Number.isFinite(minDistance) ? minDistance : 0;
}

function compareMatchedCameras(
    left: Omit<JamCamMatchedCamera, "latestTelemetry" | "rank">,
    right: Omit<JamCamMatchedCamera, "latestTelemetry" | "rank">,
): number {
    if (left.inCorridor !== right.inCorridor) {
        return left.inCorridor ? -1 : 1;
    }

    if (left.camera.available !== right.camera.available) {
        return left.camera.available ? -1 : 1;
    }

    if (left.distanceToRouteM !== right.distanceToRouteM) {
        return left.distanceToRouteM - right.distanceToRouteM;
    }

    return left.camera.commonName.localeCompare(right.camera.commonName);
}

export function selectRouteJamCams(
    routePoints: RoutePoint[],
    cameras: JamCamCamera[],
): Array<Omit<JamCamMatchedCamera, "latestTelemetry" | "rank">> {
    const scored = cameras.map((camera) => {
        const distanceToRouteM = distanceToRouteMeters(
            { lat: camera.lat, lon: camera.lon },
            routePoints,
        );

        return {
            distanceToRouteM: roundTo(distanceToRouteM, 1),
            inCorridor: distanceToRouteM <= DEFAULT_CORRIDOR_BUFFER_METERS,
            camera,
        };
    });

    const inCorridor = scored
        .filter((camera) => camera.inCorridor)
        .sort(compareMatchedCameras);
    const outsideCorridor = scored
        .filter((camera) => !camera.inCorridor)
        .sort(compareMatchedCameras);

    const selected = inCorridor.slice(0, MAX_ROUTE_CAMERAS);

    if (selected.length < MIN_ROUTE_CAMERAS) {
        selected.push(...outsideCorridor.slice(0, MIN_ROUTE_CAMERAS - selected.length));
    }

    const targetCount = Math.min(
        MAX_ROUTE_CAMERAS,
        Math.max(MIN_ROUTE_CAMERAS, DEFAULT_TARGET_CAMERAS),
    );

    if (selected.length < targetCount) {
        const missing = targetCount - selected.length;
        selected.push(
            ...outsideCorridor
                .filter(
                    (candidate) =>
                        !selected.some(
                            (selectedCamera) =>
                                selectedCamera.camera.jamcamId === candidate.camera.jamcamId,
                        ),
                )
                .slice(0, missing),
        );
    }

    return selected.slice(0, MAX_ROUTE_CAMERAS);
}

export async function getRoutePoints(routeId: string): Promise<RoutePoint[]> {
    const sequence = await tflClient.getRouteSequence(routeId, "all", "Regular");
    return extractRoutePoints(sequence);
}

export async function getMatchedJamCamsForRoute(
    routeId: string,
    options?: { refreshCatalog?: boolean },
): Promise<Array<Omit<JamCamMatchedCamera, "latestTelemetry" | "rank">>> {
    const [routePoints, cameras] = await Promise.all([
        getRoutePoints(routeId),
        getJamCamCatalog({ refresh: options?.refreshCatalog }),
    ]);

    return selectRouteJamCams(routePoints, cameras);
}

function severityFromScore(score: number): JamCamSeverity {
    if (score >= 0.8) {
        return "critical";
    }

    if (score >= 0.62) {
        return "high";
    }

    if (score >= 0.4) {
        return "medium";
    }

    return "low";
}

function telemetryFromCvAnalysis(
    routeId: string,
    camera: JamCamCamera,
    analysis: JamCamCvAnalysis,
    sampledAt = new Date().toISOString(),
): JamCamTelemetry {
    const congestionScore = Math.max(
        analysis.queueDensity,
        analysis.junctionBlockageProbability,
        analysis.stoppedVehicleRatio,
    );
    const severity = severityFromScore(congestionScore);
    const junctionFactor =
        camera.commonName.toLowerCase().includes("/") ||
        camera.commonName.toLowerCase().includes("junction") ||
        camera.commonName.toLowerCase().includes("circus") ||
        camera.commonName.toLowerCase().includes("cross")
            ? 0.12
            : 0;
    const delayImpactMin = Math.max(
        1,
        Math.round(
            analysis.queueDensity * 8 +
                analysis.junctionBlockageProbability * 7 +
                analysis.stoppedVehicleRatio * 5 +
                junctionFactor * 6,
        ),
    );

    return {
        sampledAt,
        routeId,
        jamcamId: camera.jamcamId,
        telemetrySource: "opencv_optical_flow",
        analyzerVersion: "jamcam-opencv-v1",
        averageMotionScore: roundTo(analysis.averageMotionScore),
        stoppedVehicleRatio: roundTo(analysis.stoppedVehicleRatio),
        queueDensity: roundTo(analysis.queueDensity),
        junctionBlockageProbability: roundTo(analysis.junctionBlockageProbability),
        severity,
        confidence: roundTo(analysis.confidence),
        delayImpactMin,
        fallbackReason: null,
        inputModifiedAt: camera.payloadModifiedAt,
        metaJson: JSON.stringify({
            cameraName: camera.commonName,
            sourceType: analysis.sourceType,
            framesAnalyzed: analysis.framesAnalyzed,
            frameWidth: analysis.frameWidth,
            frameHeight: analysis.frameHeight,
            analysisDurationMs: analysis.analysisDurationMs,
            motionMean: analysis.motionMean,
            motionP90: analysis.motionP90,
            decoder: analysis.decoder,
            available: camera.available,
            view: camera.view,
        }),
    };
}

export async function analyzeJamCamTelemetry(
    routeId: string,
    camera: JamCamCamera,
    sampledAt = new Date().toISOString(),
    analyzer: JamCamTelemetryAnalyzer = analyzeJamCamMedia,
): Promise<JamCamTelemetry> {
    const analysis = await analyzer({
        imageUrl: camera.imageUrl,
        videoUrl: camera.videoUrl,
    });

    return telemetryFromCvAnalysis(routeId, camera, analysis, sampledAt);
}

export async function insertJamCamTelemetry(rows: JamCamTelemetry[]): Promise<number> {
    if (!rows.length) {
        return 0;
    }

    await ensureDuckDbSchema();

    await withDuckDbConnection(async (connection) => {
        for (const row of rows) {
            await connection.run(
                `
                    INSERT INTO jamcam_telemetry (
                        sampled_at,
                        route_id,
                        jamcam_id,
                        telemetry_source,
                        analyzer_version,
                        average_motion_score,
                        stopped_vehicle_ratio,
                        queue_density,
                        junction_blockage_probability,
                        severity,
                        confidence,
                        delay_impact_min,
                        fallback_reason,
                        input_modified_at,
                        meta_json
                    )
                    VALUES (
                        $sampledAt,
                        $routeId,
                        $jamcamId,
                        $telemetrySource,
                        $analyzerVersion,
                        $averageMotionScore,
                        $stoppedVehicleRatio,
                        $queueDensity,
                        $junctionBlockageProbability,
                        $severity,
                        $confidence,
                        $delayImpactMin,
                        $fallbackReason,
                        $inputModifiedAt,
                        $metaJson
                    )
                `,
                row,
            );
        }
    });

    return rows.length;
}

export async function getLatestJamCamTelemetryForRoute(
    routeId: string,
): Promise<Map<string, JamCamTelemetry>> {
    const rows = await duckDbQuery<Record<string, unknown>>(
        `
            SELECT
                sampled_at AS sampledAt,
                route_id AS routeId,
                jamcam_id AS jamcamId,
                telemetry_source AS telemetrySource,
                analyzer_version AS analyzerVersion,
                average_motion_score AS averageMotionScore,
                stopped_vehicle_ratio AS stoppedVehicleRatio,
                queue_density AS queueDensity,
                junction_blockage_probability AS junctionBlockageProbability,
                severity,
                confidence,
                delay_impact_min AS delayImpactMin,
                fallback_reason AS fallbackReason,
                input_modified_at AS inputModifiedAt,
                meta_json AS metaJson
            FROM (
                SELECT
                    *,
                    ROW_NUMBER() OVER (
                        PARTITION BY jamcam_id
                        ORDER BY sampled_at DESC
                    ) AS row_num
                FROM jamcam_telemetry
                WHERE route_id = $routeId
            )
            WHERE row_num = 1
        `,
        { routeId },
    );

    return new Map(
        rows.map((row) => {
            const telemetry = mapTelemetryRow(row);
            return [telemetry.jamcamId, telemetry];
        }),
    );
}

export async function getMatchedJamCamsWithTelemetry(
    routeId: string,
    options?: { refreshCatalog?: boolean },
): Promise<JamCamMatchedCamera[]> {
    const [matches, telemetryByCamera] = await Promise.all([
        getMatchedJamCamsForRoute(routeId, options),
        getLatestJamCamTelemetryForRoute(routeId),
    ]);

    return matches.map((match, index) => ({
        ...match,
        rank: index + 1,
        latestTelemetry: telemetryByCamera.get(match.camera.jamcamId) ?? null,
    }));
}

function severityRank(severity: JamCamSeverity): number {
    switch (severity) {
        case "critical":
            return 4;
        case "high":
            return 3;
        case "medium":
            return 2;
        case "low":
        default:
            return 1;
    }
}

export function summarizeMatchedJamCams(
    routeId: string,
    matches: JamCamMatchedCamera[],
): JamCamRouteSummary {
    const telemetry = matches
        .map((match) => match.latestTelemetry)
        .filter((entry): entry is JamCamTelemetry => entry !== null);
    const highestSeverity =
        telemetry.length === 0
            ? null
            : [...telemetry]
                  .sort((left, right) => severityRank(right.severity) - severityRank(left.severity))[0]
                  .severity;
    const averageConfidence =
        telemetry.length === 0
            ? null
            : roundTo(
                  telemetry.reduce((total, entry) => total + entry.confidence, 0) /
                      telemetry.length,
              );
    const timestamps = telemetry.map((entry) => entry.sampledAt).sort();
    const latestTelemetryAt = timestamps.at(-1) ?? null;
    const stale =
        latestTelemetryAt === null
            ? true
            : Date.now() - new Date(latestTelemetryAt).getTime() > FRESH_TELEMETRY_WINDOW_MS;

    return {
        routeId,
        matchedCameraCount: matches.length,
        telemetryCount: telemetry.length,
        highestSeverity,
        estimatedDelayImpactMin: telemetry.reduce(
            (max, entry) => Math.max(max, entry.delayImpactMin),
            0,
        ),
        averageConfidence,
        latestTelemetryAt,
        oldestTelemetryAt: timestamps[0] ?? null,
        stale,
    };
}

export async function summarizeRouteJamCams(
    routeId: string,
    options?: { refreshCatalog?: boolean },
): Promise<JamCamRouteSummary> {
    const matches = await getMatchedJamCamsWithTelemetry(routeId, options);
    return summarizeMatchedJamCams(routeId, matches);
}

export async function collectJamCamTelemetryForRoutes(
    routeIds: string[],
    options?: {
        refreshCatalog?: boolean;
        noFallback?: boolean;
        analyzer?: JamCamTelemetryAnalyzer;
    },
): Promise<{
    refreshedCatalogCount: number;
    routesProcessed: number;
    telemetryInserted: number;
    analysisFailures: JamCamAnalysisFailure[];
}> {
    const cameras = await getJamCamCatalog({ refresh: options?.refreshCatalog ?? true });
    let telemetryInserted = 0;
    const analysisFailures: JamCamAnalysisFailure[] = [];

    for (const routeId of routeIds) {
        const routePoints = await getRoutePoints(routeId);
        const matched = selectRouteJamCams(routePoints, cameras);
        const sampledAt = new Date().toISOString();
        const telemetryRows: JamCamTelemetry[] = [];

        for (const match of matched) {
            try {
                telemetryRows.push(
                    await analyzeJamCamTelemetry(
                        routeId,
                        match.camera,
                        sampledAt,
                        options?.analyzer,
                    ),
                );
            } catch (error) {
                analysisFailures.push({
                    routeId,
                    jamcamId: match.camera.jamcamId,
                    reason: error instanceof Error ? error.message : "analysis_failed",
                });
            }
        }

        if (options?.noFallback) {
            const routeFailures = analysisFailures.filter(
                (failure) => failure.routeId === routeId,
            );

            if (routeFailures.length > 0) {
                const details = routeFailures
                    .slice(0, 5)
                    .map((failure) => `${failure.jamcamId}: ${failure.reason}`)
                    .join("; ");
                throw new Error(
                    `Real JamCam CCTV analysis failed for ${routeFailures.length} camera(s) on route ${routeId}: ${details}`,
                );
            }

            if (telemetryRows.length === 0) {
                throw new Error(`Real JamCam CCTV analysis produced no telemetry for route ${routeId}`);
            }
        }

        telemetryInserted += await insertJamCamTelemetry(telemetryRows);
        for (const row of telemetryRows) {
            await getMemoryProvider().remember({
                eventType: "camera_observation",
                routeId,
                corridor: `Route ${routeId} corridor`,
                cameraId: row.jamcamId,
                signalType: "camera_observed_congestion",
                observedSignal: `${row.severity} JamCam congestion signal`,
                occurredAt: row.sampledAt,
                metadata: {
                    telemetrySource: row.telemetrySource,
                    analyzerVersion: row.analyzerVersion,
                    severity: row.severity,
                    confidence: row.confidence,
                    delayImpactMin: row.delayImpactMin,
                    averageMotionScore: row.averageMotionScore,
                    stoppedVehicleRatio: row.stoppedVehicleRatio,
                    queueDensity: row.queueDensity,
                    junctionBlockageProbability: row.junctionBlockageProbability,
                    fallbackReason: row.fallbackReason,
                },
            });
        }
    }

    return {
        refreshedCatalogCount: cameras.length,
        routesProcessed: routeIds.length,
        telemetryInserted,
        analysisFailures,
    };
}

export function compareJamCamTelemetry(
    left: JamCamTelemetry,
    right: JamCamTelemetry,
): number {
    const severityDifference = severityRank(right.severity) - severityRank(left.severity);

    if (severityDifference !== 0) {
        return severityDifference;
    }

    if (right.confidence !== left.confidence) {
        return right.confidence - left.confidence;
    }

    return right.sampledAt.localeCompare(left.sampledAt);
}

export function isFreshJamCamTelemetry(telemetry: JamCamTelemetry): boolean {
    return Date.now() - new Date(telemetry.sampledAt).getTime() <= FRESH_TELEMETRY_WINDOW_MS;
}
