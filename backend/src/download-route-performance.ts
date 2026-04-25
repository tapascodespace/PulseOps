import path from "node:path";
import { downloadRoutePerformancePdfs } from "./lib/route-performance-download";

function getArgument(name: string): string | undefined {
    const prefix = `--${name}=`;
    const argument = process.argv.slice(2).find((value) => value.startsWith(prefix));
    return argument ? argument.slice(prefix.length) : undefined;
}

async function main(): Promise<void> {
    const outputDirectory = getArgument("out") ?? "./data/raw/routes";
    const routes = getArgument("routes");
    const refresh = process.argv.slice(2).includes("--refresh");

    const result = await downloadRoutePerformancePdfs({
        outputDirectory: path.resolve(outputDirectory),
        routeIds: routes
            ? routes
                  .split(",")
                  .map((routeId) => routeId.trim())
                  .filter(Boolean)
            : undefined,
        refresh,
    });

    const counts = result.results.reduce<Record<string, number>>((summary, entry) => {
        summary[entry.status] = (summary[entry.status] ?? 0) + 1;
        return summary;
    }, {});

    console.log(
        JSON.stringify(
            {
                outputDirectory: result.outputDirectory,
                attemptedRoutes: result.attemptedRoutes,
                counts,
                failures: result.results.filter((entry) => entry.status !== "downloaded"),
            },
            null,
            2,
        ),
    );
}

void main().catch((error) => {
    console.error(
        error instanceof Error
            ? error.message
            : "Unexpected route performance download failure",
    );
    process.exit(1);
});
