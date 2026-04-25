import { readFileSync } from "node:fs";
import path from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import {
    coerceNumber,
    coerceString,
    duckDbExecute,
    duckDbQuery,
    ensureDuckDbSchema,
} from "./duckdb";

type PdfTextItem = {
    str: string;
    x: number;
    y: number;
};

export type QsiCurrentQuarterServiceClass =
    | "high_frequency"
    | "low_frequency";

export type QsiCurrentQuarterRow = {
    routeId: string;
    quarter: string;
    reportRange: string;
    serviceClass: QsiCurrentQuarterServiceClass;
    comparisonMetric: "ewt" | "on_time_pct";
    comparisonValue: number | null;
    scheduledWaitingTimeMin: number | null;
    excessWaitingTimeMin: number | null;
    averageWaitingTimeMin: number | null;
    awtSwtRatio: number | null;
    waitUnder10Pct: number | null;
    wait10To20Pct: number | null;
    wait20To30Pct: number | null;
    waitOver30Pct: number | null;
    longGapsPct: number | null;
    onTimePct: number | null;
    nonArrivalOrNotLinkedPct: number | null;
    earlyPct: number | null;
    latePct: number | null;
    source: string;
};

type ParseState = {
    quarter: string | null;
    reportRange: string | null;
    serviceClass: QsiCurrentQuarterServiceClass | null;
};

function collapseWhitespace(value: string): string {
    return value.replace(/\s+/g, " ").trim();
}

function isPositionedTextItem(
    item: unknown,
): item is { str: string; transform: number[] } {
    if (!item || typeof item !== "object") {
        return false;
    }

    const candidate = item as { str?: unknown; transform?: unknown };
    return typeof candidate.str === "string" && Array.isArray(candidate.transform);
}

function groupRows(items: PdfTextItem[], yTolerance = 2): string[] {
    const rows: Array<{ y: number; items: PdfTextItem[] }> = [];

    for (const item of items) {
        const text = collapseWhitespace(item.str);

        if (!text) {
            continue;
        }

        const existing = rows.find((row) => Math.abs(row.y - item.y) <= yTolerance);

        if (existing) {
            existing.items.push({ ...item, str: text });
            continue;
        }

        rows.push({ y: item.y, items: [{ ...item, str: text }] });
    }

    return rows
        .sort((left, right) => right.y - left.y)
        .map((row) =>
            row.items
                .sort((left, right) => left.x - right.x)
                .map((item) => item.str)
                .join(" | "),
        )
        .map(collapseWhitespace)
        .filter(Boolean);
}

async function getPageLines(page: {
    getTextContent(): Promise<{ items: unknown[] }>;
}): Promise<string[]> {
    const text = await page.getTextContent();
    const items = text.items.reduce<PdfTextItem[]>((result, item) => {
        if (!isPositionedTextItem(item)) {
            return result;
        }

        result.push({
            str: item.str,
            x: item.transform[4] ?? 0,
            y: item.transform[5] ?? 0,
        });
        return result;
    }, []);

    return groupRows(items);
}

function parseQuarter(lines: string[], previous: ParseState): ParseState {
    const next = { ...previous };

    for (const line of lines) {
        if (line.startsWith("Quarter ")) {
            next.quarter = line;
        } else if (/^\d{1,2}\s+\w+\s+\d{4}\s+to\s+\d{1,2}\s+\w+\s+\d{4}$/i.test(line)) {
            next.reportRange = line;
        } else if (/Quality of Service Indicators for High Frequency/i.test(line)) {
            next.serviceClass = "high_frequency";
        } else if (/Quality of Service Indicators for Low Frequency/i.test(line)) {
            next.serviceClass = "low_frequency";
        }
    }

    return next;
}

function parseMetricToken(token: string): number | null {
    const normalized = token.trim().toLowerCase();

    if (!normalized || normalized === "n/a") {
        return null;
    }

    const parsed = Number(normalized);
    return Number.isFinite(parsed) ? parsed : null;
}

function isQuarterlyDataRow(
    line: string,
    serviceClass: QsiCurrentQuarterServiceClass,
): boolean {
    const tokens = line.split("|").map((token) => collapseWhitespace(token)).filter(Boolean);
    const expectedLength = serviceClass === "high_frequency" ? 11 : 6;

    if (tokens.length !== expectedLength) {
        return false;
    }

    if (!/^[A-Za-z0-9_-]+$/.test(tokens[0]) || /^Route$/i.test(tokens[0])) {
        return false;
    }

    return tokens.slice(1).every((token) => token.toLowerCase() === "n/a" || /^-?\d+(?:\.\d+)?$/.test(token));
}

function parseQuarterlyDataRow(
    line: string,
    state: ParseState,
): QsiCurrentQuarterRow | null {
    if (!state.quarter || !state.reportRange || !state.serviceClass) {
        return null;
    }

    const tokens = line.split("|").map((token) => collapseWhitespace(token)).filter(Boolean);
    const routeId = tokens[0];

    if (state.serviceClass === "high_frequency") {
        return {
            routeId,
            quarter: state.quarter,
            reportRange: state.reportRange,
            serviceClass: state.serviceClass,
            comparisonMetric: "ewt",
            comparisonValue: parseMetricToken(tokens[3]),
            scheduledWaitingTimeMin: parseMetricToken(tokens[1]),
            excessWaitingTimeMin: parseMetricToken(tokens[2]),
            averageWaitingTimeMin: parseMetricToken(tokens[4]),
            awtSwtRatio: parseMetricToken(tokens[5]),
            waitUnder10Pct: parseMetricToken(tokens[6]),
            wait10To20Pct: parseMetricToken(tokens[7]),
            wait20To30Pct: parseMetricToken(tokens[8]),
            waitOver30Pct: parseMetricToken(tokens[9]),
            longGapsPct: parseMetricToken(tokens[10]),
            onTimePct: null,
            nonArrivalOrNotLinkedPct: null,
            earlyPct: null,
            latePct: null,
            source: "tfl_qsi_current_quarter_pdf",
        };
    }

    return {
        routeId,
        quarter: state.quarter,
        reportRange: state.reportRange,
        serviceClass: state.serviceClass,
        comparisonMetric: "on_time_pct",
        comparisonValue: parseMetricToken(tokens[2]),
        scheduledWaitingTimeMin: null,
        excessWaitingTimeMin: null,
        averageWaitingTimeMin: null,
        awtSwtRatio: null,
        waitUnder10Pct: null,
        wait10To20Pct: null,
        wait20To30Pct: null,
        waitOver30Pct: null,
        longGapsPct: null,
        onTimePct: parseMetricToken(tokens[1]),
        nonArrivalOrNotLinkedPct: parseMetricToken(tokens[3]),
        earlyPct: parseMetricToken(tokens[4]),
        latePct: parseMetricToken(tokens[5]),
        source: "tfl_qsi_current_quarter_pdf",
    };
}

export async function parseQsiCurrentQuarterPdf(filePath: string): Promise<{
    filePath: string;
    pageCount: number;
    rowCount: number;
    rows: QsiCurrentQuarterRow[];
}> {
    const resolvedFilePath = path.resolve(filePath);
    const data = new Uint8Array(readFileSync(resolvedFilePath));
    const document = await getDocument({
        data,
        useWorkerFetch: false,
        isEvalSupported: false,
        useSystemFonts: true,
    }).promise;

    const rows: QsiCurrentQuarterRow[] = [];
    let state: ParseState = {
        quarter: null,
        reportRange: null,
        serviceClass: null,
    };

    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
        const page = await document.getPage(pageNumber);
        const lines = await getPageLines(page);
        state = parseQuarter(lines, state);

        if (!state.serviceClass) {
            continue;
        }

        for (const line of lines) {
            if (!isQuarterlyDataRow(line, state.serviceClass)) {
                continue;
            }

            const row = parseQuarterlyDataRow(line, state);

            if (row) {
                rows.push(row);
            }
        }
    }

    return {
        filePath: resolvedFilePath,
        pageCount: document.numPages,
        rowCount: rows.length,
        rows,
    };
}

export async function importQsiCurrentQuarterPdf(filePath: string): Promise<{
    filePath: string;
    pageCount: number;
    importedRows: number;
}> {
    await ensureDuckDbSchema();
    const parsed = await parseQsiCurrentQuarterPdf(filePath);

    for (const row of parsed.rows) {
        await duckDbExecute(
            `
                DELETE FROM qsi_current_quarter
                WHERE route_id = $routeId
                  AND quarter = $quarter
                  AND report_range = $reportRange
                  AND service_class = $serviceClass
                  AND source = $source
            `,
            {
                routeId: row.routeId,
                quarter: row.quarter,
                reportRange: row.reportRange,
                serviceClass: row.serviceClass,
                source: row.source,
            },
        );

        await duckDbExecute(
            `
                INSERT INTO qsi_current_quarter (
                    route_id,
                    quarter,
                    report_range,
                    service_class,
                    comparison_metric,
                    comparison_value,
                    scheduled_waiting_time_min,
                    excess_waiting_time_min,
                    average_waiting_time_min,
                    awt_swt_ratio,
                    wait_under_10_pct,
                    wait_10_to_20_pct,
                    wait_20_to_30_pct,
                    wait_over_30_pct,
                    long_gaps_pct,
                    on_time_pct,
                    non_arrival_or_not_linked_pct,
                    early_pct,
                    late_pct,
                    source
                )
                VALUES (
                    $routeId,
                    $quarter,
                    $reportRange,
                    $serviceClass,
                    $comparisonMetric,
                    $comparisonValue,
                    $scheduledWaitingTimeMin,
                    $excessWaitingTimeMin,
                    $averageWaitingTimeMin,
                    $awtSwtRatio,
                    $waitUnder10Pct,
                    $wait10To20Pct,
                    $wait20To30Pct,
                    $waitOver30Pct,
                    $longGapsPct,
                    $onTimePct,
                    $nonArrivalOrNotLinkedPct,
                    $earlyPct,
                    $latePct,
                    $source
                )
            `,
            {
                routeId: row.routeId,
                quarter: row.quarter,
                reportRange: row.reportRange,
                serviceClass: row.serviceClass,
                comparisonMetric: row.comparisonMetric,
                comparisonValue: row.comparisonValue,
                scheduledWaitingTimeMin: row.scheduledWaitingTimeMin,
                excessWaitingTimeMin: row.excessWaitingTimeMin,
                averageWaitingTimeMin: row.averageWaitingTimeMin,
                awtSwtRatio: row.awtSwtRatio,
                waitUnder10Pct: row.waitUnder10Pct,
                wait10To20Pct: row.wait10To20Pct,
                wait20To30Pct: row.wait20To30Pct,
                waitOver30Pct: row.waitOver30Pct,
                longGapsPct: row.longGapsPct,
                onTimePct: row.onTimePct,
                nonArrivalOrNotLinkedPct: row.nonArrivalOrNotLinkedPct,
                earlyPct: row.earlyPct,
                latePct: row.latePct,
                source: row.source,
            },
        );
    }

    const countRows = await duckDbQuery<{ count: unknown }>(`
        SELECT COUNT(*) AS count
        FROM qsi_current_quarter
    `);

    return {
        filePath: parsed.filePath,
        pageCount: parsed.pageCount,
        importedRows: coerceNumber(countRows[0]?.count) ?? 0,
    };
}

export async function getQsiCurrentQuarterByRoute(
    routeId: string,
): Promise<QsiCurrentQuarterRow[]> {
    const rows = await duckDbQuery<Record<string, unknown>>(
        `
            SELECT
                route_id AS routeId,
                quarter AS quarter,
                report_range AS reportRange,
                service_class AS serviceClass,
                comparison_metric AS comparisonMetric,
                comparison_value AS comparisonValue,
                scheduled_waiting_time_min AS scheduledWaitingTimeMin,
                excess_waiting_time_min AS excessWaitingTimeMin,
                average_waiting_time_min AS averageWaitingTimeMin,
                awt_swt_ratio AS awtSwtRatio,
                wait_under_10_pct AS waitUnder10Pct,
                wait_10_to_20_pct AS wait10To20Pct,
                wait_20_to_30_pct AS wait20To30Pct,
                wait_over_30_pct AS waitOver30Pct,
                long_gaps_pct AS longGapsPct,
                on_time_pct AS onTimePct,
                non_arrival_or_not_linked_pct AS nonArrivalOrNotLinkedPct,
                early_pct AS earlyPct,
                late_pct AS latePct,
                source AS source
            FROM qsi_current_quarter
            WHERE route_id = $routeId
            ORDER BY service_class ASC, quarter DESC
        `,
        { routeId },
    );

    return rows.map((row) => ({
        routeId,
        quarter: coerceString(row.quarter) ?? "",
        reportRange: coerceString(row.reportRange) ?? "",
        serviceClass:
            (coerceString(row.serviceClass) as QsiCurrentQuarterServiceClass | null) ??
            "high_frequency",
        comparisonMetric:
            (coerceString(row.comparisonMetric) as "ewt" | "on_time_pct" | null) ??
            "ewt",
        comparisonValue: coerceNumber(row.comparisonValue),
        scheduledWaitingTimeMin: coerceNumber(row.scheduledWaitingTimeMin),
        excessWaitingTimeMin: coerceNumber(row.excessWaitingTimeMin),
        averageWaitingTimeMin: coerceNumber(row.averageWaitingTimeMin),
        awtSwtRatio: coerceNumber(row.awtSwtRatio),
        waitUnder10Pct: coerceNumber(row.waitUnder10Pct),
        wait10To20Pct: coerceNumber(row.wait10To20Pct),
        wait20To30Pct: coerceNumber(row.wait20To30Pct),
        waitOver30Pct: coerceNumber(row.waitOver30Pct),
        longGapsPct: coerceNumber(row.longGapsPct),
        onTimePct: coerceNumber(row.onTimePct),
        nonArrivalOrNotLinkedPct: coerceNumber(row.nonArrivalOrNotLinkedPct),
        earlyPct: coerceNumber(row.earlyPct),
        latePct: coerceNumber(row.latePct),
        source: coerceString(row.source) ?? "",
    }));
}
