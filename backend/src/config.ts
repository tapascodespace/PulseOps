import "dotenv/config";

function requireEnv(name: string): string {
    const value = process.env[name]?.trim();

    if (!value) {
        throw new Error(`Missing ${name} in .env`);
    }

    return value;
}

function optionalEnv(name: string): string | undefined {
    const value = process.env[name]?.trim();
    return value ? value : undefined;
}

function integerEnv(name: string, fallback: number): number {
    const value = process.env[name]?.trim();

    if (!value) {
        return fallback;
    }

    const parsed = Number(value);

    if (!Number.isInteger(parsed) || parsed < 0) {
        throw new Error(`Invalid ${name} in .env`);
    }

    return parsed;
}

export const config = {
    port: integerEnv("PORT", 3001),
    tflAppKey: requireEnv("TFL_APP_KEY"),
    tflAppId: optionalEnv("TFL_APP_ID"),
    tflBaseUrl: process.env.TFL_BASE_URL?.trim() || "https://api.tfl.gov.uk",
    aiServiceUrl: process.env.AI_SERVICE_URL?.trim() || "http://127.0.0.1:8000",
    aiServiceTimeoutMs: integerEnv("AI_SERVICE_TIMEOUT_MS", 10_000),
    sqlitePath: process.env.SQLITE_PATH?.trim() || "./data/app.db",
    duckDbPath: process.env.DUCKDB_PATH?.trim() || "./data/pulseops.duckdb",
    tomtomApiKey: optionalEnv("TOMTOM_API_KEY"),
    tomtomBaseUrl:
        process.env.TOMTOM_TRAFFIC_BASE_URL?.trim() || "https://api.tomtom.com",
    openMeteoBaseUrl:
        process.env.OPEN_METEO_BASE_URL?.trim() || "https://api.open-meteo.com",
    recorderPollSeconds: integerEnv("RECORDER_POLL_SECONDS", 5),
    defaultRecorderIntervalSeconds: integerEnv(
        "DEFAULT_RECORDER_INTERVAL_SECONDS",
        30,
    ),
    trafficCacheTtlSeconds: integerEnv("TRAFFIC_CACHE_TTL_SECONDS", 120),
    weatherCacheTtlSeconds: integerEnv("WEATHER_CACHE_TTL_SECONDS", 600),
    roadSegmentsJsonPath: optionalEnv("ROAD_SEGMENTS_JSON"),
    corridorConfigPath: optionalEnv("CORRIDOR_CONFIG_PATH"),
    memoryProvider: (process.env.MEMORY_PROVIDER?.trim() || "duckdb").toLowerCase(),
    mubitBaseUrl: optionalEnv("MUBIT_BASE_URL"),
    mubitApiKey: optionalEnv("MUBIT_API_KEY"),
    mubitProjectId: optionalEnv("MUBIT_PROJECT_ID") ?? optionalEnv("CODAPH_PROJECT_ID"),
    mubitRunId: optionalEnv("MUBIT_RUN_ID"),
    mubitMode: optionalEnv("MUBIT_MODE") ?? "agent_routed",
    outcomeEvaluatorPollSeconds: integerEnv("OUTCOME_EVALUATOR_POLL_SECONDS", 60),
    outcomeEvaluatorMinAgeMinutes: integerEnv("OUTCOME_EVALUATOR_MIN_AGE_MINUTES", 10),
    outcomeEvaluatorMaxAgeMinutes: integerEnv("OUTCOME_EVALUATOR_MAX_AGE_MINUTES", 15),
    jamCamCvPython: process.env.JAMCAM_CV_PYTHON?.trim() || "python3",
    jamCamCvTimeoutMs: integerEnv("JAMCAM_CV_TIMEOUT_MS", 20_000),
    jamCamImageSnapshotDelayMs: integerEnv("JAMCAM_IMAGE_SNAPSHOT_DELAY_MS", 2_000),
    jamCamCvMaxFrames: integerEnv("JAMCAM_CV_MAX_FRAMES", 8),
    openMeteoLondonLat: Number(process.env.OPEN_METEO_LONDON_LAT ?? 51.5072),
    openMeteoLondonLon: Number(process.env.OPEN_METEO_LONDON_LON ?? -0.1276),
    allowedOrigins: process.env.ALLOWED_ORIGINS
        ?.split(",")
        .map((origin) => origin.trim())
        .filter(Boolean),
    rateLimitWindowMs: 60_000,
    rateLimitMaxRequests: 120,
};
