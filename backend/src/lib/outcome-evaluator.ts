import { randomUUID } from "node:crypto";
import { config } from "../config";
import {
    coerceNumber,
    coerceString,
    duckDbExecute,
    duckDbQuery,
    ensureDuckDbSchema,
} from "./duckdb";
import { getMemoryProvider } from "./memory";

export type PredictionOutcomeClassification =
    | "delay_worsened"
    | "delay_improved"
    | "delay_stable"
    | "insufficient_data";

export type ArrivalWindowSummary = {
    count: number;
    avgTimeToStationSec: number | null;
};

export type PredictionEvaluation = {
    classification: PredictionOutcomeClassification;
    worked: boolean | null;
    lesson: string;
    confidence: number;
};

type PendingPrediction = {
    eventId: string;
    predictionId: string;
    routeId: string;
    corridor: string | null;
    signalType: string | null;
    prediction: string | null;
    recommendation: string | null;
    occurredAt: string;
    metadata: Record<string, unknown>;
};

function parseJsonObject(value: string | null): Record<string, unknown> {
    if (!value) {
        return {};
    }

    try {
        const parsed = JSON.parse(value) as unknown;
        return parsed && typeof parsed === "object" && !Array.isArray(parsed)
            ? (parsed as Record<string, unknown>)
            : {};
    } catch {
        return {};
    }
}

function mapPendingPrediction(row: Record<string, unknown>): PendingPrediction | null {
    const eventId = coerceString(row.eventId);
    const predictionId = coerceString(row.predictionId);
    const routeId = coerceString(row.routeId);
    const occurredAt = coerceString(row.occurredAt);

    if (!eventId || !predictionId || !routeId || !occurredAt) {
        return null;
    }

    return {
        eventId,
        predictionId,
        routeId,
        corridor: coerceString(row.corridor),
        signalType: coerceString(row.signalType),
        prediction: coerceString(row.prediction),
        recommendation: coerceString(row.recommendation),
        occurredAt,
        metadata: parseJsonObject(coerceString(row.metadataJson)),
    };
}

export function evaluatePredictionOutcome(
    before: ArrivalWindowSummary,
    after: ArrivalWindowSummary,
): PredictionEvaluation {
    if (
        before.count < 3 ||
        after.count < 3 ||
        before.avgTimeToStationSec === null ||
        after.avgTimeToStationSec === null
    ) {
        return {
            classification: "insufficient_data",
            worked: null,
            lesson: "Prediction could not be evaluated because arrival snapshots were too sparse.",
            confidence: 0.2,
        };
    }

    const deltaSeconds = after.avgTimeToStationSec - before.avgTimeToStationSec;

    if (deltaSeconds >= 60) {
        return {
            classification: "delay_worsened",
            worked: true,
            lesson: `Route delay increased by about ${Math.round(deltaSeconds / 60)} minutes after the prediction.`,
            confidence: Math.min(0.9, 0.55 + Math.abs(deltaSeconds) / 600),
        };
    }

    if (deltaSeconds <= -60) {
        return {
            classification: "delay_improved",
            worked: false,
            lesson: `Route delay improved by about ${Math.round(Math.abs(deltaSeconds) / 60)} minutes after the prediction.`,
            confidence: Math.min(0.85, 0.5 + Math.abs(deltaSeconds) / 700),
        };
    }

    return {
        classification: "delay_stable",
        worked: true,
        lesson: "Route delay stayed broadly stable after the prediction.",
        confidence: 0.55,
    };
}

async function getArrivalWindowSummary(
    routeId: string,
    start: string,
    end: string,
): Promise<ArrivalWindowSummary> {
    const rows = await duckDbQuery<Record<string, unknown>>(
        `
            SELECT
                COUNT(*) AS count,
                AVG(time_to_station_sec) AS avgTimeToStationSec
            FROM arrival_snapshots
            WHERE route_id = $routeId
              AND captured_at >= $start
              AND captured_at <= $end
              AND time_to_station_sec IS NOT NULL
        `,
        { routeId, start, end },
    );
    const row = rows[0] ?? {};

    return {
        count: Math.round(coerceNumber(row.count) ?? 0),
        avgTimeToStationSec: coerceNumber(row.avgTimeToStationSec),
    };
}

async function listPendingPredictions(now: Date): Promise<PendingPrediction[]> {
    const minAgeMs = config.outcomeEvaluatorMinAgeMinutes * 60_000;
    const threshold = new Date(now.getTime() - minAgeMs).toISOString();
    const rows = await duckDbQuery<Record<string, unknown>>(
        `
            SELECT
                event_id AS eventId,
                prediction_id AS predictionId,
                route_id AS routeId,
                corridor,
                signal_type AS signalType,
                prediction,
                recommendation,
                occurred_at AS occurredAt,
                metadata_json AS metadataJson
            FROM agent_memory_events
            WHERE event_type = 'prediction_created'
              AND route_id IS NOT NULL
              AND prediction_id IS NOT NULL
              AND evaluated_at IS NULL
              AND occurred_at <= $threshold
            ORDER BY occurred_at ASC
            LIMIT 50
        `,
        { threshold },
    );

    return rows
        .map(mapPendingPrediction)
        .filter((prediction): prediction is PendingPrediction => prediction !== null);
}

async function markPredictionEvaluated(
    eventId: string,
    evaluatedAt: string,
    lessonId: string,
): Promise<void> {
    await duckDbExecute(
        `
            UPDATE agent_memory_events
            SET evaluated_at = $evaluatedAt,
                lesson_id = $lessonId
            WHERE event_id = $eventId
        `,
        { eventId, evaluatedAt, lessonId },
    );
}

async function insertLesson(
    prediction: PendingPrediction,
    evaluation: PredictionEvaluation,
    lessonId: string,
    nowIso: string,
    before: ArrivalWindowSummary,
    after: ArrivalWindowSummary,
): Promise<void> {
    await duckDbExecute(
        `
            INSERT INTO agent_lessons (
                lesson_id,
                source_event_id,
                route_id,
                corridor,
                camera_id,
                signal_type,
                lesson,
                confidence,
                worked,
                created_at,
                provider,
                metadata_json
            )
            VALUES (
                $lessonId,
                $sourceEventId,
                $routeId,
                $corridor,
                NULL,
                $signalType,
                $lesson,
                $confidence,
                $worked,
                $createdAt,
                'duckdb',
                $metadataJson
            )
        `,
        {
            lessonId,
            sourceEventId: prediction.eventId,
            routeId: prediction.routeId,
            corridor: prediction.corridor,
            signalType: prediction.signalType,
            lesson: evaluation.lesson,
            confidence: evaluation.confidence,
            worked: evaluation.worked,
            createdAt: nowIso,
            metadataJson: JSON.stringify({
                predictionId: prediction.predictionId,
                classification: evaluation.classification,
                before,
                after,
                prediction: prediction.prediction,
                recommendation: prediction.recommendation,
            }),
        },
    );
}

export async function evaluateDuePredictionOutcomes(now = new Date()): Promise<{
    evaluatedPredictions: number;
    lessonsWritten: number;
}> {
    await ensureDuckDbSchema();
    const predictions = await listPendingPredictions(now);
    const nowIso = now.toISOString();
    let evaluatedPredictions = 0;
    let lessonsWritten = 0;

    for (const prediction of predictions) {
        const occurredAt = new Date(prediction.occurredAt);

        if (Number.isNaN(occurredAt.getTime())) {
            continue;
        }

        const beforeStart = new Date(occurredAt.getTime() - 5 * 60_000).toISOString();
        const beforeEnd = occurredAt.toISOString();
        const afterStart = new Date(
            occurredAt.getTime() + config.outcomeEvaluatorMinAgeMinutes * 60_000,
        ).toISOString();
        const afterEnd = new Date(
            occurredAt.getTime() + config.outcomeEvaluatorMaxAgeMinutes * 60_000,
        ).toISOString();

        if (nowIso < afterStart) {
            continue;
        }

        const [before, after] = await Promise.all([
            getArrivalWindowSummary(prediction.routeId, beforeStart, beforeEnd),
            getArrivalWindowSummary(prediction.routeId, afterStart, afterEnd),
        ]);
        const evaluation = evaluatePredictionOutcome(before, after);
        const lessonId = randomUUID();

        await insertLesson(prediction, evaluation, lessonId, nowIso, before, after);
        await getMemoryProvider().remember({
            eventType: "prediction_outcome",
            routeId: prediction.routeId,
            corridor: prediction.corridor,
            signalType: prediction.signalType,
            predictionId: prediction.predictionId,
            outcome: evaluation.classification,
            worked: evaluation.worked,
            occurredAt: nowIso,
            lessonId,
            metadata: {
                lesson: evaluation.lesson,
                confidence: evaluation.confidence,
                before,
                after,
            },
        });
        await markPredictionEvaluated(prediction.eventId, nowIso, lessonId);
        evaluatedPredictions += 1;
        lessonsWritten += 1;
    }

    return {
        evaluatedPredictions,
        lessonsWritten,
    };
}
