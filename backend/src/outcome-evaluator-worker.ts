import { config } from "./config";
import { ensureDuckDbSchema } from "./lib/duckdb";
import { evaluateDuePredictionOutcomes } from "./lib/outcome-evaluator";

function hasFlag(flag: string): boolean {
    return process.argv.slice(2).includes(flag);
}

async function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => {
        setTimeout(resolve, ms);
    });
}

async function runWorkerLoop(): Promise<void> {
    while (true) {
        const result = await evaluateDuePredictionOutcomes();
        if (result.evaluatedPredictions > 0 || result.lessonsWritten > 0) {
            console.log(JSON.stringify(result));
        }

        await sleep(config.outcomeEvaluatorPollSeconds * 1000);
    }
}

async function main(): Promise<void> {
    await ensureDuckDbSchema();

    if (hasFlag("--once")) {
        const result = await evaluateDuePredictionOutcomes();
        console.log(JSON.stringify(result, null, 2));
        return;
    }

    await runWorkerLoop();
}

void main().catch((error) => {
    console.error(
        error instanceof Error ? error.message : "Unexpected outcome evaluator failure",
    );
    process.exit(1);
});
