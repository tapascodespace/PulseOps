import { mkdirSync } from "node:fs";
import path from "node:path";
import {
    DuckDBConnection,
    DuckDBInstance,
    type DuckDBValue,
} from "@duckdb/node-api";
import { config } from "../config";

let schemaPromise: Promise<void> | null = null;

const duckDbDirectory = path.dirname(config.duckDbPath);
mkdirSync(duckDbDirectory, { recursive: true });

export function normalizeDuckDbPath(filePath: string): string {
    return path.resolve(filePath).replace(/\\/g, "/");
}

export function sqlStringLiteral(value: string): string {
    return `'${value.replace(/'/g, "''")}'`;
}

export async function withDuckDbConnection<T>(
    fn: (connection: DuckDBConnection) => Promise<T>,
): Promise<T> {
    const instance = await DuckDBInstance.create(config.duckDbPath);
    const connection = await instance.connect();

    try {
        return await fn(connection);
    } finally {
        try {
            connection.closeSync();
        } finally {
            instance.closeSync();
        }
    }
}

export async function ensureDuckDbSchema(): Promise<void> {
    if (!schemaPromise) {
        schemaPromise = withDuckDbConnection(async (connection) => {
            await connection.run(`
                CREATE TABLE IF NOT EXISTS arrival_snapshots (
                    captured_at TIMESTAMP,
                    route_id VARCHAR,
                    vehicle_id VARCHAR,
                    trip_id VARCHAR,
                    stop_id VARCHAR,
                    stop_name VARCHAR,
                    direction VARCHAR,
                    time_to_station_sec INTEGER,
                    expected_arrival TIMESTAMP
                )
            `);

            await connection.run(`
                CREATE TABLE IF NOT EXISTS route_performance (
                    route_id VARCHAR,
                    period VARCHAR,
                    year_band VARCHAR,
                    ewt_min DOUBLE,
                    mileage_operated_pct DOUBLE,
                    minimum_ewt_standard DOUBLE,
                    minimum_mileage_standard_pct DOUBLE,
                    source VARCHAR
                )
            `);

            await connection.run(`
                ALTER TABLE route_performance
                ADD COLUMN IF NOT EXISTS minimum_mileage_standard_pct DOUBLE
            `);

            await connection.run(`
                CREATE TABLE IF NOT EXISTS qsi_current_quarter (
                    route_id VARCHAR,
                    quarter VARCHAR,
                    report_range VARCHAR,
                    service_class VARCHAR,
                    comparison_metric VARCHAR,
                    comparison_value DOUBLE,
                    scheduled_waiting_time_min DOUBLE,
                    excess_waiting_time_min DOUBLE,
                    average_waiting_time_min DOUBLE,
                    awt_swt_ratio DOUBLE,
                    wait_under_10_pct DOUBLE,
                    wait_10_to_20_pct DOUBLE,
                    wait_20_to_30_pct DOUBLE,
                    wait_over_30_pct DOUBLE,
                    long_gaps_pct DOUBLE,
                    on_time_pct DOUBLE,
                    non_arrival_or_not_linked_pct DOUBLE,
                    early_pct DOUBLE,
                    late_pct DOUBLE,
                    source VARCHAR
                )
            `);

            await connection.run(`
                CREATE TABLE IF NOT EXISTS recorder_jobs (
                    job_id VARCHAR,
                    routes_json VARCHAR,
                    interval_seconds INTEGER,
                    start_at TIMESTAMP,
                    end_at TIMESTAMP,
                    status VARCHAR,
                    notes VARCHAR,
                    last_error VARCHAR,
                    created_at TIMESTAMP,
                    updated_at TIMESTAMP,
                    last_run_at TIMESTAMP,
                    next_run_at TIMESTAMP,
                    stopped_at TIMESTAMP
                )
            `);

            await connection.run(`
                CREATE TABLE IF NOT EXISTS jamcam_cameras (
                    jamcam_id VARCHAR,
                    common_name VARCHAR,
                    lat DOUBLE,
                    lon DOUBLE,
                    available BOOLEAN,
                    image_url VARCHAR,
                    video_url VARCHAR,
                    view VARCHAR,
                    payload_modified_at TIMESTAMP,
                    fetched_at TIMESTAMP,
                    last_seen_at TIMESTAMP,
                    source_json VARCHAR
                )
            `);

            await connection.run(`
                CREATE TABLE IF NOT EXISTS jamcam_telemetry (
                    sampled_at TIMESTAMP,
                    route_id VARCHAR,
                    jamcam_id VARCHAR,
                    telemetry_source VARCHAR,
                    analyzer_version VARCHAR,
                    average_motion_score DOUBLE,
                    stopped_vehicle_ratio DOUBLE,
                    queue_density DOUBLE,
                    junction_blockage_probability DOUBLE,
                    severity VARCHAR,
                    confidence DOUBLE,
                    delay_impact_min INTEGER,
                    fallback_reason VARCHAR,
                    input_modified_at TIMESTAMP,
                    meta_json VARCHAR
                )
            `);

            await connection.run(`
                CREATE INDEX IF NOT EXISTS idx_jamcam_cameras_id
                ON jamcam_cameras (jamcam_id)
            `);

            await connection.run(`
                CREATE INDEX IF NOT EXISTS idx_jamcam_cameras_last_seen_at
                ON jamcam_cameras (last_seen_at)
            `);

            await connection.run(`
                CREATE INDEX IF NOT EXISTS idx_jamcam_telemetry_route_sampled
                ON jamcam_telemetry (route_id, sampled_at)
            `);

            await connection.run(`
                CREATE INDEX IF NOT EXISTS idx_jamcam_telemetry_camera_sampled
                ON jamcam_telemetry (jamcam_id, sampled_at)
            `);

            await connection.run(`
                CREATE TABLE IF NOT EXISTS corridor_signals (
                    prediction_id VARCHAR,
                    route_id VARCHAR,
                    corridor VARCHAR,
                    distance_ahead_km DOUBLE,
                    signal_type VARCHAR,
                    severity VARCHAR,
                    confidence DOUBLE,
                    delay_impact_min INTEGER,
                    source VARCHAR,
                    description VARCHAR,
                    updated_at TIMESTAMP,
                    created_at TIMESTAMP,
                    meta_json VARCHAR
                )
            `);

            await connection.run(`
                CREATE TABLE IF NOT EXISTS agent_memory_events (
                    event_id VARCHAR,
                    event_type VARCHAR,
                    route_id VARCHAR,
                    corridor VARCHAR,
                    camera_id VARCHAR,
                    signal_type VARCHAR,
                    prediction_id VARCHAR,
                    observed_signal VARCHAR,
                    prediction VARCHAR,
                    recommendation VARCHAR,
                    outcome VARCHAR,
                    worked BOOLEAN,
                    occurred_at TIMESTAMP,
                    evaluation_due_at TIMESTAMP,
                    evaluated_at TIMESTAMP,
                    lesson_id VARCHAR,
                    provider VARCHAR,
                    metadata_json VARCHAR
                )
            `);

            await connection.run(`
                CREATE TABLE IF NOT EXISTS agent_lessons (
                    lesson_id VARCHAR,
                    source_event_id VARCHAR,
                    route_id VARCHAR,
                    corridor VARCHAR,
                    camera_id VARCHAR,
                    signal_type VARCHAR,
                    lesson VARCHAR,
                    confidence DOUBLE,
                    worked BOOLEAN,
                    created_at TIMESTAMP,
                    provider VARCHAR,
                    metadata_json VARCHAR
                )
            `);

            await connection.run(`
                CREATE INDEX IF NOT EXISTS idx_corridor_signals_route_updated
                ON corridor_signals (route_id, updated_at)
            `);

            await connection.run(`
                CREATE INDEX IF NOT EXISTS idx_memory_events_prediction
                ON agent_memory_events (prediction_id, event_type)
            `);

            await connection.run(`
                CREATE INDEX IF NOT EXISTS idx_memory_events_route_time
                ON agent_memory_events (route_id, occurred_at)
            `);

            await connection.run(`
                CREATE INDEX IF NOT EXISTS idx_lessons_recall
                ON agent_lessons (route_id, corridor, camera_id, signal_type, created_at)
            `);
        });
    }

    return schemaPromise;
}

export async function duckDbQuery<T extends Record<string, unknown>>(
    sql: string,
    values?: Record<string, DuckDBValue>,
): Promise<T[]> {
    await ensureDuckDbSchema();

    return withDuckDbConnection(async (connection) => {
        const reader = await connection.runAndReadAll(sql, values);
        return reader.getRowObjectsJson() as T[];
    });
}

export async function duckDbExecute(
    sql: string,
    values?: Record<string, DuckDBValue>,
): Promise<void> {
    await ensureDuckDbSchema();

    await withDuckDbConnection(async (connection) => {
        await connection.run(sql, values);
    });
}

export function coerceNumber(value: unknown): number | null {
    if (typeof value === "number" && Number.isFinite(value)) {
        return value;
    }

    if (typeof value === "string" && value.trim()) {
        const parsed = Number(value);
        return Number.isFinite(parsed) ? parsed : null;
    }

    return null;
}

export function coerceString(value: unknown): string | null {
    if (typeof value === "string") {
        return value;
    }

    if (value === null || value === undefined) {
        return null;
    }

    return String(value);
}
