import { existsSync, readFileSync } from "node:fs";
import { config } from "../config";

export type RoadSegment = {
    segmentId: string;
    name: string;
    roadLabel: string | null;
    lat: number;
    lon: number;
    zoom: number;
    weatherLat: number;
    weatherLon: number;
};

const DEFAULT_SEGMENTS: RoadSegment[] = [
    {
        segmentId: "a12-eastern-avenue",
        name: "A12 Eastern Avenue",
        roadLabel: "A12",
        lat: 51.59213,
        lon: 0.05572,
        zoom: 12,
        weatherLat: 51.59213,
        weatherLon: 0.05572,
    },
];

function isFiniteNumber(value: unknown): value is number {
    return typeof value === "number" && Number.isFinite(value);
}

function assertSegment(candidate: unknown): RoadSegment {
    if (typeof candidate !== "object" || candidate === null) {
        throw new Error("Invalid road segment entry");
    }

    const value = candidate as Record<string, unknown>;

    if (
        typeof value.segmentId !== "string" ||
        typeof value.name !== "string" ||
        !isFiniteNumber(value.lat) ||
        !isFiniteNumber(value.lon)
    ) {
        throw new Error("Road segment entry is missing required fields");
    }

    return {
        segmentId: value.segmentId.trim(),
        name: value.name.trim(),
        roadLabel:
            typeof value.roadLabel === "string" && value.roadLabel.trim()
                ? value.roadLabel.trim()
                : null,
        lat: value.lat,
        lon: value.lon,
        zoom:
            isFiniteNumber(value.zoom) && value.zoom >= 0 && value.zoom <= 22
                ? Math.trunc(value.zoom)
                : 12,
        weatherLat: isFiniteNumber(value.weatherLat) ? value.weatherLat : value.lat,
        weatherLon: isFiniteNumber(value.weatherLon) ? value.weatherLon : value.lon,
    };
}

function loadConfiguredSegments(): RoadSegment[] {
    const path = config.roadSegmentsJsonPath;

    if (!path) {
        return DEFAULT_SEGMENTS;
    }

    if (!existsSync(path)) {
        throw new Error(`ROAD_SEGMENTS_JSON file not found: ${path}`);
    }

    const raw = JSON.parse(readFileSync(path, "utf8")) as unknown;

    if (!Array.isArray(raw)) {
        throw new Error("ROAD_SEGMENTS_JSON must contain an array");
    }

    return raw.map(assertSegment);
}

export const roadSegments = loadConfiguredSegments();

export function listRoadSegments(): RoadSegment[] {
    return roadSegments.map((segment) => ({ ...segment }));
}

export function getRoadSegment(segmentId: string): RoadSegment | undefined {
    return roadSegments.find((segment) => segment.segmentId === segmentId);
}
