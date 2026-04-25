import { existsSync, mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import AdmZip from "adm-zip";
import {
    coerceString,
    duckDbQuery,
    ensureDuckDbSchema,
    normalizeDuckDbPath,
    sqlStringLiteral,
    withDuckDbConnection,
} from "./duckdb";

const REQUIRED_GTFS_FILES = [
    "routes.txt",
    "trips.txt",
    "stop_times.txt",
    "stops.txt",
    "calendar.txt",
    "calendar_dates.txt",
] as const;

type GtfsTableFile = (typeof REQUIRED_GTFS_FILES)[number];

function gtfsTableName(fileName: GtfsTableFile): string {
    return `gtfs_${fileName.replace(".txt", "")}`;
}

function assertGtfsDirectory(directory: string): void {
    for (const fileName of REQUIRED_GTFS_FILES) {
        if (!existsSync(path.join(directory, fileName))) {
            throw new Error(`Missing GTFS file: ${fileName}`);
        }
    }
}

async function importGtfsDirectory(directory: string): Promise<void> {
    await ensureDuckDbSchema();

    await withDuckDbConnection(async (connection) => {
        for (const fileName of REQUIRED_GTFS_FILES) {
            const filePath = normalizeDuckDbPath(path.join(directory, fileName));
            const tableName = gtfsTableName(fileName);

            await connection.run(`
                CREATE OR REPLACE TABLE ${tableName} AS
                SELECT *
                FROM read_csv_auto(
                    ${sqlStringLiteral(filePath)},
                    HEADER = TRUE,
                    AUTO_DETECT = TRUE,
                    ALL_VARCHAR = TRUE,
                    DELIM = ',',
                    QUOTE = '"',
                    ESCAPE = '"'
                )
            `);
        }
    });
}

export async function importGtfsFromPath(inputPath: string): Promise<{
    sourcePath: string;
    importedTables: string[];
}> {
    const resolved = path.resolve(inputPath);

    if (!existsSync(resolved)) {
        throw new Error(`GTFS path not found: ${resolved}`);
    }

    const importedTables = REQUIRED_GTFS_FILES.map(gtfsTableName);

    if (resolved.toLowerCase().endsWith(".zip")) {
        const tempDirectory = mkdtempSync(path.join(os.tmpdir(), "pulseops-gtfs-"));

        try {
            const zip = new AdmZip(resolved);
            zip.extractAllTo(tempDirectory, true);
            assertGtfsDirectory(tempDirectory);
            await importGtfsDirectory(tempDirectory);
        } finally {
            rmSync(tempDirectory, { recursive: true, force: true });
        }
    } else {
        assertGtfsDirectory(resolved);
        await importGtfsDirectory(resolved);
    }

    return {
        sourcePath: resolved,
        importedTables,
    };
}

export async function getGtfsRouteStops(routeId: string): Promise<
    Array<{
        routeLabel: string | null;
        tripId: string | null;
        stopSequence: string | null;
        stopId: string | null;
        stopName: string | null;
        stopLat: string | null;
        stopLon: string | null;
        arrivalTime: string | null;
        departureTime: string | null;
    }>
> {
    const rows = await duckDbQuery<Record<string, unknown>>(
        `
            WITH matched_routes AS (
                SELECT route_id, route_short_name, route_long_name
                FROM gtfs_routes
                WHERE route_id = $routeId
                   OR route_short_name = $routeId
                   OR route_long_name = $routeId
            ),
            selected_trip AS (
                SELECT trip_id, route_id
                FROM gtfs_trips
                WHERE route_id IN (SELECT route_id FROM matched_routes)
                ORDER BY trip_id
                LIMIT 1
            )
            SELECT
                COALESCE(r.route_short_name, r.route_long_name, r.route_id) AS routeLabel,
                st.trip_id AS tripId,
                st.stop_sequence AS stopSequence,
                s.stop_id AS stopId,
                s.stop_name AS stopName,
                s.stop_lat AS stopLat,
                s.stop_lon AS stopLon,
                st.arrival_time AS arrivalTime,
                st.departure_time AS departureTime
            FROM selected_trip t
            JOIN gtfs_routes r
                ON r.route_id = t.route_id
            JOIN gtfs_stop_times st
                ON st.trip_id = t.trip_id
            JOIN gtfs_stops s
                ON s.stop_id = st.stop_id
            ORDER BY TRY_CAST(st.stop_sequence AS INTEGER), st.stop_sequence
        `,
        { routeId },
    );

    return rows.map((row) => ({
        routeLabel: coerceString(row.routeLabel),
        tripId: coerceString(row.tripId),
        stopSequence: coerceString(row.stopSequence),
        stopId: coerceString(row.stopId),
        stopName: coerceString(row.stopName),
        stopLat: coerceString(row.stopLat),
        stopLon: coerceString(row.stopLon),
        arrivalTime: coerceString(row.arrivalTime),
        departureTime: coerceString(row.departureTime),
    }));
}

export async function listGtfsRouteShortNames(): Promise<string[]> {
    const rows = await duckDbQuery<Record<string, unknown>>(`
        SELECT route_short_name AS routeShortName
        FROM gtfs_routes
        WHERE route_short_name IS NOT NULL
          AND TRIM(route_short_name) <> ''
        GROUP BY route_short_name
        ORDER BY route_short_name
    `);

    return rows
        .map((row) => coerceString(row.routeShortName)?.trim() ?? "")
        .filter(Boolean);
}
