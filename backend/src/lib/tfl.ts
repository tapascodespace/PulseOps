import { config } from "../config";
import { appendQueryParams } from "./http";

export type ServiceType = "Regular" | "Night";
export type RouteDirection = "inbound" | "outbound" | "all";

export type TflLineStatus = {
    statusSeverityDescription?: string;
    reason?: string;
};

export type TflRouteSection = {
    name?: string;
    direction?: string;
    destination?: string;
    originator?: string;
    serviceType?: string;
};

export type TflLine = {
    id?: string;
    name?: string;
    modeName?: string;
    routeSections?: TflRouteSection[];
    lineStatuses?: TflLineStatus[];
};

export type TflPrediction = {
    id?: string;
    tripId?: string;
    vehicleId?: string;
    naptanId?: string;
    stationName?: string;
    lineId?: string;
    lineName?: string;
    platformName?: string;
    direction?: string;
    destinationName?: string;
    expectedArrival?: string;
    timeToStation?: number;
    towards?: string;
    modeName?: string;
    bearing?: string;
    timestamp?: string;
    lat?: number;
    lon?: number;
};

export type TflRouteStopPoint = {
    id?: string;
    name?: string;
    lat?: number;
    lon?: number;
    indicator?: string;
    stopLetter?: string;
    towards?: string;
    zone?: string;
};

export type TflStopPointSequence = {
    branchId?: number;
    serviceType?: string;
    direction?: string;
    stopPoint?: TflRouteStopPoint[];
};

export type TflRouteSequence = {
    lineId?: string;
    lineName?: string;
    direction?: string;
    stopPointSequences?: TflStopPointSequence[];
};

export type TflAdditionalProperty = {
    category?: string;
    key?: string;
    sourceSystemKey?: string;
    value?: string;
    modified?: string;
};

export type TflPlace = {
    id?: string;
    url?: string;
    commonName?: string;
    placeType?: string;
    additionalProperties?: TflAdditionalProperty[];
    lat?: number;
    lon?: number;
};

export class TflApiError extends Error {
    statusCode: number;
    details?: string;

    constructor(statusCode: number, message: string, details?: string) {
        super(message);
        this.name = "TflApiError";
        this.statusCode = statusCode;
        this.details = details;
    }
}

async function fetchJson<T>(
    path: string,
    query?: Record<
        string,
        string | number | boolean | Array<string | number | boolean> | undefined
    >,
): Promise<T> {
    const url = new URL(path, config.tflBaseUrl);
    appendQueryParams(url, query);
    url.searchParams.set("app_key", config.tflAppKey);
    if (config.tflAppId) {
        url.searchParams.set("app_id", config.tflAppId);
    }

    let response: Response;

    try {
        response = await fetch(url, {
            headers: {
                accept: "application/json",
            },
            signal: AbortSignal.timeout(10_000),
        });
    } catch (error) {
        throw new TflApiError(
            502,
            "Failed to reach TfL",
            error instanceof Error ? error.message : undefined,
        );
    }

    if (!response.ok) {
        throw new TflApiError(
            response.status,
            "TfL request failed",
            await response.text(),
        );
    }

    return (await response.json()) as T;
}

export const tflClient = {
    async getRoutesByMode(
        mode: string,
        serviceType: ServiceType,
    ): Promise<TflLine[]> {
        return fetchJson<TflLine[]>(`/Line/Mode/${encodeURIComponent(mode)}/Route`, {
            serviceTypes: serviceType,
        });
    },

    async getRoute(routeId: string): Promise<TflLine | null> {
        const result = await fetchJson<TflLine[]>(
            `/Line/${encodeURIComponent(routeId)}`,
        );
        return result[0] ?? null;
    },

    async getRouteSequence(
        routeId: string,
        direction: RouteDirection,
        serviceType: ServiceType,
    ): Promise<TflRouteSequence> {
        return fetchJson<TflRouteSequence>(
            `/Line/${encodeURIComponent(routeId)}/Route/Sequence/${direction}`,
            {
                serviceTypes: serviceType,
            },
        );
    },

    async getRouteArrivals(routeId: string): Promise<TflPrediction[]> {
        return fetchJson<TflPrediction[]>(
            `/Line/${encodeURIComponent(routeId)}/Arrivals`,
        );
    },

    async getVehicleArrivals(vehicleId: string): Promise<TflPrediction[]> {
        return fetchJson<TflPrediction[]>(
            `/Vehicle/${encodeURIComponent(vehicleId)}/Arrivals`,
        );
    },

    async getPlacesByType(placeType: string): Promise<TflPlace[]> {
        return fetchJson<TflPlace[]>(
            `/Place/Type/${encodeURIComponent(placeType)}`,
        );
    },
};
