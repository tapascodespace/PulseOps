import path from "node:path";
import { importRoutePerformanceCsv } from "./lib/route-performance";

function getArgument(name: string): string | undefined {
    const prefix = `--${name}=`;
    const argument = process.argv.slice(2).find((value) => value.startsWith(prefix));
    return argument ? argument.slice(prefix.length) : undefined;
}

async function main(): Promise<void> {
    const file = getArgument("file");

    if (!file) {
        throw new Error(
            "Usage: npm run import:route-performance -- --file=./path/to/route-performance.csv",
        );
    }

    const result = await importRoutePerformanceCsv(path.resolve(file));
    console.log(JSON.stringify(result, null, 2));
}

void main().catch((error) => {
    console.error(
        error instanceof Error ? error.message : "Unexpected route performance import failure",
    );
    process.exit(1);
});
