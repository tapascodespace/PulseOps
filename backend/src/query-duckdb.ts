import { duckDbQuery, ensureDuckDbSchema } from "./lib/duckdb";

function getArgument(name: string): string | undefined {
    const prefix = `--${name}=`;
    const argument = process.argv.slice(2).find((value) => value.startsWith(prefix));
    return argument ? argument.slice(prefix.length) : undefined;
}

async function main(): Promise<void> {
    const sql = getArgument("sql");

    if (!sql) {
        throw new Error("Usage: npm run duckdb:query -- --sql=\"SELECT 1\"");
    }

    await ensureDuckDbSchema();
    const rows = await duckDbQuery<Record<string, unknown>>(sql);
    console.log(JSON.stringify(rows, null, 2));
}

void main().catch((error) => {
    console.error(error instanceof Error ? error.message : "Unexpected DuckDB query failure");
    process.exit(1);
});
