import { mkdirSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { config } from "../config";

export type DelayImportRow = {
    routeId: string;
    sampledAt: string;
    delaySeconds: number;
    direction?: string | null;
    serviceType?: string | null;
    sourceFile: string;
    metaJson?: string | null;
};

export type RouteDelaySummary = {
    routeId: string;
    days: number;
    sampleCount: number;
    avgDelaySeconds: number | null;
    minDelaySeconds: number | null;
    maxDelaySeconds: number | null;
    p50DelaySeconds: number | null;
    p95DelaySeconds: number | null;
    firstSampleAt: string | null;
    lastSampleAt: string | null;
};

export type AverageDelayByRoute = {
    routeId: string;
    avgDelaySeconds: number;
    sampleCount: number;
    firstSampleAt: string;
    lastSampleAt: string;
};

const sqliteDirectory = path.dirname(config.sqlitePath);
mkdirSync(sqliteDirectory, { recursive: true });

const database = new DatabaseSync(config.sqlitePath);

database.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS route_delay_samples (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        route_id TEXT NOT NULL,
        sampled_at TEXT NOT NULL,
        delay_seconds REAL NOT NULL,
        direction TEXT,
        service_type TEXT,
        source_file TEXT NOT NULL,
        meta_json TEXT,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE UNIQUE INDEX IF NOT EXISTS idx_route_delay_samples_identity
        ON route_delay_samples(route_id, sampled_at, source_file);
    CREATE INDEX IF NOT EXISTS idx_route_delay_samples_route_sampled_at
        ON route_delay_samples(route_id, sampled_at);
    CREATE INDEX IF NOT EXISTS idx_route_delay_samples_sampled_at
        ON route_delay_samples(sampled_at);
`);

const insertDelaySampleStatement = database.prepare(`
    INSERT OR IGNORE INTO route_delay_samples (
        route_id,
        sampled_at,
        delay_seconds,
        direction,
        service_type,
        source_file,
        meta_json
    )
    VALUES (?, ?, ?, ?, ?, ?, ?)
`);

function getCutoffIso(days: number): string {
    const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
    return cutoff.toISOString();
}

function roundDelay(value: number | null): number | null {
    return value === null ? null : Number(value.toFixed(2));
}

function calculatePercentile(values: number[], percentile: number): number | null {
    if (values.length === 0) {
        return null;
    }

    const sorted = [...values].sort((left, right) => left - right);
    const position = (sorted.length - 1) * percentile;
    const lower = Math.floor(position);
    const upper = Math.ceil(position);

    if (lower === upper) {
        return roundDelay(sorted[lower]);
    }

    const weight = position - lower;
    const interpolated =
        sorted[lower] + (sorted[upper] - sorted[lower]) * weight;
    return roundDelay(interpolated);
}

export const delayDatabase = {
    path: config.sqlitePath,

    insertDelaySamples(rows: DelayImportRow[]) {
        let inserted = 0;
        let skipped = 0;

        database.exec("BEGIN");

        try {
            for (const row of rows) {
                const result = insertDelaySampleStatement.run(
                    row.routeId,
                    row.sampledAt,
                    row.delaySeconds,
                    row.direction ?? null,
                    row.serviceType ?? null,
                    row.sourceFile,
                    row.metaJson ?? null,
                );

                if (result.changes > 0) {
                    inserted += 1;
                } else {
                    skipped += 1;
                }
            }

            database.exec("COMMIT");
        } catch (error) {
            database.exec("ROLLBACK");
            throw error;
        }

        return {
            inserted,
            skipped,
        };
    },

    getRouteDelaySummary(routeId: string, days: number): RouteDelaySummary {
        const cutoff = getCutoffIso(days);
        const summary = database
            .prepare(`
                SELECT
                    COUNT(*) AS sampleCount,
                    AVG(delay_seconds) AS avgDelaySeconds,
                    MIN(delay_seconds) AS minDelaySeconds,
                    MAX(delay_seconds) AS maxDelaySeconds,
                    MIN(sampled_at) AS firstSampleAt,
                    MAX(sampled_at) AS lastSampleAt
                FROM route_delay_samples
                WHERE route_id = ? AND sampled_at >= ?
            `)
            .get(routeId, cutoff) as
            | {
                  sampleCount: number;
                  avgDelaySeconds: number | null;
                  minDelaySeconds: number | null;
                  maxDelaySeconds: number | null;
                  firstSampleAt: string | null;
                  lastSampleAt: string | null;
              }
            | undefined;

        const rows = database
            .prepare(`
                SELECT delay_seconds
                FROM route_delay_samples
                WHERE route_id = ? AND sampled_at >= ?
                ORDER BY delay_seconds ASC
            `)
            .all(routeId, cutoff) as Array<{ delay_seconds: number }>;

        const values = rows.map((row) => row.delay_seconds);

        return {
            routeId,
            days,
            sampleCount: summary?.sampleCount ?? 0,
            avgDelaySeconds: roundDelay(summary?.avgDelaySeconds ?? null),
            minDelaySeconds: roundDelay(summary?.minDelaySeconds ?? null),
            maxDelaySeconds: roundDelay(summary?.maxDelaySeconds ?? null),
            p50DelaySeconds: calculatePercentile(values, 0.5),
            p95DelaySeconds: calculatePercentile(values, 0.95),
            firstSampleAt: summary?.firstSampleAt ?? null,
            lastSampleAt: summary?.lastSampleAt ?? null,
        };
    },

    getAverageDelayByRoute(days: number, limit: number): AverageDelayByRoute[] {
        const cutoff = getCutoffIso(days);
        const rows = database
            .prepare(`
                SELECT
                    route_id AS routeId,
                    AVG(delay_seconds) AS avgDelaySeconds,
                    COUNT(*) AS sampleCount,
                    MIN(sampled_at) AS firstSampleAt,
                    MAX(sampled_at) AS lastSampleAt
                FROM route_delay_samples
                WHERE sampled_at >= ?
                GROUP BY route_id
                HAVING COUNT(*) > 0
                ORDER BY avgDelaySeconds DESC, routeId ASC
                LIMIT ?
            `)
            .all(cutoff, limit) as Array<{
                routeId: string;
                avgDelaySeconds: number;
                sampleCount: number;
                firstSampleAt: string;
                lastSampleAt: string;
            }>;

        return rows.map((row) => ({
            ...row,
            avgDelaySeconds: roundDelay(row.avgDelaySeconds) ?? 0,
        }));
    },
};
