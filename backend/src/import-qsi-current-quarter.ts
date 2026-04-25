import path from "node:path";
import { importQsiCurrentQuarterPdf } from "./lib/qsi-current-quarter";

function getArgument(name: string): string | undefined {
    const prefix = `--${name}=`;
    const argument = process.argv.slice(2).find((value) => value.startsWith(prefix));
    return argument ? argument.slice(prefix.length) : undefined;
}

async function main(): Promise<void> {
    const file = getArgument("file") ?? "./data/raw/current-quarter.pdf";
    const result = await importQsiCurrentQuarterPdf(path.resolve(file));
    console.log(JSON.stringify(result, null, 2));
}

void main().catch((error) => {
    console.error(
        error instanceof Error
            ? error.message
            : "Unexpected QSI current-quarter import failure",
    );
    process.exit(1);
});
