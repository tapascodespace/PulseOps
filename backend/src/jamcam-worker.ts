import { ensureDuckDbSchema } from "./lib/duckdb";
import { collectJamCamTelemetryForRoutes } from "./lib/jamcams";

function parseFlag(name: string): string | undefined {
    const prefix = `--${name}=`;
    return process.argv.slice(2).find((argument) => argument.startsWith(prefix))?.slice(prefix.length);
}

function hasFlag(name: string): boolean {
    return process.argv.slice(2).includes(`--${name}`);
}

function parseRoutes(): string[] {
    const value = parseFlag("routes");

    if (!value) {
        throw new Error("Missing --routes=55,38");
    }

    const routes = [
        ...new Set(
            value
                .split(",")
                .map((route) => route.trim())
                .filter(Boolean),
        ),
    ];

    if (!routes.length) {
        throw new Error("At least one route is required");
    }

    return routes;
}

function parseIntervalSeconds(): number {
    const value = parseFlag("interval");

    if (!value) {
        return 180;
    }

    const intervalSeconds = Number(value);

    if (!Number.isInteger(intervalSeconds) || intervalSeconds < 30) {
        throw new Error("--interval must be an integer >= 30");
    }

    return intervalSeconds;
}

async function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
        setTimeout(resolve, ms);
    });
}

async function runOnce(routes: string[], noFallback: boolean): Promise<void> {
    const result = await collectJamCamTelemetryForRoutes(routes, {
        refreshCatalog: true,
        noFallback,
    });
    console.log(JSON.stringify(result, null, 2));
}

async function runLoop(
    routes: string[],
    intervalSeconds: number,
    noFallback: boolean,
): Promise<void> {
    while (true) {
        const result = await collectJamCamTelemetryForRoutes(routes, {
            refreshCatalog: true,
            noFallback,
        });
        console.log(JSON.stringify(result));
        await sleep(intervalSeconds * 1000);
    }
}

async function main(): Promise<void> {
    await ensureDuckDbSchema();
    const routes = parseRoutes();
    const once = hasFlag("once");
    const noFallback = hasFlag("no-fallback");

    if (once) {
        await runOnce(routes, noFallback);
        return;
    }

    await runLoop(routes, parseIntervalSeconds(), noFallback);
}

void main().catch((error) => {
    console.error(error instanceof Error ? error.message : "Unexpected JamCam worker failure");
    process.exit(1);
});
