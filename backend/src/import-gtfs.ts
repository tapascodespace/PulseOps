import path from "node:path";
import { importGtfsFromPath } from "./lib/gtfs";

function getArgument(name: string): string | undefined {
    const prefix = `--${name}=`;
    const argument = process.argv.slice(2).find((value) => value.startsWith(prefix));
    return argument ? argument.slice(prefix.length) : undefined;
}

async function main(): Promise<void> {
    const inputPath = getArgument("path") ?? getArgument("zip") ?? getArgument("dir");

    if (!inputPath) {
        throw new Error(
            "Usage: npm run import:gtfs -- --path=./path/to/gtfs.zip",
        );
    }

    const result = await importGtfsFromPath(path.resolve(inputPath));
    console.log(JSON.stringify(result, null, 2));
}

void main().catch((error) => {
    console.error(
        error instanceof Error ? error.message : "Unexpected GTFS import failure",
    );
    process.exit(1);
});
