import { config } from "../config";
import { delayDatabase } from "./db";
import { coerceNumber, coerceString, duckDbQuery } from "./duckdb";
import { getQsiCurrentQuarterByRoute, type QsiCurrentQuarterRow } from "./qsi-current-quarter";
import { getRoutePerformance, type RoutePerformanceRow } from "./route-performance";
import {
    buildCorridorSignals,
    deriveRouteCorridor,
    getCorridorSignalInputs,
    type UpstreamCorridorSignal,
} from "./corridor-signals";
import type {
    AiDecisionRequest,
    AiHistoricalContext,
    AiKpis,
    AiRouteContext,
    AiVehicleInput,
} from "./ai-service";
import type { LocationWeather } from "./open-meteo";
import type { TflPrediction, TflRouteSequence } from "./tfl";
import { tflClient } from "./tfl";

type ArrivalSnapshotRow = {
    vehicleId: string;
    capturedAt: string;
    stopName: string | null;
    timeToStationSec: number | null;
};

type VehicleSnapshotSummary = {
    currentDelayMin: number;
    dwellSpike: boolean;
};

type VehicleCandidate = AiVehicleInput & {
    etaSeconds: number;
    selectionScore: number;
};

function round(value: number, digits = 2): number {
    return Number(value.toFixed(digits));
}

function median(values: number[]): number | null {
    if (!values.length) {
        return null;
    }

    const sorted = [...values].sort((left, right) => left - right);
    const middle = Math.floor(sorted.length / 2);

    if (sorted.length % 2 === 1) {
        return sorted[middle];
    }

    return (sorted[middle - 1] + sorted[middle]) / 2;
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

function groupPredictionsByVehicle(predictions: TflPrediction[]) {
    const byVehicle = new Map<string, TflPrediction[]>();

    for (const prediction of predictions) {
        const vehicleId = prediction.vehicleId?.trim();

        if (!vehicleId) {
            continue;
        }

        const bucket = byVehicle.get(vehicleId) ?? [];
        bucket.push(prediction);
        byVehicle.set(vehicleId, bucket);
    }

    return byVehicle;
}

function selectLeadPredictions(
    predictions: TflPrediction[],
    stopPointCoordinates: Map<string, { lat: number | null; lon: number | null }>,
) {
    const byVehicle = groupPredictionsByVehicle(predictions);

    return [...byVehicle.entries()]
        .map(([vehicleId, vehiclePredictions]) => {
            const leadPrediction = [...vehiclePredictions].sort((left, right) => {
                const leftEta = left.timeToStation ?? Number.MAX_SAFE_INTEGER;
                const rightEta = right.timeToStation ?? Number.MAX_SAFE_INTEGER;
                return leftEta - rightEta;
            })[0];

            const stopCoordinates = leadPrediction?.naptanId
                ? stopPointCoordinates.get(leadPrediction.naptanId)
                : undefined;

            return {
                vehicleId,
                prediction: leadPrediction,
                lat: leadPrediction?.lat ?? stopCoordinates?.lat ?? null,
                lon: leadPrediction?.lon ?? stopCoordinates?.lon ?? null,
            };
        })
        .filter(
            (
                item,
            ): item is {
                vehicleId: string;
                prediction: TflPrediction;
                lat: number | null;
                lon: number | null;
            } => Boolean(item.prediction),
        )
        .sort(
            (left, right) =>
                (left.prediction.timeToStation ?? Number.MAX_SAFE_INTEGER) -
                (right.prediction.timeToStation ?? Number.MAX_SAFE_INTEGER),
        );
}

async function listRecentArrivalSnapshots(
    routeId: string,
): Promise<Map<string, ArrivalSnapshotRow[]>> {
    const rows = await duckDbQuery<Record<string, unknown>>(
        `
            SELECT
                vehicle_id AS vehicleId,
                captured_at AS capturedAt,
                stop_name AS stopName,
                time_to_station_sec AS timeToStationSec
            FROM arrival_snapshots
            WHERE route_id = $routeId
              AND captured_at >= NOW() - INTERVAL 20 MINUTE
              AND vehicle_id IS NOT NULL
            ORDER BY vehicle_id ASC, captured_at ASC
        `,
        { routeId },
    );

    const grouped = new Map<string, ArrivalSnapshotRow[]>();

    for (const row of rows) {
        const vehicleId = coerceString(row.vehicleId);

        if (!vehicleId) {
            continue;
        }

        const bucket = grouped.get(vehicleId) ?? [];
        bucket.push({
            vehicleId,
            capturedAt: coerceString(row.capturedAt) ?? new Date(0).toISOString(),
            stopName: coerceString(row.stopName),
            timeToStationSec: coerceNumber(row.timeToStationSec),
        });
        grouped.set(vehicleId, bucket);
    }

    return grouped;
}

export function mapWeatherCondition(
    weather: LocationWeather,
): "clear" | "rain" | "heavy_rain" {
    const rain = weather.current.rain ?? 0;
    const precipitation = weather.current.precipitation ?? 0;
    const code = weather.current.weather_code ?? -1;

    if (rain >= 4 || precipitation >= 4 || [65, 66, 67, 82, 86].includes(code)) {
        return "heavy_rain";
    }

    if (rain > 0 || precipitation > 0 || [51, 53, 55, 61, 63, 80, 81].includes(code)) {
        return "rain";
    }

    return "clear";
}

export function summarizeVehicleSnapshots(
    snapshots: ArrivalSnapshotRow[],
): VehicleSnapshotSummary {
    if (snapshots.length < 2) {
        return {
            currentDelayMin: 0,
            dwellSpike: false,
        };
    }

    const first = snapshots[0];
    const last = snapshots[snapshots.length - 1];
    const firstEta = first.timeToStationSec;
    const lastEta = last.timeToStationSec;

    if (firstEta === null || lastEta === null) {
        return {
            currentDelayMin: 0,
            dwellSpike: false,
        };
    }

    const elapsedSec = Math.max(
        0,
        (new Date(last.capturedAt).getTime() - new Date(first.capturedAt).getTime()) / 1000,
    );
    const expectedLatestEta = Math.max(0, firstEta - elapsedSec);
    const slippageSec = Math.max(0, lastEta - expectedLatestEta);
    const sameStopPersistence =
        first.stopName !== null &&
        first.stopName === last.stopName &&
        elapsedSec >= 90;

    return {
        currentDelayMin: round(slippageSec / 60),
        dwellSpike: slippageSec >= 90 || sameStopPersistence,
    };
}

function deriveBaselineHeadwayMin(
    etaSeconds: number[],
    qsiRows: QsiCurrentQuarterRow[],
): number {
    const gaps: number[] = [];

    for (let index = 1; index < etaSeconds.length; index += 1) {
        const gap = (etaSeconds[index] - etaSeconds[index - 1]) / 60;
        if (gap > 0) {
            gaps.push(gap);
        }
    }

    const liveMedian = median(gaps);

    if (liveMedian !== null && liveMedian > 0) {
        return round(Math.max(liveMedian, 2));
    }

    const highFrequencyRow = qsiRows.find(
        (row) => row.scheduledWaitingTimeMin !== null && row.scheduledWaitingTimeMin > 0,
    );

    if (highFrequencyRow?.scheduledWaitingTimeMin) {
        return round(Math.max(highFrequencyRow.scheduledWaitingTimeMin * 2, 2));
    }

    return 8;
}

function deriveHistoricalContext(
    routeId: string,
    delaySummary: ReturnType<typeof delayDatabase.getRouteDelaySummary>,
    routePerformance: RoutePerformanceRow[],
    plannedHeadwayMin: number,
    qsiRows: QsiCurrentQuarterRow[],
): AiHistoricalContext {
    const latestPerformance = routePerformance[0] ?? null;
    const avgDelayMin =
        delaySummary.avgDelaySeconds !== null
            ? delaySummary.avgDelaySeconds / 60
            : latestPerformance?.ewtMin ?? 0;

    return {
        analogue_count:
            delaySummary.sampleCount > 0 ? delaySummary.sampleCount : qsiRows.length,
        average_delay_for_similar_pattern_min: round(Math.max(avgDelayMin, 0)),
        baseline_dwell_min: null,
        baseline_headway_min: round(plannedHeadwayMin),
    };
}

function deriveKpis(qsiRows: QsiCurrentQuarterRow[]): AiKpis {
    const lowFrequencyRow = qsiRows.find((row) => row.onTimePct !== null);
    const baselineOnTime =
        lowFrequencyRow?.comparisonValue ??
        lowFrequencyRow?.onTimePct ??
        0;

    return {
        delays_prevented: 0,
        passenger_wait_minutes_saved: 0,
        bunching_events_avoided: 0,
        on_time_departure_pct: round(lowFrequencyRow?.onTimePct ?? 0),
        baseline_on_time_departure_pct: round(baselineOnTime),
    };
}

function deriveRouteContext(
    routeId: string,
    signals: UpstreamCorridorSignal[],
    weather: LocationWeather,
    selectedVehicle: VehicleCandidate,
): AiRouteContext {
    const primarySignal = signals[0] ?? null;
    const incidentSignals = signals.filter(
        (signal) =>
            signal.signalType === "traffic_incident" || signal.signalType === "road_closure",
    );
    const incidentDescription = incidentSignals.length
        ? incidentSignals.map((signal) => signal.description).join(" | ")
        : primarySignal?.description ?? null;

    return {
        route: routeId,
        congestion_segment: primarySignal?.corridor ?? `Route ${routeId} corridor`,
        recommended_hold_location:
            selectedVehicle.next_stop_name ?? primarySignal?.corridor ?? null,
        congestion_delay_min: round(primarySignal?.delayImpactMin ?? 0),
        incident_active: incidentSignals.length > 0,
        incident_description: incidentDescription,
        weather_condition: mapWeatherCondition(weather),
        cctv_signal: null,
        timestamp: new Date().toISOString(),
    };
}

function buildVehicleCandidates(
    routeId: string,
    leadPredictions: ReturnType<typeof selectLeadPredictions>,
    snapshotSummaries: Map<string, VehicleSnapshotSummary>,
    plannedHeadwayMin: number,
    routeAverageDelayMin: number,
    congestionDelayMin: number,
): VehicleCandidate[] {
    return leadPredictions.map((entry, index, list) => {
        const currentEtaSeconds = entry.prediction.timeToStation ?? 0;
        const following = list[index + 1];
        const actualHeadwayMin = following?.prediction.timeToStation
            ? round(Math.max((following.prediction.timeToStation - currentEtaSeconds) / 60, 1))
            : round(Math.max(plannedHeadwayMin, 1));
        const snapshotSummary = snapshotSummaries.get(entry.vehicleId) ?? {
            currentDelayMin: 0,
            dwellSpike: false,
        };
        const delayFallback = Math.max(actualHeadwayMin - plannedHeadwayMin, routeAverageDelayMin, 0);
        const currentDelayMin = round(Math.max(snapshotSummary.currentDelayMin, delayFallback));
        const recoveryMarginMin = round(Math.max(plannedHeadwayMin - currentDelayMin, 0));
        const headwayCompressed = actualHeadwayMin < plannedHeadwayMin * 0.6;
        const selectionScore =
            currentDelayMin * 10 +
            congestionDelayMin * 4 +
            (headwayCompressed ? 18 : 0) +
            (snapshotSummary.dwellSpike ? 8 : 0) +
            (recoveryMarginMin <= 2 ? 8 : 0);

        return {
            vehicle_id: entry.vehicleId,
            label: `Bus ${entry.vehicleId}`,
            route: routeId,
            lat: entry.lat,
            lng: entry.lon,
            direction: entry.prediction.direction ?? entry.prediction.towards ?? "unknown",
            next_stop_name: entry.prediction.stationName ?? null,
            next_stop_point_id: entry.prediction.naptanId ?? null,
            current_trip_id: entry.prediction.tripId ?? null,
            current_delay_min: currentDelayMin,
            planned_headway_min: round(plannedHeadwayMin),
            actual_headway_min: actualHeadwayMin,
            dwell_spike: snapshotSummary.dwellSpike,
            recovery_margin_min: recoveryMarginMin,
            driver_relief_risk: false,
            timestamp: entry.prediction.timestamp ?? null,
            etaSeconds: currentEtaSeconds,
            selectionScore,
        };
    });
}

function sortNearbyVehicles(
    selectedVehicleId: string,
    candidates: VehicleCandidate[],
): AiVehicleInput[] {
    const selectedIndex = candidates.findIndex(
        (candidate) => candidate.vehicle_id === selectedVehicleId,
    );

    if (selectedIndex === -1) {
        return [];
    }

    const following = candidates[selectedIndex + 1];
    const others = candidates.filter(
        (candidate) =>
            candidate.vehicle_id !== selectedVehicleId &&
            candidate.vehicle_id !== following?.vehicle_id,
    );

    return [following, ...others].filter(Boolean).map(({ etaSeconds: _etaSeconds, selectionScore: _selectionScore, ...vehicle }) => vehicle);
}

export async function buildRouteDecisionRequest(options: {
    routeId: string;
    question?: string;
}): Promise<AiDecisionRequest> {
    const [arrivals, sequence, delaySummary, routePerformance, qsiRows, snapshotGroups] =
        await Promise.all([
            tflClient.getRouteArrivals(options.routeId),
            tflClient.getRouteSequence(options.routeId, "all", "Regular"),
            Promise.resolve(delayDatabase.getRouteDelaySummary(options.routeId, 30)),
            getRoutePerformance(options.routeId),
            getQsiCurrentQuarterByRoute(options.routeId),
            listRecentArrivalSnapshots(options.routeId),
        ]);

    const leadPredictions = selectLeadPredictions(
        arrivals,
        buildStopPointCoordinateIndex(sequence),
    );

    if (leadPredictions.length === 0) {
        throw new Error(`No live vehicles available for route ${options.routeId}`);
    }

    const corridorInputs = await getCorridorSignalInputs(options.routeId);
    const corridorSignals = buildCorridorSignals(options.routeId, corridorInputs);
    const plannedHeadwayMin = deriveBaselineHeadwayMin(
        leadPredictions.map((entry) => entry.prediction.timeToStation ?? 0),
        qsiRows,
    );
    const routeAverageDelayMin = Math.max((delaySummary.avgDelaySeconds ?? 0) / 60, 0);
    const snapshotSummaries = new Map<string, VehicleSnapshotSummary>();

    for (const [vehicleId, snapshots] of snapshotGroups.entries()) {
        snapshotSummaries.set(vehicleId, summarizeVehicleSnapshots(snapshots));
    }

    const candidates = buildVehicleCandidates(
        options.routeId,
        leadPredictions,
        snapshotSummaries,
        plannedHeadwayMin,
        routeAverageDelayMin,
        corridorSignals.estimatedDelayImpactMin,
    );

    const selected = [...candidates].sort((left, right) => {
        if (right.selectionScore !== left.selectionScore) {
            return right.selectionScore - left.selectionScore;
        }

        return left.etaSeconds - right.etaSeconds;
    })[0];

    if (!selected) {
        throw new Error(`Unable to select a decision vehicle for route ${options.routeId}`);
    }

    const routeContext = deriveRouteContext(
        options.routeId,
        corridorSignals.signals,
        corridorInputs.weather,
        selected,
    );

    return {
        vehicle: {
            vehicle_id: selected.vehicle_id,
            label: selected.label,
            route: selected.route,
            lat: selected.lat,
            lng: selected.lng,
            direction: selected.direction,
            next_stop_name: selected.next_stop_name,
            next_stop_point_id: selected.next_stop_point_id,
            current_trip_id: selected.current_trip_id,
            current_delay_min: selected.current_delay_min,
            planned_headway_min: selected.planned_headway_min,
            actual_headway_min: selected.actual_headway_min,
            dwell_spike: selected.dwell_spike,
            recovery_margin_min: selected.recovery_margin_min,
            driver_relief_risk: selected.driver_relief_risk,
            timestamp: selected.timestamp,
        },
        nearby_vehicles: sortNearbyVehicles(selected.vehicle_id, candidates),
        route_context: routeContext,
        historical_context: deriveHistoricalContext(
            options.routeId,
            delaySummary,
            routePerformance,
            plannedHeadwayMin,
            qsiRows,
        ),
        kpis: deriveKpis(qsiRows),
        question: options.question,
    };
}
