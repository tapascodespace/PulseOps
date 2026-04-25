import test from "node:test";
import assert from "node:assert/strict";
import { evaluatePredictionOutcome } from "./outcome-evaluator";

test("evaluatePredictionOutcome marks worsening delays as a useful prediction", () => {
    const evaluation = evaluatePredictionOutcome(
        { count: 10, avgTimeToStationSec: 180 },
        { count: 12, avgTimeToStationSec: 330 },
    );

    assert.equal(evaluation.classification, "delay_worsened");
    assert.equal(evaluation.worked, true);
    assert.ok(evaluation.confidence > 0.5);
});

test("evaluatePredictionOutcome marks sparse snapshots as insufficient data", () => {
    const evaluation = evaluatePredictionOutcome(
        { count: 1, avgTimeToStationSec: 180 },
        { count: 2, avgTimeToStationSec: 330 },
    );

    assert.equal(evaluation.classification, "insufficient_data");
    assert.equal(evaluation.worked, null);
});
