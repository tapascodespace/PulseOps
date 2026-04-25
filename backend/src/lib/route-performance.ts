import { readFileSync } from "node:fs";
import {
    coerceNumber,
    coerceString,
    duckDbExecute,
    duckDbQuery,
    ensureDuckDbSchema,
} from "./duckdb";

export type RoutePerformanceRow = {
    routeId: string;
    period: string;
    yearBand: string;
    ewtMin: number | null;
    mileageOperatedPct: number | null;
    minimumEwtStandard: number | null;
    minimumMileageStandardPct: number | null;
    source: string | null;
};

type ParsedRoutePerformanceRow = {
    routeId: string;
    period: string;
    yearBand: string;
    ewtMin: number | null;
    mileageOperatedPct: number | null;
    minimumEwtStandard: number | null;
    minimumMileageStandardPct: number | null;
    source: string;
};

const CANONICAL_HEADERS = [
    "route_id",
    "period",
    "year_band",
    "ewt_min",
    "mileage_operated_pct",
    "minimum_ewt_standard",
    "minimum_mileage_standard_pct",
    "source",
] as const;

const LEGACY_HEADERS = [
    "route_id",
    "period",
    "year_band",
    "ewt_min",
    "mileage_operated_pct",
    "minimum_ewt_standard",
    "source",
] as const;

function periodSortSql(columnName: string): string {
    return `
        CASE ${columnName}
            WHEN 'P11' THEN 1
            WHEN 'P12' THEN 2
            WHEN 'P13' THEN 3
            WHEN 'P1' THEN 4
            WHEN 'P2' THEN 5
            WHEN 'P3' THEN 6
            WHEN 'P4' THEN 7
            WHEN 'P5' THEN 8
            WHEN 'P6' THEN 9
            WHEN 'P7' THEN 10
            WHEN 'P8' THEN 11
            WHEN 'P9' THEN 12
            WHEN 'P10' THEN 13
            ELSE 999
        END
    `;
}

function parseCsvLine(line: string): string[] {
    const values: string[] = [];
    let current = "";
    let inQuotes = false;

    for (let index = 0; index < line.length; index += 1) {
        const character = line[index];
        const nextCharacter = line[index + 1];

        if (character === '"') {
            if (inQuotes && nextCharacter === '"') {
                current += '"';
                index += 1;
                continue;
            }

            inQuotes = !inQuotes;
            continue;
        }

        if (character === "," && !inQuotes) {
            values.push(current.trim());
            current = "";
            continue;
        }

        current += character;
    }

    values.push(current.trim());
    return values;
}

function parseOptionalNumber(value: string | undefined): number | null {
    if (!value) {
        return null;
    }

    const normalized = value.trim();

    if (!normalized) {
        return null;
    }

    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : null;
}

function parseRoutePerformanceFile(filePath: string): ParsedRoutePerformanceRow[] {
    const file = readFileSync(filePath, "utf8");
    const lines = file
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);

    if (lines.length < 2) {
        return [];
    }

    const [headerLine, ...dataLines] = lines;
    const headers = parseCsvLine(headerLine);
    const hasCanonicalHeader = headers.join(",") === CANONICAL_HEADERS.join(",");
    const hasLegacyHeader = headers.join(",") === LEGACY_HEADERS.join(",");

    if (!hasCanonicalHeader && !hasLegacyHeader) {
        throw new Error(
            "Route performance CSV must use the expected header row: route_id,period,year_band,ewt_min,mileage_operated_pct,minimum_ewt_standard,minimum_mileage_standard_pct,source",
        );
    }

    return dataLines.flatMap((line) => {
        const columns = parseCsvLine(line);

        if (columns.length !== headers.length) {
            return [];
        }

        const routeId = columns[0]?.trim();
        const period = columns[1]?.trim();
        const yearBand = columns[2]?.trim();

        if (!routeId || !period || !yearBand) {
            return [];
        }

        return [
            {
                routeId,
                period,
                yearBand,
                ewtMin: parseOptionalNumber(columns[3]),
                mileageOperatedPct: parseOptionalNumber(columns[4]),
                minimumEwtStandard: parseOptionalNumber(columns[5]),
                minimumMileageStandardPct: hasCanonicalHeader
                    ? parseOptionalNumber(columns[6])
                    : null,
                source: hasCanonicalHeader
                    ? columns[7]?.trim() || "tfl_route_report"
                    : columns[6]?.trim() || "tfl_route_report",
            },
        ];
    });
}

export async function importRoutePerformanceCsv(filePath: string): Promise<{
    filePath: string;
    importedRows: number;
}> {
    await ensureDuckDbSchema();
    const rows = parseRoutePerformanceFile(filePath);

    for (const row of rows) {
        await duckDbExecute(
            `
                DELETE FROM route_performance
                WHERE route_id = $routeId
                  AND period = $period
                  AND year_band = $yearBand
                  AND source = $source
            `,
            {
                routeId: row.routeId,
                period: row.period,
                yearBand: row.yearBand,
                source: row.source,
            },
        );

        await duckDbExecute(
            `
                INSERT INTO route_performance (
                    route_id,
                    period,
                    year_band,
                    ewt_min,
                    mileage_operated_pct,
                    minimum_ewt_standard,
                    minimum_mileage_standard_pct,
                    source
                )
                VALUES (
                    $routeId,
                    $period,
                    $yearBand,
                    $ewtMin,
                    $mileageOperatedPct,
                    $minimumEwtStandard,
                    $minimumMileageStandardPct,
                    $source
                )
            `,
            {
                routeId: row.routeId,
                period: row.period,
                yearBand: row.yearBand,
                ewtMin: row.ewtMin,
                mileageOperatedPct: row.mileageOperatedPct,
                minimumEwtStandard: row.minimumEwtStandard,
                minimumMileageStandardPct: row.minimumMileageStandardPct,
                source: row.source,
            },
        );
    }

    const countRows = await duckDbQuery<{ count: unknown }>(`
        SELECT COUNT(*) AS count
        FROM route_performance
    `);

    return {
        filePath,
        importedRows: coerceNumber(countRows[0]?.count) ?? 0,
    };
}

export async function getRoutePerformance(
    routeId: string,
): Promise<RoutePerformanceRow[]> {
    const rows = await duckDbQuery<Record<string, unknown>>(
        `
            WITH ranked_rows AS (
                SELECT
                    route_id AS routeId,
                    period AS period,
                    year_band AS yearBand,
                    ewt_min AS ewtMin,
                    mileage_operated_pct AS mileageOperatedPct,
                    minimum_ewt_standard AS minimumEwtStandard,
                    minimum_mileage_standard_pct AS minimumMileageStandardPct,
                    source AS source,
                    ROW_NUMBER() OVER (
                        PARTITION BY route_id, period, year_band
                        ORDER BY
                            CASE source
                                WHEN 'tfl_route_report_pdf' THEN 1
                                WHEN 'tfl_route_report' THEN 2
                                ELSE 999
                            END ASC
                    ) AS sourceRank
                FROM route_performance
                WHERE route_id = $routeId
            )
            SELECT
                routeId,
                period,
                yearBand,
                ewtMin,
                mileageOperatedPct,
                minimumEwtStandard,
                minimumMileageStandardPct,
                source
            FROM ranked_rows
            WHERE sourceRank = 1
            ORDER BY yearBand DESC, ${periodSortSql("period")} DESC
        `,
        { routeId },
    );

    return rows.map((row) => ({
        routeId,
        period: coerceString(row.period) ?? "",
        yearBand: coerceString(row.yearBand) ?? "",
        ewtMin: coerceNumber(row.ewtMin),
        mileageOperatedPct: coerceNumber(row.mileageOperatedPct),
        minimumEwtStandard: coerceNumber(row.minimumEwtStandard),
        minimumMileageStandardPct: coerceNumber(row.minimumMileageStandardPct),
        source: coerceString(row.source),
    }));
}
