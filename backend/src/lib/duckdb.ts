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
