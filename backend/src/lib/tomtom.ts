import { config } from "../config";
import { ExternalApiError, fetchJson } from "./http";
import { RoadSegment } from "./road-segments";

type TomTomFlowSegmentResponse = {
    flowSegmentData?: {
        frc?: string;
        currentSpeed?: number;
        freeFlowSpeed?: number;
        currentTravelTime?: number;
        freeFlowTravelTime?: number;
        confidence?: number;
        roadClosure?: boolean;
        coordinates?: {
            coordinate?: Array<{
                latitude?: number;
                longitude?: number;
            }>;
        };
    };
    error?: string;
    httpStatusCode?: number;
    detailedError?: {
        message?: string;
    };
};

export type TrafficConditions = {
    segmentId: string;
    provider: "tomtom";
    trafficScore: number;
    currentSpeed: number | null;
    freeFlowSpeed: number | null;
    currentTravelTime: number | null;
    freeFlowTravelTime: number | null;
    confidence: number | null;
    roadClosure: boolean;
    frc: string | null;
    coordinates: Array<{
        lat: number | null;
        lon: number | null;
    }>;
};

function roundNumber(value: number | null): number | null {
    return value === null ? null : Number(value.toFixed(2));
}

function clampTrafficScore(value: number): number {
    return Math.max(0, Math.min(100, value));
}

function calculateTrafficScore(
    currentSpeed: number | undefined,
    freeFlowSpeed: number | undefined,
    roadClosure: boolean,
): number {
    if (roadClosure) {
        return 100;
    }

    if (
        typeof currentSpeed !== "number" ||
        typeof freeFlowSpeed !== "number" ||
        !Number.isFinite(currentSpeed) ||
        !Number.isFinite(freeFlowSpeed) ||
        !freeFlowSpeed ||
        freeFlowSpeed <= 0
    ) {
        return 0;
    }

    const ratio = 1 - currentSpeed / freeFlowSpeed;
    return Math.round(clampTrafficScore(ratio * 100));
}

export const tomtomClient = {
    configured(): boolean {
        return Boolean(config.tomtomApiKey);
    },

    async getTrafficConditionsAt(options: {
        segmentId: string;
        lat: number;
        lon: number;
        zoom: number;
    }): Promise<TrafficConditions> {
        if (!config.tomtomApiKey) {
            throw new ExternalApiError(503, "TomTom API key is not configured");
        }

        const response = await fetchJson<TomTomFlowSegmentResponse>({
            baseUrl: config.tomtomBaseUrl,
            path: `/traffic/services/4/flowSegmentData/absolute/${options.zoom}/json`,
            query: {
                key: config.tomtomApiKey,
                point: `${options.lat},${options.lon}`,
                unit: "kmph",
            },
            providerName: "TomTom",
        });

        const data = response.flowSegmentData;

        if (!data) {
            throw new ExternalApiError(
                response.httpStatusCode ?? 502,
                "TomTom response did not include flow segment data",
                response.detailedError?.message ?? response.error,
            );
        }

        return {
            segmentId: options.segmentId,
            provider: "tomtom",
            trafficScore: calculateTrafficScore(
                data.currentSpeed,
                data.freeFlowSpeed,
                Boolean(data.roadClosure),
            ),
            currentSpeed: roundNumber(data.currentSpeed ?? null),
            freeFlowSpeed: roundNumber(data.freeFlowSpeed ?? null),
            currentTravelTime: roundNumber(data.currentTravelTime ?? null),
            freeFlowTravelTime: roundNumber(data.freeFlowTravelTime ?? null),
            confidence: roundNumber(data.confidence ?? null),
            roadClosure: Boolean(data.roadClosure),
            frc: data.frc ?? null,
            coordinates: (data.coordinates?.coordinate ?? []).map((coordinate) => ({
                lat:
                    typeof coordinate.latitude === "number"
                        ? coordinate.latitude
                        : null,
                lon:
                    typeof coordinate.longitude === "number"
                        ? coordinate.longitude
                        : null,
            })),
        };
    },

    async getTrafficConditions(segment: RoadSegment): Promise<TrafficConditions> {
        return this.getTrafficConditionsAt({
            segmentId: segment.segmentId,
            lat: segment.lat,
            lon: segment.lon,
            zoom: segment.zoom,
        });
    },
};
