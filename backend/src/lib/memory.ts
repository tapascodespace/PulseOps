import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import type { OperationResult, TransportMode } from "@mubit-ai/sdk";
import { config } from "../config";
import {
    coerceNumber,
    coerceString,
    duckDbExecute,
    duckDbQuery,
    ensureDuckDbSchema,
    sqlStringLiteral,
} from "./duckdb";

const execFileAsync = promisify(execFile);
const localRequire = createRequire(__filename);
const importModule = new Function("specifier", "return import(specifier)") as <
    T,
>(
    specifier: string,
) => Promise<T>;

function resolveMubitSdkSpecifier(): string {
    const resolved = localRequire.resolve("@mubit-ai/sdk");
    return pathToFileURL(resolved.replace(/index\.cjs$/, "index.js")).href;
}

export type MemoryEventType =
    | "camera_observation"
    | "prediction_created"
    | "prediction_outcome"
    | "intervention_outcome"
    | "route_pattern_lesson";

export type MemoryEvent = {
    eventId?: string;
    eventType: MemoryEventType;
    routeId?: string | null;
    corridor?: string | null;
    cameraId?: string | null;
    signalType?: string | null;
    predictionId?: string | null;
    observedSignal?: string | null;
    prediction?: string | null;
    recommendation?: string | null;
    outcome?: string | null;
    worked?: boolean | null;
    occurredAt?: string;
    evaluationDueAt?: string | null;
    evaluatedAt?: string | null;
    lessonId?: string | null;
    metadata?: Record<string, unknown>;
};

export type MemoryLesson = {
    lessonId: string;
    sourceEventId: string | null;
    routeId: string | null;
    corridor: string | null;
    cameraId: string | null;
    signalType: string | null;
    lesson: string;
    confidence: number;
    worked: boolean | null;
    createdAt: string;
    provider: string;
    metadata: Record<string, unknown>;
};

export type MemoryRecallQuery = {
    routeId?: string;
    corridor?: string;
    cameraId?: string;
    signalType?: string;
    limit?: number;
};

export type MemoryRecallResult = {
    provider: string;
    count: number;
    lessons: MemoryLesson[];
};

export interface MemoryProvider {
    remember(event: MemoryEvent): Promise<void>;
    recall(query: MemoryRecallQuery): Promise<MemoryRecallResult>;
}

type MubitClient = {
    remember(options: Record<string, unknown>): Promise<OperationResult>;
    recall(options: Record<string, unknown>): Promise<OperationResult>;
};

type MubitSdkModule = {
    Client: new (config?: Record<string, unknown>) => MubitClient;
};

export type MemoryHealth = {
    provider: string;
    providerMode?: string;
    sdkAvailable?: boolean;
    runIdPresent?: boolean;
    cliAvailable?: boolean;
    projectIdPresent?: boolean;
    apiKeyPresent?: boolean;
};

const DEFAULT_RECALL_LIMIT = 5;
const SENSITIVE_METADATA_KEYS = [
    "imageurl",
    "videourl",
    "image_url",
    "video_url",
    "frame",
    "frames",
    "opticalflow",
    "optical_flow",
    "sourcejson",
    "source_json",
    "raw",
    "payload",
];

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

function normalizeTimestamp(value?: string | null): string | null {
    if (!value) {
        return null;
    }

    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function shouldDropMetadataKey(key: string): boolean {
    const normalized = key.replace(/[^a-zA-Z0-9_]/g, "").toLowerCase();
    return SENSITIVE_METADATA_KEYS.some((sensitive) => normalized.includes(sensitive));
}

export function sanitizeMemoryMetadata(
    metadata: Record<string, unknown> | undefined,
): Record<string, unknown> {
    if (!metadata) {
        return {};
    }

    const sanitized: Record<string, unknown> = {};

    for (const [key, value] of Object.entries(metadata)) {
        if (shouldDropMetadataKey(key)) {
            continue;
        }

        if (value === null || value === undefined) {
            sanitized[key] = value;
        } else if (typeof value === "string") {
            sanitized[key] = value.length > 500 ? `${value.slice(0, 500)}...` : value;
        } else if (typeof value === "number" || typeof value === "boolean") {
            sanitized[key] = value;
        } else if (Array.isArray(value)) {
            sanitized[key] = value.slice(0, 20).map((entry) =>
                typeof entry === "object" && entry !== null
                    ? sanitizeMemoryMetadata(entry as Record<string, unknown>)
                    : entry,
            );
        } else if (typeof value === "object") {
            sanitized[key] = sanitizeMemoryMetadata(value as Record<string, unknown>);
        }
    }

    return sanitized;
}

function normalizeEvent(event: MemoryEvent, provider: string): Required<MemoryEvent> & {
    provider: string;
} {
    const occurredAt = normalizeTimestamp(event.occurredAt) ?? new Date().toISOString();

    return {
        eventId: event.eventId ?? randomUUID(),
        eventType: event.eventType,
        routeId: event.routeId ?? null,
        corridor: event.corridor ?? null,
        cameraId: event.cameraId ?? null,
        signalType: event.signalType ?? null,
        predictionId: event.predictionId ?? null,
        observedSignal: event.observedSignal ?? null,
        prediction: event.prediction ?? null,
        recommendation: event.recommendation ?? null,
        outcome: event.outcome ?? null,
        worked: event.worked ?? null,
        occurredAt,
        evaluationDueAt: normalizeTimestamp(event.evaluationDueAt),
        evaluatedAt: normalizeTimestamp(event.evaluatedAt),
        lessonId: event.lessonId ?? null,
        metadata: sanitizeMemoryMetadata(event.metadata),
        provider,
    };
}

function mapLesson(row: Record<string, unknown>): MemoryLesson {
    return {
        lessonId: coerceString(row.lessonId) ?? "",
        sourceEventId: coerceString(row.sourceEventId),
        routeId: coerceString(row.routeId),
        corridor: coerceString(row.corridor),
        cameraId: coerceString(row.cameraId),
        signalType: coerceString(row.signalType),
        lesson: coerceString(row.lesson) ?? "",
        confidence: coerceNumber(row.confidence) ?? 0,
        worked:
            coerceString(row.worked) === null
                ? null
                : coerceString(row.worked)?.toLowerCase() === "true",
        createdAt: coerceString(row.createdAt) ?? new Date(0).toISOString(),
        provider: coerceString(row.provider) ?? "duckdb",
        metadata: parseJsonObject(coerceString(row.metadataJson)),
    };
}

export class DuckDbMemoryProvider implements MemoryProvider {
    async remember(event: MemoryEvent): Promise<void> {
        await ensureDuckDbSchema();
        const normalized = normalizeEvent(event, "duckdb");

        const { metadata, ...values } = normalized;

        await duckDbExecute(
            `
                INSERT INTO agent_memory_events (
                    event_id,
                    event_type,
                    route_id,
                    corridor,
                    camera_id,
                    signal_type,
                    prediction_id,
                    observed_signal,
                    prediction,
                    recommendation,
                    outcome,
                    worked,
                    occurred_at,
                    evaluation_due_at,
                    evaluated_at,
                    lesson_id,
                    provider,
                    metadata_json
                )
                VALUES (
                    $eventId,
                    $eventType,
                    $routeId,
                    $corridor,
                    $cameraId,
                    $signalType,
                    $predictionId,
                    $observedSignal,
                    $prediction,
                    $recommendation,
                    $outcome,
                    $worked,
                    $occurredAt,
                    $evaluationDueAt,
                    $evaluatedAt,
                    $lessonId,
                    $provider,
                    $metadataJson
                )
            `,
            {
                ...values,
                metadataJson: JSON.stringify(metadata),
            },
        );
    }

    async recall(query: MemoryRecallQuery): Promise<MemoryRecallResult> {
        await ensureDuckDbSchema();
        const limit = Math.min(Math.max(query.limit ?? DEFAULT_RECALL_LIMIT, 1), 20);
        const conditions = [
            query.routeId ? `route_id = ${sqlStringLiteral(query.routeId)}` : null,
            query.corridor ? `corridor = ${sqlStringLiteral(query.corridor)}` : null,
            query.cameraId ? `camera_id = ${sqlStringLiteral(query.cameraId)}` : null,
            query.signalType ? `signal_type = ${sqlStringLiteral(query.signalType)}` : null,
        ].filter(Boolean);
        const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
        const rows = await duckDbQuery<Record<string, unknown>>(`
            SELECT
                lesson_id AS lessonId,
                source_event_id AS sourceEventId,
                route_id AS routeId,
                corridor,
                camera_id AS cameraId,
                signal_type AS signalType,
                lesson,
                confidence,
                worked,
                created_at AS createdAt,
                provider,
                metadata_json AS metadataJson
            FROM agent_lessons
            ${where}
            ORDER BY created_at DESC
            LIMIT ${limit}
        `);
        const lessons = rows.map(mapLesson);

        return {
            provider: "duckdb",
            count: lessons.length,
            lessons,
        };
    }
}

export class NoopMemoryProvider implements MemoryProvider {
    async remember(_event: MemoryEvent): Promise<void> {
        return undefined;
    }

    async recall(_query: MemoryRecallQuery): Promise<MemoryRecallResult> {
        return {
            provider: "noop",
            count: 0,
            lessons: [],
        };
    }
}

function buildRecallText(query: MemoryRecallQuery): string {
    const parts = ["Recall PulseOPS operational lessons"];

    if (query.routeId) {
        parts.push(`routeId=${query.routeId}`);
    }

    if (query.corridor) {
        parts.push(`corridor=${query.corridor}`);
    }

    if (query.cameraId) {
        parts.push(`cameraId=${query.cameraId}`);
    }

    if (query.signalType) {
        parts.push(`signalType=${query.signalType}`);
    }

    parts.push(`limit=${query.limit ?? DEFAULT_RECALL_LIMIT}`);
    return parts.join("; ");
}

function extractLessonText(entry: unknown): string | null {
    if (typeof entry === "string") {
        return entry;
    }

    if (!entry || typeof entry !== "object") {
        return null;
    }

    const record = entry as Record<string, unknown>;
    const value =
        record.lesson ??
        record.text ??
        record.content ??
        record.final_answer ??
        record.answer ??
        record.summary;

    return typeof value === "string" ? value : null;
}

function parseMubitLessons(
    payload: unknown,
    query: MemoryRecallQuery,
): MemoryLesson[] {
    const record =
        payload && typeof payload === "object"
            ? (payload as Record<string, unknown>)
            : {};
    const entries =
        (Array.isArray(record.lessons) && record.lessons) ||
        (Array.isArray(record.results) && record.results) ||
        (Array.isArray(record.memories) && record.memories) ||
        [];
    const lessons: MemoryLesson[] = [];

    entries.forEach((entry, index) => {
            const text = extractLessonText(entry);

            if (!text) {
                return;
            }

            lessons.push({
                lessonId:
                    typeof entry === "object" &&
                    entry !== null &&
                    typeof (entry as Record<string, unknown>).id === "string"
                        ? ((entry as Record<string, unknown>).id as string)
                        : `mubit-${index}`,
                sourceEventId: null,
                routeId: query.routeId ?? null,
                corridor: query.corridor ?? null,
                cameraId: query.cameraId ?? null,
                signalType: query.signalType ?? null,
                lesson: text,
                confidence: 0.6,
                worked: null,
                createdAt: new Date().toISOString(),
                provider: "mubit",
                metadata: sanitizeMemoryMetadata(
                    typeof entry === "object" && entry !== null
                        ? (entry as Record<string, unknown>)
                        : {},
                ),
            });
        });
    const finalAnswer = extractLessonText(record);

    if (lessons.length === 0 && finalAnswer) {
        return [
            {
                lessonId: "mubit-final-answer",
                sourceEventId: null,
                routeId: query.routeId ?? null,
                corridor: query.corridor ?? null,
                cameraId: query.cameraId ?? null,
                signalType: query.signalType ?? null,
                lesson: finalAnswer,
                confidence: 0.6,
                worked: null,
                createdAt: new Date().toISOString(),
                provider: "mubit",
                metadata: {},
            },
        ];
    }

    return lessons;
}

async function isCodaphCliAvailable(): Promise<boolean> {
    try {
        await execFileAsync("codaph", ["--version"], { timeout: 5_000 });
        return true;
    } catch {
        return false;
    }
}

async function isMubitSdkAvailable(): Promise<boolean> {
    try {
        await importModule<MubitSdkModule>(resolveMubitSdkSpecifier());
        return true;
    } catch {
        return false;
    }
}

function buildMubitEventContent(event: MemoryEvent): string {
    const normalized = normalizeEvent(event, "mubit");
    const lines = [
        `PulseOPS memory event: ${normalized.eventType}`,
        normalized.routeId ? `routeId=${normalized.routeId}` : null,
        normalized.corridor ? `corridor=${normalized.corridor}` : null,
        normalized.cameraId ? `cameraId=${normalized.cameraId}` : null,
        normalized.signalType ? `signalType=${normalized.signalType}` : null,
        normalized.observedSignal ? `observedSignal=${normalized.observedSignal}` : null,
        normalized.prediction ? `prediction=${normalized.prediction}` : null,
        normalized.recommendation ? `recommendation=${normalized.recommendation}` : null,
        normalized.outcome ? `outcome=${normalized.outcome}` : null,
        normalized.worked === null ? null : `worked=${normalized.worked}`,
        `occurredAt=${normalized.occurredAt}`,
    ].filter((line): line is string => line !== null);

    return lines.join("\n");
}

function lessonTypeForEvent(eventType: MemoryEventType): string {
    switch (eventType) {
        case "prediction_outcome":
        case "intervention_outcome":
            return "outcome";
        case "camera_observation":
            return "observation";
        case "prediction_created":
            return "prediction";
        case "route_pattern_lesson":
        default:
            return "lesson";
    }
}

function mubitTransportMode(): TransportMode {
    const value = process.env.MUBIT_TRANSPORT;
    return value === "http" || value === "grpc" || value === "auto" ? value : "auto";
}

export class MubitMemoryProvider implements MemoryProvider {
    private clientPromise: Promise<MubitClient | null> | null = null;

    constructor(
        private readonly apiKey: string | undefined,
        private readonly runId: string,
        private readonly projectId: string | undefined,
        private readonly localProvider = new DuckDbMemoryProvider(),
    ) {}

    private async getClient(): Promise<MubitClient | null> {
        if (!this.apiKey) {
            return null;
        }

        if (!this.clientPromise) {
            this.clientPromise = importModule<MubitSdkModule>(resolveMubitSdkSpecifier())
                .then((sdk) =>
                    new sdk.Client({
                        transport: mubitTransportMode(),
                        run_id: this.runId,
                        api_key: this.apiKey,
                    }),
                )
                .catch(() => null);
        }

        return this.clientPromise;
    }

    async remember(event: MemoryEvent): Promise<void> {
        await this.localProvider.remember(event);
        const client = await this.getClient();

        if (!client) {
            console.warn("Mubit remember falling back to DuckDB memory: SDK unavailable or API key missing.");
            return;
        }

        try {
            await client.remember({
                session_id: this.runId,
                agent_id: "pulseops-backend",
                content: buildMubitEventContent(event),
                intent: "lesson",
                lesson_type: lessonTypeForEvent(event.eventType),
                lesson_scope: "project",
                metadata: sanitizeMemoryMetadata({
                    eventType: event.eventType,
                    routeId: event.routeId,
                    corridor: event.corridor,
                    cameraId: event.cameraId,
                    signalType: event.signalType,
                    predictionId: event.predictionId,
                    outcome: event.outcome,
                    worked: event.worked,
                    ...(event.metadata ?? {}),
                }),
            });
        } catch {
            console.warn("Mubit remember fell back to DuckDB memory: SDK remember failed.");
        }
    }

    async recall(query: MemoryRecallQuery): Promise<MemoryRecallResult> {
        const client = await this.getClient();

        if (!client) {
            console.warn("Mubit recall falling back to DuckDB memory: SDK unavailable or API key missing.");
            return this.localProvider.recall(query);
        }

        try {
            const payload = await client.recall({
                session_id: this.runId,
                query: buildRecallText(query),
                entry_types: ["lesson", "rule"],
                limit: Math.min(Math.max(query.limit ?? DEFAULT_RECALL_LIMIT, 1), 20),
                mode: config.mubitMode,
                agent_id: "pulseops-backend",
            }) as OperationResult;
            const lessons = parseMubitLessons(payload, query);

            return {
                provider: "mubit",
                count: lessons.length,
                lessons,
            };
        } catch {
            console.warn("Mubit SDK recall failed; trying Codaph diagnostic fallback if available.");
        }

        if (!this.projectId) {
            console.warn("Mubit recall falling back to DuckDB memory: Codaph project id missing.");
            return this.localProvider.recall(query);
        }

        try {
            const { stdout } = await execFileAsync("codaph", [
                "mubit",
                "query",
                buildRecallText(query),
                "--json",
                "--mubit-project-id",
                this.projectId,
            ], {
                env: {
                    ...process.env,
                    MUBIT_API_KEY: this.apiKey,
                },
                timeout: 20_000,
                maxBuffer: 1024 * 1024,
            });
            const payload = JSON.parse(stdout) as unknown;
            const lessons = parseMubitLessons(payload, query);

            return {
                provider: "mubit",
                count: lessons.length,
                lessons,
            };
        } catch {
            console.warn("Mubit recall falling back to DuckDB memory: codaph query failed.");
            return this.localProvider.recall(query);
        }
    }
}

export async function getMemoryHealth(): Promise<MemoryHealth> {
    if (config.memoryProvider !== "mubit") {
        return {
            provider: config.memoryProvider,
        };
    }

    return {
        provider: "mubit",
        providerMode: "sdk",
        sdkAvailable: await isMubitSdkAvailable(),
        runIdPresent: Boolean(config.mubitRunId),
        cliAvailable: await isCodaphCliAvailable(),
        projectIdPresent: Boolean(config.mubitProjectId),
        apiKeyPresent: Boolean(config.mubitApiKey),
    };
}

let provider: MemoryProvider | null = null;

export function getMemoryProvider(): MemoryProvider {
    if (provider) {
        return provider;
    }

    if (config.memoryProvider === "mubit") {
        provider = new MubitMemoryProvider(
            config.mubitApiKey,
            config.mubitRunId ?? "pulseops-operational-memory",
            config.mubitProjectId,
        );
        return provider;
    }

    if (config.memoryProvider === "noop" || config.memoryProvider === "none") {
        provider = new NoopMemoryProvider();
        return provider;
    }

    provider = new DuckDbMemoryProvider();
    return provider;
}
