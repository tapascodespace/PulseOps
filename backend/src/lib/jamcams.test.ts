import test from "node:test";
import assert from "node:assert/strict";
import {
    analyzeJamCamTelemetry,
    compareJamCamTelemetry,
    normalizeJamCamPlace,
    selectRouteJamCams,
    summarizeMatchedJamCams,
    type JamCamCamera,
} from "./jamcams";
import type { JamCamCvAnalysis } from "./jamcam-cv";

function createCamera(overrides: Partial<JamCamCamera> = {}): JamCamCamera {
    return {
        jamcamId: overrides.jamcamId ?? "JamCams_1",
        commonName: overrides.commonName ?? "Main Rd / High St",
        lat: overrides.lat ?? 51.5,
        lon: overrides.lon ?? -0.1,
        available: overrides.available ?? true,
        imageUrl: overrides.imageUrl ?? "https://example.com/test.jpg",
        videoUrl: overrides.videoUrl ?? "https://example.com/test.mp4",
        view: overrides.view ?? "West",
        payloadModifiedAt: overrides.payloadModifiedAt ?? "2026-04-25T10:00:00.000Z",
        fetchedAt: overrides.fetchedAt ?? "2026-04-25T10:00:00.000Z",
        lastSeenAt: overrides.lastSeenAt ?? "2026-04-25T10:00:00.000Z",
        sourceJson: overrides.sourceJson ?? "{}",
    };
}

function createAnalysis(overrides: Partial<JamCamCvAnalysis> = {}): JamCamCvAnalysis {
    return {
        sourceType: overrides.sourceType ?? "video",
        framesAnalyzed: overrides.framesAnalyzed ?? 6,
        averageMotionScore: overrides.averageMotionScore ?? 0.34,
        stoppedVehicleRatio: overrides.stoppedVehicleRatio ?? 0.71,
        queueDensity: overrides.queueDensity ?? 0.74,
        junctionBlockageProbability: overrides.junctionBlockageProbability ?? 0.68,
        confidence: overrides.confidence ?? 0.83,
        frameWidth: overrides.frameWidth ?? 320,
        frameHeight: overrides.frameHeight ?? 180,
        analysisDurationMs: overrides.analysisDurationMs ?? 420,
        motionMean: overrides.motionMean ?? 0.18,
        motionP90: overrides.motionP90 ?? 0.41,
        decoder: overrides.decoder ?? "ffmpeg_rawvideo_pipe",
    };
}

test("normalizeJamCamPlace extracts expected fields", () => {
    const camera = normalizeJamCamPlace({
        id: "JamCams_00001.07450",
        commonName: "Piccadilly Circus",
        lat: 51.5096,
        lon: -0.13484,
        additionalProperties: [
            { key: "available", value: "true", modified: "2026-04-21T21:05:08.163Z" },
            { key: "imageUrl", value: "https://example.com/a.jpg" },
            { key: "videoUrl", value: "https://example.com/a.mp4" },
            { key: "view", value: "Piccadilly Circus" },
        ],
    });

    assert.ok(camera);
    assert.equal(camera?.jamcamId, "JamCams_00001.07450");
    assert.equal(camera?.available, true);
    assert.equal(camera?.imageUrl, "https://example.com/a.jpg");
    assert.equal(camera?.videoUrl, "https://example.com/a.mp4");
    assert.equal(camera?.view, "Piccadilly Circus");
});

test("selectRouteJamCams prioritizes corridor matches and backfills to five", () => {
    const routePoints = [
        { lat: 51.5, lon: -0.11 },
        { lat: 51.5, lon: -0.09 },
    ];
    const matches = selectRouteJamCams(routePoints, [
        createCamera({ jamcamId: "1", lon: -0.1 }),
        createCamera({ jamcamId: "2", lon: -0.1005 }),
        createCamera({ jamcamId: "3", lon: -0.101 }),
        createCamera({ jamcamId: "4", lon: -0.102 }),
        createCamera({ jamcamId: "5", lon: -0.14, available: false }),
        createCamera({ jamcamId: "6", lon: -0.141, available: false }),
    ]);

    assert.equal(matches.length, 6);
    assert.equal(matches[0].inCorridor, true);
    assert.deepEqual(
        matches
            .filter((match) => !match.inCorridor)
            .map((match) => match.camera.jamcamId)
            .sort(),
        ["5", "6"],
    );
});

test("analyzeJamCamTelemetry maps cv2 summaries to bounded telemetry", async () => {
    const telemetry = await analyzeJamCamTelemetry(
        "55",
        createCamera(),
        "2026-04-25T10:00:00.000Z",
        async () => createAnalysis(),
    );

    assert.equal(telemetry.routeId, "55");
    assert.equal(telemetry.telemetrySource, "opencv_optical_flow");
    assert.equal(telemetry.fallbackReason, null);
    assert.ok(telemetry.averageMotionScore >= 0 && telemetry.averageMotionScore <= 1);
    assert.ok(telemetry.stoppedVehicleRatio >= 0 && telemetry.stoppedVehicleRatio <= 1);
    assert.ok(telemetry.queueDensity >= 0 && telemetry.queueDensity <= 1);
    assert.ok(telemetry.junctionBlockageProbability >= 0);
    assert.ok(["low", "medium", "high", "critical"].includes(telemetry.severity));
    assert.equal(JSON.parse(telemetry.metaJson).framesAnalyzed, 6);
    assert.equal(JSON.parse(telemetry.metaJson).decoder, "ffmpeg_rawvideo_pipe");
    assert.equal(telemetry.metaJson.includes("https://example.com/test.mp4"), false);
});

test("summarizeMatchedJamCams aggregates latest telemetry", async () => {
    const telemetry = await analyzeJamCamTelemetry(
        "55",
        createCamera(),
        "2026-04-25T10:00:00.000Z",
        async () => createAnalysis(),
    );
    const summary = summarizeMatchedJamCams("55", [
        {
            rank: 1,
            distanceToRouteM: 12,
            inCorridor: true,
            camera: createCamera(),
            latestTelemetry: telemetry,
        },
        {
            rank: 2,
            distanceToRouteM: 18,
            inCorridor: true,
            camera: createCamera({ jamcamId: "2" }),
            latestTelemetry: null,
        },
    ]);

    assert.equal(summary.routeId, "55");
    assert.equal(summary.matchedCameraCount, 2);
    assert.equal(summary.telemetryCount, 1);
    assert.equal(summary.estimatedDelayImpactMin, telemetry.delayImpactMin);
});

test("compareJamCamTelemetry sorts by severity, confidence, then freshness", async () => {
    const low = await analyzeJamCamTelemetry(
        "55",
        createCamera({ jamcamId: "1" }),
        "2026-04-25T10:00:00.000Z",
        async () => createAnalysis({ queueDensity: 0.2, junctionBlockageProbability: 0.2 }),
    );
    const high = {
        ...(await analyzeJamCamTelemetry(
            "55",
            createCamera({ jamcamId: "2" }),
            "2026-04-25T10:01:00.000Z",
            async () => createAnalysis(),
        )),
        severity: "critical" as const,
        confidence: 0.9,
    };

    assert.ok(compareJamCamTelemetry(high, low) < 0);
});
