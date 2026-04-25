import { readFileSync } from "node:fs";
import path from "node:path";
import { delayDatabase, DelayImportRow } from "./lib/db";

type InputRow = {
    routeId: string;
    sampledAt: string;
    delaySeconds: number;
    direction?: string | null;
    serviceType?: string | null;
    metaJson?: string | null;
};

function getArgument(name: string): string | undefined {
    const prefix = `--${name}=`;
    const argument = process.argv.slice(2).find((value) => value.startsWith(prefix));
    return argument ? argument.slice(prefix.length) : undefined;
}

function normalizeString(value: unknown): string | undefined {
    if (typeof value !== "string") {
        return undefined;
    }

    const trimmed = value.trim();
    return trimmed ? trimmed : undefined;
}

function parseSampledAt(value: unknown): string {
    const normalized = normalizeString(value);

    if (!normalized) {
        throw new Error("Each row must include sampled_at");
    }

    const date = new Date(normalized);

    if (Number.isNaN(date.getTime())) {
        throw new Error(`Invalid sampled_at value: ${normalized}`);
    }

    return date.toISOString();
}

function parseDelaySeconds(value: unknown): number {
    if (typeof value === "number" && Number.isFinite(value)) {
        return value;
    }

    if (typeof value === "string" && value.trim()) {
        const parsed = Number(value);

        if (Number.isFinite(parsed)) {
            return parsed;
        }
    }

    throw new Error(`Invalid delay_seconds value: ${String(value)}`);
}

function parseCsv(content: string): Array<Record<string, string>> {
    const rows: string[][] = [];
    let cell = "";
    let currentRow: string[] = [];
    let inQuotes = false;

    for (let index = 0; index < content.length; index += 1) {
        const char = content[index];
        const next = content[index + 1];

        if (char === "\"") {
            if (inQuotes && next === "\"") {
                cell += "\"";
                index += 1;
            } else {
                inQuotes = !inQuotes;
            }
            continue;
        }

        if (char === "," && !inQuotes) {
            currentRow.push(cell);
            cell = "";
            continue;
        }

        if ((char === "\n" || char === "\r") && !inQuotes) {
            if (char === "\r" && next === "\n") {
                index += 1;
            }

            currentRow.push(cell);
            cell = "";

            if (currentRow.some((value) => value.length > 0)) {
                rows.push(currentRow);
            }

            currentRow = [];
            continue;
        }

        cell += char;
    }

    currentRow.push(cell);
    if (currentRow.some((value) => value.length > 0)) {
        rows.push(currentRow);
    }

    if (rows.length === 0) {
        return [];
    }

    const [header, ...body] = rows;
    return body.map((row) => {
        const record: Record<string, string> = {};

        header.forEach((key, index) => {
            record[key.trim()] = row[index]?.trim() ?? "";
        });

        return record;
    });
}

function mapObjectRow(row: Record<string, unknown>): InputRow {
    const routeId =
        normalizeString(row.route_id) ??
        normalizeString(row.routeId);

    if (!routeId) {
        throw new Error("Each row must include route_id");
    }

    const sampledAt = parseSampledAt(row.sampled_at ?? row.sampledAt);
    const delaySeconds = parseDelaySeconds(
        row.delay_seconds ?? row.delaySeconds,
    );

    return {
        routeId,
        sampledAt,
        delaySeconds,
        direction: normalizeString(row.direction) ?? null,
        serviceType:
            normalizeString(row.service_type) ??
            normalizeString(row.serviceType) ??
            null,
        metaJson: JSON.stringify(row),
    };
}

function parseJson(content: string): InputRow[] {
    const parsed = JSON.parse(content) as unknown;

    if (!Array.isArray(parsed)) {
        throw new Error("JSON import file must contain an array");
    }

    return parsed.map((row) => {
        if (typeof row !== "object" || row === null) {
            throw new Error("Each JSON row must be an object");
        }

        return mapObjectRow(row as Record<string, unknown>);
    });
}

function parseCsvRows(content: string): InputRow[] {
    return parseCsv(content).map((row) => mapObjectRow(row));
}

function loadRows(filePath: string): InputRow[] {
    const extension = path.extname(filePath).toLowerCase();
    const content = readFileSync(filePath, "utf8");

    if (extension === ".json") {
        return parseJson(content);
    }

    if (extension === ".csv") {
        return parseCsvRows(content);
    }

    throw new Error("Only .csv and .json delay imports are supported");
}

function main(): void {
    const file = getArgument("file");

    if (!file) {
        throw new Error("Usage: npm run import:delays -- --file=./path/to/file.csv");
    }

    const rows = loadRows(file);
    const sourceFile = path.basename(file);
    const insertRows: DelayImportRow[] = rows.map((row) => ({
        ...row,
        sourceFile,
    }));
    const result = delayDatabase.insertDelaySamples(insertRows);
    const distinctRoutes = new Set(rows.map((row) => row.routeId)).size;
    const timestamps = rows.map((row) => row.sampledAt).sort();

    console.log(
        JSON.stringify(
            {
                file,
                rowsRead: rows.length,
                inserted: result.inserted,
                skipped: result.skipped,
                distinctRoutes,
                firstSampleAt: timestamps[0] ?? null,
                lastSampleAt: timestamps[timestamps.length - 1] ?? null,
                sqlitePath: delayDatabase.path,
            },
            null,
            2,
        ),
    );
}

try {
    main();
} catch (error) {
    console.error(
        error instanceof Error ? error.message : "Unexpected import failure",
    );
    process.exit(1);
}
