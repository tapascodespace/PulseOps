import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";

const PERIODS = [
    "P11",
    "P12",
    "P13",
    "P1",
    "P2",
    "P3",
    "P4",
    "P5",
    "P6",
    "P7",
    "P8",
    "P9",
    "P10",
] as const;

const PERIOD_HEADER_PATTERN =
    /^Period\s+11\s+12\s+13\s+1\s+2\s+3\s+4\s+5\s+6\s+7\s+8\s+9\s+10$/i;
const YEAR_BAND_ROW_PATTERN =
    /^P11\s+(\d{2}\/\d{2})\s+to\s+P10\s+(\d{2}\/\d{2})\s+(.+)$/i;
const MINIMUM_STANDARD_PATTERN = /^Minimum Standard\s+(.+)$/i;

type PdfTextItem = {
    str: string;
    x: number;
    y: number;
};

export type RawRoutePerformanceRow = {
    routeId: string;
    period: string;
    yearBand: string;
    ewtMin: number | null;
    mileageOperatedPct: number | null;
    minimumEwtStandard: number | null;
    minimumMileageStandardPct: number | null;
    source: string;
};

export type RawRoutePerformanceFailure = {
    filePath: string;
    pageNumber: number | null;
    reason: string;
    routeId: string | null;
};

export type RawRoutePerformanceBuildResult = {
    inputDirectory: string;
    outputFile: string;
    filesScanned: number;
    pagesScanned: number;
    parsedRoutes: number;
    emittedRows: number;
    failures: RawRoutePerformanceFailure[];
    rows: RawRoutePerformanceRow[];
};

type ParsedMetricBlock = {
    firstYearBand: string;
    secondYearBand: string;
    firstValues: Array<number | null>;
    secondValues: Array<number | null>;
    minimumStandard: Array<number | null>;
};

type PageParseResult =
    | { kind: "ignored" }
    | { kind: "failure"; reason: string; routeId: string | null }
    | { kind: "success"; routeId: string; rows: RawRoutePerformanceRow[] };

type GroupedPdfRow = {
    y: number;
    items: PdfTextItem[];
    line: string;
};

function collapseWhitespace(value: string): string {
    return value.replace(/\s+/g, " ").trim();
}

function parseMetricToken(value: string): number | null | undefined {
    const normalized = collapseWhitespace(value);

    if (!normalized) {
        return undefined;
    }

    if (/^#?N\/A$/i.test(normalized)) {
        return null;
    }

    if (!/^-?\d+(?:\.\d+)?$/.test(normalized)) {
        return undefined;
    }

    return Number(normalized);
}

function normalizeYearBand(startYear: string, endYear: string): string {
    return `${startYear.replace("/", "_")}_to_${endYear.replace("/", "_")}`;
}

function groupRows(items: PdfTextItem[], yTolerance = 2): GroupedPdfRow[] {
    const rows: Array<{ y: number; items: PdfTextItem[] }> = [];

    for (const item of items) {
        const text = collapseWhitespace(item.str);

        if (!text) {
            continue;
        }

        const existingRow = rows.find((row) => Math.abs(row.y - item.y) <= yTolerance);

        if (existingRow) {
            existingRow.items.push({ ...item, str: text });
            continue;
        }

        rows.push({
            y: item.y,
            items: [{ ...item, str: text }],
        });
    }

    return rows
        .sort((left, right) => right.y - left.y)
        .map((row) => {
            const orderedItems = row.items.sort((left, right) => left.x - right.x);
            const line = collapseWhitespace(orderedItems.map((item) => item.str).join(" "));

            return {
                y: row.y,
                items: orderedItems,
                line,
            };
        })
        .filter((row) => Boolean(row.line));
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

function findRouteId(lines: string[]): string | null {
    for (const line of lines) {
        const match = line.match(/^Route\s+([A-Za-z0-9_-]+)$/i);

        if (match) {
            return match[1];
        }
    }

    return null;
}

function getColumnXs(headerRow: GroupedPdfRow): number[] | null {
    const periodNumbers = PERIODS.map((period) => period.slice(1));
    const xs = headerRow.items
        .map((item) => ({
            token: collapseWhitespace(item.str),
            x: item.x,
        }))
        .filter((item) => periodNumbers.includes(item.token))
        .sort((left, right) => left.x - right.x);

    if (xs.length !== PERIODS.length) {
        return null;
    }

    return xs.map((entry) => entry.x);
}

function parseMetricRowValues(
    row: GroupedPdfRow,
    columnXs: number[],
): Array<number | null> | null {
    const values = new Array<number | null>(columnXs.length).fill(null);
    const firstColumnX = columnXs[0] ?? 0;

    for (const item of row.items) {
        const token = parseMetricToken(item.str);

        if (token === undefined || item.x < firstColumnX - 10) {
            continue;
        }

        let closestIndex = -1;
        let closestDistance = Number.POSITIVE_INFINITY;

        for (let index = 0; index < columnXs.length; index += 1) {
            const distance = Math.abs(item.x - columnXs[index]);

            if (distance < closestDistance) {
                closestDistance = distance;
                closestIndex = index;
            }
        }

        if (closestIndex >= 0 && closestDistance <= 18) {
            values[closestIndex] = token;
        }
    }

    return values.some((value) => value !== null) ? values : null;
}

function parseMetricBlock(rows: GroupedPdfRow[], startIndex: number): ParsedMetricBlock | null {
    if (!PERIOD_HEADER_PATTERN.test(rows[startIndex]?.line ?? "")) {
        return null;
    }

    const firstRow = rows[startIndex + 1];
    const secondRow = rows[startIndex + 2];
    const minimumRow = rows[startIndex + 3];

    if (!firstRow || !secondRow || !minimumRow) {
        return null;
    }

    const columnXs = getColumnXs(rows[startIndex]);

    if (!columnXs) {
        return null;
    }

    const firstMatch = firstRow.line.match(YEAR_BAND_ROW_PATTERN);
    const secondMatch = secondRow.line.match(YEAR_BAND_ROW_PATTERN);
    const minimumMatch = minimumRow.line.match(MINIMUM_STANDARD_PATTERN);

    if (!firstMatch || !secondMatch || !minimumMatch) {
        return null;
    }

    const firstValues = parseMetricRowValues(firstRow, columnXs);
    const secondValues = parseMetricRowValues(secondRow, columnXs);
    const minimumStandard = parseMetricRowValues(minimumRow, columnXs);

    if (!firstValues || !secondValues || !minimumStandard) {
        return null;
    }

    return {
        firstYearBand: normalizeYearBand(firstMatch[1], firstMatch[2]),
        secondYearBand: normalizeYearBand(secondMatch[1], secondMatch[2]),
        firstValues,
        secondValues,
        minimumStandard,
    };
}

function parseRoutePerformancePage(
    filePath: string,
    pageNumber: number,
    pageRows: GroupedPdfRow[],
): PageParseResult {
    const lines = pageRows.map((row) => row.line);
    const routeId = findRouteId(lines);
    const periodHeaderIndexes = lines.reduce<number[]>((indexes, line, index) => {
        if (PERIOD_HEADER_PATTERN.test(line)) {
            indexes.push(index);
        }

        return indexes;
    }, []);

    if (!routeId && periodHeaderIndexes.length === 0) {
        return { kind: "ignored" };
    }

    if (!routeId) {
        return {
            kind: "failure",
            reason: "Route performance page matched metrics but did not contain a route header.",
            routeId: null,
        };
    }

    if (periodHeaderIndexes.length < 2) {
        return {
            kind: "failure",
            reason: "Route performance page did not contain both EWT and mileage period tables.",
            routeId,
        };
    }

    const ewtBlock = parseMetricBlock(pageRows, periodHeaderIndexes[0]);
    const mileageBlock = parseMetricBlock(pageRows, periodHeaderIndexes[1]);

    if (!ewtBlock || !mileageBlock) {
        return {
            kind: "failure",
            reason: "Route performance tables were detected but could not be normalized into 13-period rows.",
            routeId,
        };
    }

    const yearBands = [
        { yearBand: ewtBlock.firstYearBand, ewt: ewtBlock.firstValues, mileage: mileageBlock.firstValues },
        { yearBand: ewtBlock.secondYearBand, ewt: ewtBlock.secondValues, mileage: mileageBlock.secondValues },
    ];

    const normalizedRows = yearBands.flatMap(({ yearBand, ewt, mileage }) =>
        PERIODS.map((period, index) => ({
            routeId,
            period,
            yearBand,
            ewtMin: ewt[index] ?? null,
            mileageOperatedPct: mileage[index] ?? null,
            minimumEwtStandard: ewtBlock.minimumStandard[index] ?? null,
            minimumMileageStandardPct: mileageBlock.minimumStandard[index] ?? null,
            source: "tfl_route_report_pdf",
        })),
    );

    return {
        kind: "success",
        routeId,
        rows: normalizedRows,
    };
}

async function getPageRows(page: {
    getTextContent(): Promise<{ items: unknown[] }>;
}): Promise<GroupedPdfRow[]> {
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

function toCsvValue(value: string | number | null): string {
    if (value === null || value === undefined) {
        return "";
    }

    if (typeof value === "number") {
        return Number.isFinite(value) ? String(value) : "";
    }

    if (!/[",\n]/.test(value)) {
        return value;
    }

    return `"${value.replace(/"/g, '""')}"`;
}

function buildCsv(rows: RawRoutePerformanceRow[]): string {
    const header =
        "route_id,period,year_band,ewt_min,mileage_operated_pct,minimum_ewt_standard,minimum_mileage_standard_pct,source";
    const body = rows.map((row) =>
        [
            row.routeId,
            row.period,
            row.yearBand,
            row.ewtMin,
            row.mileageOperatedPct,
            row.minimumEwtStandard,
            row.minimumMileageStandardPct,
            row.source,
        ]
            .map(toCsvValue)
            .join(","),
    );

    return [header, ...body].join("\n");
}

export async function buildRoutePerformanceCsvFromRaw(
    inputDirectory: string,
    outputFile: string,
): Promise<RawRoutePerformanceBuildResult> {
    const resolvedInputDirectory = path.resolve(inputDirectory);
    const resolvedOutputFile = path.resolve(outputFile);
    const pdfFiles = readdirSync(resolvedInputDirectory)
        .filter((entry) => entry.toLowerCase().endsWith(".pdf"))
        .map((entry) => path.join(resolvedInputDirectory, entry))
        .sort();

    const failures: RawRoutePerformanceFailure[] = [];
    const rows: RawRoutePerformanceRow[] = [];
    let pagesScanned = 0;

    for (const filePath of pdfFiles) {
        const data = new Uint8Array(readFileSync(filePath));
        const document = await getDocument({
            data,
            useWorkerFetch: false,
            isEvalSupported: false,
            useSystemFonts: true,
        }).promise;
        let parsedAnyPage = false;
        let matchedAnyRelevantPage = false;

        for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
            pagesScanned += 1;
            const page = await document.getPage(pageNumber);
            const pageRows = await getPageRows(page);
            const result = parseRoutePerformancePage(filePath, pageNumber, pageRows);

            if (result.kind === "ignored") {
                continue;
            }

            matchedAnyRelevantPage = true;

            if (result.kind === "failure") {
                failures.push({
                    filePath,
                    pageNumber,
                    reason: result.reason,
                    routeId: result.routeId,
                });
                continue;
            }

            parsedAnyPage = true;
            rows.push(...result.rows);
        }

        if (!parsedAnyPage && !matchedAnyRelevantPage) {
            failures.push({
                filePath,
                pageNumber: null,
                reason:
                    "No route baseline pages matching the expected 'QSI & Mileage Performance Results' layout were found.",
                routeId: null,
            });
        }
    }

    mkdirSync(path.dirname(resolvedOutputFile), { recursive: true });
    writeFileSync(resolvedOutputFile, `${buildCsv(rows)}\n`, "utf8");

    return {
        inputDirectory: resolvedInputDirectory,
        outputFile: resolvedOutputFile,
        filesScanned: pdfFiles.length,
        pagesScanned,
        parsedRoutes: new Set(rows.map((row) => row.routeId)).size,
        emittedRows: rows.length,
        failures,
        rows,
    };
}
