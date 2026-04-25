import { randomUUID } from "node:crypto";
import { config } from "../config";
import {
    coerceNumber,
    coerceString,
    duckDbExecute,
    duckDbQuery,
    ensureDuckDbSchema,
    withDuckDbConnection,
} from "./duckdb";
import { TflPrediction, tflClient } from "./tfl";

export type RecorderJobStatus = "active" | "paused" | "stopped";

export type RecorderJob = {
    jobId: string;
    routes: string[];
    intervalSeconds: number;
    startAt: string;
    endAt: string | null;
    status: RecorderJobStatus;
    notes: string | null;
    lastError: string | null;
    createdAt: string;
    updatedAt: string;
    lastRunAt: string | null;
    nextRunAt: string | null;
    stoppedAt: string | null;
};

export type CreateRecorderJobInput = {
    routes: string[];
    intervalSeconds?: number;
    startAt?: string;
    endAt?: string | null;
    notes?: string;
};

const VALID_ROUTE_ID = /^[A-Za-z0-9_-]+$/;

function uniqueRoutes(routes: string[]): string[] {
    return [
        ...new Set(
            routes
                .map((route) => route.trim())
                .filter((route) => route && VALID_ROUTE_ID.test(route)),
        ),
    ];
}

function parseTimestamp(value: string | undefined, fallback: Date): string {
    if (!value) {
        return fallback.toISOString();
    }

    const parsed = new Date(value);

    if (Number.isNaN(parsed.getTime())) {
        throw new Error(`Invalid timestamp: ${value}`);
    }

    return parsed.toISOString();
}

function parseOptionalTimestamp(value?: string | null): string | null {
    if (!value) {
        return null;
    }

    const parsed = new Date(value);

    if (Number.isNaN(parsed.getTime())) {
        throw new Error(`Invalid timestamp: ${value}`);
    }

    return parsed.toISOString();
}

function parseInterval(value?: number): number {
    const interval = value ?? config.defaultRecorderIntervalSeconds;

    if (!Number.isInteger(interval) || interval < 15 || interval > 3600) {
        throw new Error("intervalSeconds must be between 15 and 3600");
    }

    return interval;
}

function mapJobRow(row: Record<string, unknown>): RecorderJob {
    const routesJson = coerceString(row.routesJson) ?? "[]";
    const routes = JSON.parse(routesJson) as string[];

    return {
        jobId: coerceString(row.jobId) ?? "",
        routes: Array.isArray(routes) ? routes : [],
        intervalSeconds: coerceNumber(row.intervalSeconds) ?? 0,
        startAt: coerceString(row.startAt) ?? new Date(0).toISOString(),
        endAt: coerceString(row.endAt),
        status: (coerceString(row.status) as RecorderJobStatus | null) ?? "paused",
        notes: coerceString(row.notes),
        lastError: coerceString(row.lastError),
        createdAt: coerceString(row.createdAt) ?? new Date(0).toISOString(),
        updatedAt: coerceString(row.updatedAt) ?? new Date(0).toISOString(),
        lastRunAt: coerceString(row.lastRunAt),
        nextRunAt: coerceString(row.nextRunAt),
        stoppedAt: coerceString(row.stoppedAt),
    };
}

async function insertArrivalSnapshots(
    routeId: string,
    capturedAt: string,
    predictions: TflPrediction[],
): Promise<number> {
    await withDuckDbConnection(async (connection) => {
        for (const prediction of predictions) {
            await connection.run(
                `
                    INSERT INTO arrival_snapshots (
                        captured_at,
                        route_id,
                        vehicle_id,
                        trip_id,
                        stop_id,
                        stop_name,
                        direction,
                        time_to_station_sec,
                        expected_arrival
                    )
                    VALUES (
                        $capturedAt,
                        $routeId,
                        $vehicleId,
                        $tripId,
                        $stopId,
                        $stopName,
                        $direction,
                        $timeToStationSec,
                        $expectedArrival
                    )
                `,
                {
                    capturedAt,
                    routeId,
                    vehicleId: prediction.vehicleId ?? null,
                    tripId: prediction.tripId ?? null,
                    stopId: prediction.naptanId ?? null,
                    stopName: prediction.stationName ?? null,
                    direction: prediction.direction ?? null,
                    timeToStationSec: prediction.timeToStation ?? null,
                    expectedArrival: prediction.expectedArrival ?? null,
                },
            );
        }
    });

    return predictions.length;
}

export async function listRecorderJobs(): Promise<RecorderJob[]> {
    await ensureDuckDbSchema();

    const rows = await duckDbQuery<Record<string, unknown>>(`
        SELECT
            job_id AS jobId,
            routes_json AS routesJson,
            interval_seconds AS intervalSeconds,
            start_at AS startAt,
            end_at AS endAt,
            status AS status,
            notes AS notes,
            last_error AS lastError,
            created_at AS createdAt,
            updated_at AS updatedAt,
            last_run_at AS lastRunAt,
            next_run_at AS nextRunAt,
            stopped_at AS stoppedAt
        FROM recorder_jobs
        ORDER BY created_at DESC
    `);

    return rows.map(mapJobRow);
}

export async function getRecorderJob(jobId: string): Promise<RecorderJob | null> {
    const rows = await duckDbQuery<Record<string, unknown>>(
        `
            SELECT
                job_id AS jobId,
                routes_json AS routesJson,
                interval_seconds AS intervalSeconds,
                start_at AS startAt,
                end_at AS endAt,
                status AS status,
                notes AS notes,
                last_error AS lastError,
                created_at AS createdAt,
                updated_at AS updatedAt,
                last_run_at AS lastRunAt,
                next_run_at AS nextRunAt,
                stopped_at AS stoppedAt
            FROM recorder_jobs
            WHERE job_id = $jobId
            LIMIT 1
        `,
        { jobId },
    );

    return rows[0] ? mapJobRow(rows[0]) : null;
}

export async function createRecorderJob(
    input: CreateRecorderJobInput,
): Promise<RecorderJob> {
    await ensureDuckDbSchema();

    const routes = uniqueRoutes(input.routes);

    if (!routes.length) {
        throw new Error("At least one route is required");
    }

    const now = new Date();
    const intervalSeconds = parseInterval(input.intervalSeconds);
    const startAt = parseTimestamp(input.startAt, now);
    const endAt = parseOptionalTimestamp(input.endAt);

    if (endAt && endAt <= startAt) {
        throw new Error("endAt must be after startAt");
    }

    const jobId = randomUUID();
    const nowIso = now.toISOString();

    await duckDbExecute(
        `
            INSERT INTO recorder_jobs (
                job_id,
                routes_json,
                interval_seconds,
                start_at,
                end_at,
                status,
                notes,
                last_error,
                created_at,
                updated_at,
                last_run_at,
                next_run_at,
                stopped_at
            )
            VALUES (
                $jobId,
                $routesJson,
                $intervalSeconds,
                $startAt,
                $endAt,
                'active',
                $notes,
                NULL,
                $createdAt,
                $updatedAt,
                NULL,
                $nextRunAt,
                NULL
            )
        `,
        {
            jobId,
            routesJson: JSON.stringify(routes),
            intervalSeconds,
            startAt,
            endAt,
            notes: input.notes?.trim() || null,
            createdAt: nowIso,
            updatedAt: nowIso,
            nextRunAt: startAt,
        },
    );

    const job = await getRecorderJob(jobId);

    if (!job) {
        throw new Error("Failed to create recorder job");
    }

    return job;
}

export async function updateRecorderJobStatus(
    jobId: string,
    status: RecorderJobStatus,
): Promise<RecorderJob | null> {
    const existing = await getRecorderJob(jobId);

    if (!existing) {
        return null;
    }

    const nowIso = new Date().toISOString();
    const nextRunAt =
        status === "active"
            ? existing.nextRunAt ?? existing.startAt ?? nowIso
            : existing.nextRunAt;

    await duckDbExecute(
        `
            UPDATE recorder_jobs
            SET
                status = $status,
                updated_at = $updatedAt,
                stopped_at = $stoppedAt,
                next_run_at = $nextRunAt
            WHERE job_id = $jobId
        `,
        {
            jobId,
            status,
            updatedAt: nowIso,
            stoppedAt: status === "stopped" ? nowIso : null,
            nextRunAt,
        },
    );

    return getRecorderJob(jobId);
}

export async function runDueRecorderJobs(): Promise<{
    processedJobs: number;
    insertedSnapshots: number;
}> {
    await ensureDuckDbSchema();

    const now = new Date();
    const nowIso = now.toISOString();
    const rows = await duckDbQuery<Record<string, unknown>>(
        `
            SELECT
                job_id AS jobId,
                routes_json AS routesJson,
                interval_seconds AS intervalSeconds,
                start_at AS startAt,
                end_at AS endAt,
                status AS status,
                notes AS notes,
                last_error AS lastError,
                created_at AS createdAt,
                updated_at AS updatedAt,
                last_run_at AS lastRunAt,
                next_run_at AS nextRunAt,
                stopped_at AS stoppedAt
            FROM recorder_jobs
            WHERE status = 'active'
              AND next_run_at IS NOT NULL
              AND next_run_at <= $now
              AND (end_at IS NULL OR end_at >= $now)
            ORDER BY next_run_at ASC
        `,
        { now: nowIso },
    );

    let processedJobs = 0;
    let insertedSnapshots = 0;

    for (const row of rows) {
        const job = mapJobRow(row);

        try {
            let insertedForJob = 0;

            for (const routeId of job.routes) {
                const arrivals = await tflClient.getRouteArrivals(routeId);
                insertedForJob += await insertArrivalSnapshots(routeId, nowIso, arrivals);
            }

            processedJobs += 1;
            insertedSnapshots += insertedForJob;

            const nextRun = new Date(now.getTime() + job.intervalSeconds * 1000);

            await duckDbExecute(
                `
                    UPDATE recorder_jobs
                    SET
                        last_error = NULL,
                        updated_at = $updatedAt,
                        last_run_at = $lastRunAt,
                        next_run_at = $nextRunAt
                    WHERE job_id = $jobId
                `,
                {
                    jobId: job.jobId,
                    updatedAt: nowIso,
                    lastRunAt: nowIso,
                    nextRunAt:
                        job.endAt && nextRun.toISOString() > job.endAt
                            ? null
                            : nextRun.toISOString(),
                },
            );

            if (job.endAt && nowIso >= job.endAt) {
                await updateRecorderJobStatus(job.jobId, "stopped");
            }
        } catch (error) {
            await duckDbExecute(
                `
                    UPDATE recorder_jobs
                    SET
                        last_error = $lastError,
                        updated_at = $updatedAt,
                        next_run_at = $nextRunAt
                    WHERE job_id = $jobId
                `,
                {
                    jobId: job.jobId,
                    lastError:
                        error instanceof Error ? error.message : "Unexpected worker error",
                    updatedAt: nowIso,
                    nextRunAt: new Date(
                        now.getTime() + job.intervalSeconds * 1000,
                    ).toISOString(),
                },
            );
        }
    }

    return {
        processedJobs,
        insertedSnapshots,
    };
}
