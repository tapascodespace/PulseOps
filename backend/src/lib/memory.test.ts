import test from "node:test";
import assert from "node:assert/strict";
import {
    NoopMemoryProvider,
    sanitizeMemoryMetadata,
} from "./memory";

test("sanitizeMemoryMetadata removes raw JamCam media and frame fields", () => {
    const sanitized = sanitizeMemoryMetadata({
        severity: "high",
        imageUrl: "https://example.com/raw.jpg",
        video_url: "https://example.com/raw.mp4",
        opticalFlowFrames: ["raw-frame"],
        rawFrameBytes: "abc123",
        videoFramePreview: "base64",
        nested: {
            sourceJson: "{raw}",
            confidence: 0.8,
        },
    });

    assert.equal(sanitized.severity, "high");
    assert.equal("imageUrl" in sanitized, false);
    assert.equal("video_url" in sanitized, false);
    assert.equal("opticalFlowFrames" in sanitized, false);
    assert.equal("rawFrameBytes" in sanitized, false);
    assert.equal("videoFramePreview" in sanitized, false);
    assert.deepEqual(sanitized.nested, { confidence: 0.8 });
});

test("NoopMemoryProvider safely accepts remember and returns empty recall", async () => {
    const provider = new NoopMemoryProvider();

    await provider.remember({
        eventType: "route_pattern_lesson",
        routeId: "55",
        observedSignal: "test",
    });
    const result = await provider.recall({ routeId: "55" });

    assert.equal(result.provider, "noop");
    assert.equal(result.count, 0);
    assert.deepEqual(result.lessons, []);
});
