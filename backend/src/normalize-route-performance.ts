import path from "node:path";
import { buildRoutePerformanceCsvFromRaw } from "./lib/route-performance-raw";

function getArgument(name: string): string | undefined {
    const prefix = `--${name}=`;
    const argument = process.argv.slice(2).find((value) => value.startsWith(prefix));
    return argument ? argument.slice(prefix.length) : undefined;
}

async function main(): Promise<void> {
    const inputDirectory = getArgument("input") ?? "./data/raw/routes";
    const outputFile =
        getArgument("out") ?? "./data/imports/route-performance-routes.csv";

    const result = await buildRoutePerformanceCsvFromRaw(
        path.resolve(inputDirectory),
        path.resolve(outputFile),
    );

    console.log(
        JSON.stringify(
            {
                inputDirectory: result.inputDirectory,
                outputFile: result.outputFile,
                filesScanned: result.filesScanned,
                pagesScanned: result.pagesScanned,
                parsedRoutes: result.parsedRoutes,
                emittedRows: result.emittedRows,
                failureCount: result.failures.length,
                failures: result.failures,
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
            : "Unexpected route performance normalization failure",
    );
    process.exit(1);
});
