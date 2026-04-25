import { FastifyInstance, FastifyReply } from "fastify";
import { config } from "./config";
import { fetchWithCache, MemoryCache } from "./lib/cache";
import { buildCorridorSignals, deriveRouteCorridor } from "./lib/corridor-signals";
import { delayDatabase } from "./lib/db";
import { duckDbQuery, coerceNumber } from "./lib/duckdb";
import { getGtfsRouteStops } from "./lib/gtfs";
import { ExternalApiError } from "./lib/http";
import { LocationWeather, openMeteoClient } from "./lib/open-meteo";
import {
    createRecorderJob,
    getRecorderJob,
    listRecorderJobs,
    updateRecorderJobStatus,
} from "./lib/recorders";
import { getRoadSegment, listRoadSegments } from "./lib/road-segments";
import { getQsiCurrentQuarterByRoute } from "./lib/qsi-current-quarter";
import { getRoutePerformance } from "./lib/route-performance";
import { TomTomIncident, tomtomIncidentsClient } from "./lib/tomtom-incidents";
import { TrafficConditions, tomtomClient } from "./lib/tomtom";
import {
    RouteDirection,
    ServiceType,
    TflApiError,
    TflLine,
    TflPrediction,
    TflRouteSequence,
    tflClient,
} from "./lib/tfl";

const VALID_ID = /^[A-Za-z0-9_-]+$/;
const VALID_QUERY = /^[A-Za-z0-9 _-]+$/;
const DEFAULT_MODE = "bus";
const trafficCache = new MemoryCache<TrafficConditions>();
const weatherCache = new MemoryCache<LocationWeather>();
const incidentsCache = new MemoryCache<TomTomIncident[]>();

type RouteListQuery = {
    mode?: string;
    query?: string;
    serviceType?: ServiceType;
    limit?: string;
};

type RouteParams = {
    routeId: string;
};

type VehicleParams = {
    vehicleId: string;
};

type SegmentParams = {
    segmentId: string;
};

type JobParams = {
    jobId: string;
};

type RouteArrivalsQuery = {
    stopPointId?: string;
    limit?: string;
};

type RouteSequenceQuery = {
    direction?: RouteDirection;
    serviceType?: ServiceType;
};

type DelaySummaryQuery = {
    days?: string;
};

type DelayAverageQuery = {
    days?: string;
    limit?: string;
};

type RefreshQuery = {
    refresh?: string;
};

type CreateRecorderBody = {
    routes?: string[];
    intervalSeconds?: number;
    startAt?: string;
    endAt?: string | null;
    notes?: string;
};

function assertId(value: string, label: string): string {
    const normalized = value.trim();

    if (!normalized || !VALID_ID.test(normalized)) {
        throw new Error(`Invalid ${label}`);
    }

    return normalized;
}

function parseOptionalQuery(value?: string): string | undefined {
    if (!value) {
        return undefined;
    }

    const normalized = value.trim();

    if (!normalized) {
        return undefined;
    }

    if (normalized.length > 50 || !VALID_QUERY.test(normalized)) {
        throw new Error("Invalid query");
    }

    return normalized;
}

function parseLimit(value?: string, fallback = 25, max = 100): number {
    if (!value) {
        return fallback;
    }

    const parsed = Number(value);

    if (!Number.isInteger(parsed) || parsed < 1 || parsed > max) {
        throw new Error(`Limit must be between 1 and ${max}`);
    }

    return parsed;
}

function parsePositiveDays(value?: string): number {
    return parseLimit(value, 30, 365);
}

function parseServiceType(value?: ServiceType): ServiceType {
    return value === "Night" ? "Night" : "Regular";
}

function parseDirection(value?: RouteDirection): RouteDirection {
    if (value === "inbound" || value === "outbound" || value === "all") {
        return value;
    }

    return "all";
}

function parseRefresh(value?: string): boolean {
    return value === "true" || value === "1";
}

function normalizeStatuses(line: TflLine) {
    return (line.lineStatuses ?? []).map((status) => ({
        severity: status.statusSeverityDescription ?? null,
        reason: status.reason ?? null,
    }));
}

function normalizeRoutes(line: TflLine) {
    const seen = new Set<string>();

    return (line.routeSections ?? []).flatMap((section) => {
        const normalized = {
            name: section.name ?? null,
            direction: section.direction ?? null,
            origin: section.originator ?? null,
            destination: section.destination ?? null,
            serviceType: section.serviceType ?? null,
        };
        const key = JSON.stringify(normalized);

        if (seen.has(key)) {
            return [];
        }

        seen.add(key);
        return [normalized];
    });
}

function normalizeLine(line: TflLine) {
    return {
        id: line.id ?? null,
        name: line.name ?? null,
        mode: line.modeName ?? null,
        statuses: normalizeStatuses(line),
        routes: normalizeRoutes(line),
    };
}

function normalizePrediction(prediction: TflPrediction) {
    return {
        predictionId: prediction.id ?? null,
        tripId: prediction.tripId ?? null,
        vehicleId: prediction.vehicleId ?? null,
        routeId: prediction.lineId ?? null,
        routeName: prediction.lineName ?? null,
        stopPointId: prediction.naptanId ?? null,
        stopName: prediction.stationName ?? null,
        stopIndicator: prediction.platformName ?? null,
        direction: prediction.direction ?? null,
        destination: prediction.destinationName ?? null,
        towards: prediction.towards ?? null,
        etaSeconds: prediction.timeToStation ?? null,
        expectedArrival: prediction.expectedArrival ?? null,
        mode: prediction.modeName ?? null,
        bearing: prediction.bearing ?? null,
        timestamp: prediction.timestamp ?? null,
        lat: prediction.lat ?? null,
        lon: prediction.lon ?? null,
    };
}

function normalizeArrivals(
    predictions: TflPrediction[],
    options: { stopPointId?: string; limit: number },
) {
    return predictions
        .filter((prediction) =>
            options.stopPointId
                ? prediction.naptanId === options.stopPointId
                : true,
        )
        .sort((left, right) => {
            const leftEta = left.timeToStation ?? Number.MAX_SAFE_INTEGER;
            const rightEta = right.timeToStation ?? Number.MAX_SAFE_INTEGER;
            return leftEta - rightEta;
        })
        .slice(0, options.limit)
        .map(normalizePrediction);
}

function buildStopPointCoordinateIndex(sequence: TflRouteSequence) {
    const index = new Map<string, { lat: number | null; lon: number | null }>();

    for (const branch of sequence.stopPointSequences ?? []) {
        for (const stop of branch.stopPoint ?? []) {
            if (!stop.id || index.has(stop.id)) {
                continue;
            }

            index.set(stop.id, {
                lat: stop.lat ?? null,
                lon: stop.lon ?? null,
            });
        }
    }

    return index;
}

function normalizeVehicles(
    predictions: TflPrediction[],
    limit: number,
    stopPointCoordinates?: Map<string, { lat: number | null; lon: number | null }>,
) {
    const byVehicle = new Map<string, TflPrediction>();

    for (const prediction of predictions) {
        const vehicleId = prediction.vehicleId?.trim();

        if (!vehicleId) {
            continue;
        }

        const existing = byVehicle.get(vehicleId);
        const currentEta = prediction.timeToStation ?? Number.MAX_SAFE_INTEGER;
        const existingEta = existing?.timeToStation ?? Number.MAX_SAFE_INTEGER;

        if (!existing || currentEta < existingEta) {
            byVehicle.set(vehicleId, prediction);
        }
    }

    return [...byVehicle.values()]
        .sort((left, right) => {
            const leftEta = left.timeToStation ?? Number.MAX_SAFE_INTEGER;
            const rightEta = right.timeToStation ?? Number.MAX_SAFE_INTEGER;
            return leftEta - rightEta;
        })
        .slice(0, limit)
        .map((prediction) => {
            const stopCoordinates = prediction.naptanId
                ? stopPointCoordinates?.get(prediction.naptanId)
                : undefined;
            const lat = prediction.lat ?? stopCoordinates?.lat ?? null;
            const lon = prediction.lon ?? stopCoordinates?.lon ?? null;
            const positionSource =
                prediction.lat !== undefined && prediction.lon !== undefined
                    ? "prediction"
                    : stopCoordinates
                      ? "stopPoint"
                      : null;

            return {
                vehicleId: prediction.vehicleId ?? null,
                tripId: prediction.tripId ?? null,
                routeId: prediction.lineId ?? null,
                routeName: prediction.lineName ?? null,
                destination: prediction.destinationName ?? null,
                nextStopPointId: prediction.naptanId ?? null,
                nextStopName: prediction.stationName ?? null,
                etaSeconds: prediction.timeToStation ?? null,
                bearing: prediction.bearing ?? null,
                lat,
                lon,
                positionSource,
                timestamp: prediction.timestamp ?? null,
            };
        });
}

function normalizeSequence(sequence: TflRouteSequence) {
    return {
        routeId: sequence.lineId ?? null,
        routeName: sequence.lineName ?? null,
        direction: sequence.direction ?? null,
        branches: (sequence.stopPointSequences ?? []).map((branch) => ({
            branchId: branch.branchId ?? null,
            serviceType: branch.serviceType ?? null,
            direction: branch.direction ?? null,
            stopPoints: (branch.stopPoint ?? []).map((stop) => ({
                id: stop.id ?? null,
                name: stop.name ?? null,
                lat: stop.lat ?? null,
                lon: stop.lon ?? null,
                indicator: stop.indicator ?? stop.stopLetter ?? null,
                towards: stop.towards ?? null,
                zone: stop.zone ?? null,
            })),
        })),
    };
}

function routeScore(route: ReturnType<typeof normalizeLine>, query?: string): number {
    if (!query) {
        return 0;
    }

    const routeId = route.id?.toLowerCase() ?? "";
    const routeName = route.name?.toLowerCase() ?? "";
    const search = query.toLowerCase();

    if (routeId === search) {
        return 0;
    }

    if (routeId.startsWith(search)) {
        return 1;
    }

    if (routeName.startsWith(search)) {
        return 2;
    }

    if (routeId.includes(search)) {
        return 3;
    }

    if (routeName.includes(search)) {
        return 4;
    }

    return 5;
}

function filterAndSortRoutes(routes: TflLine[], query?: string, limit = 50) {
    const normalizedQuery = query?.toLowerCase();
    const filtered = routes
        .map(normalizeLine)
        .filter((route) => {
            if (!normalizedQuery) {
                return true;
            }

            const id = route.id?.toLowerCase() ?? "";
            const name = route.name?.toLowerCase() ?? "";
            return id.includes(normalizedQuery) || name.includes(normalizedQuery);
        })
        .sort((left, right) => {
            const score = routeScore(left, query) - routeScore(right, query);

            if (score !== 0) {
                return score;
            }

            return (left.id ?? "").localeCompare(right.id ?? "", undefined, {
                numeric: true,
                sensitivity: "base",
            });
        });

    return filtered.slice(0, limit);
}

function normalizeSegmentWeather(weather: LocationWeather, segmentId: string) {
    return {
        segmentId,
        provider: weather.provider,
        current: weather.current,
        hourlyPreview: weather.hourlyPreview,
    };
}

function normalizeLondonWeather(weather: LocationWeather) {
    return {
        location: "London",
        provider: weather.provider,
        current: weather.current,
        hourlyPreview: weather.hourlyPreview,
    };
}

function sendUpstreamError(error: unknown, reply: FastifyReply) {
    if (error instanceof TflApiError || error instanceof ExternalApiError) {
        reply.code(error.statusCode).send({
            error: error.message,
            details: error.details ?? null,
        });
        return;
    }

    if (error instanceof Error) {
        reply.code(400).send({
            error: error.message,
        });
        return;
    }

    reply.code(500).send({
        error: "Unexpected server error",
    });
}

export async function registerRoutes(app: FastifyInstance): Promise<void> {
    app.get("/health", async () => ({
        ok: true,
        service: "pulseops-backend",
        providers: {
            tfl: {
                configured: Boolean(config.tflAppKey),
                baseUrl: config.tflBaseUrl,
            },
            tomtom: {
                configured: tomtomClient.configured(),
                baseUrl: config.tomtomBaseUrl,
            },
            tomtomIncidents: {
                configured: tomtomIncidentsClient.configured(),
                baseUrl: config.tomtomBaseUrl,
            },
            openMeteo: {
                configured: openMeteoClient.configured(),
                baseUrl: config.openMeteoBaseUrl,
            },
        },
        storage: {
            sqlitePath: delayDatabase.path,
            duckDbPath: config.duckDbPath,
        },
    }));

    app.get<{ Querystring: RouteListQuery }>("/api/routes", async (request, reply) => {
        try {
            const mode = assertId(request.query.mode ?? DEFAULT_MODE, "mode");
            const query = parseOptionalQuery(request.query.query);
            const serviceType = parseServiceType(request.query.serviceType);
            const limit = parseLimit(request.query.limit, 50, 200);
            const routes = await tflClient.getRoutesByMode(mode, serviceType);
            const items = filterAndSortRoutes(routes, query, limit);

            return {
                mode,
                query: query ?? null,
                serviceType,
                count: items.length,
                routes: items,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{ Params: RouteParams }>("/api/routes/:routeId", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const route = await tflClient.getRoute(routeId);

            if (!route) {
                reply.code(404).send({
                    error: "Route not found",
                });
                return;
            }

            const routeCatalog = route.modeName
                ? await tflClient.getRoutesByMode(route.modeName, "Regular")
                : [];
            const routeWithSections = routeCatalog.find(
                (candidate) => candidate.id === routeId,
            );

            return normalizeLine({
                ...route,
                routeSections: routeWithSections?.routeSections ?? route.routeSections,
            });
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: RouteParams;
        Querystring: RouteSequenceQuery;
    }>("/api/routes/:routeId/sequence", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const direction = parseDirection(request.query.direction);
            const serviceType = parseServiceType(request.query.serviceType);
            const sequence = await tflClient.getRouteSequence(
                routeId,
                direction,
                serviceType,
            );

            return normalizeSequence(sequence);
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: RouteParams;
        Querystring: RouteArrivalsQuery;
    }>("/api/routes/:routeId/arrivals", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const stopPointId = request.query.stopPointId
                ? assertId(request.query.stopPointId, "stopPointId")
                : undefined;
            const limit = parseLimit(request.query.limit, 25, 100);
            const arrivals = await tflClient.getRouteArrivals(routeId);
            const items = normalizeArrivals(arrivals, { stopPointId, limit });

            return {
                routeId,
                stopPointId: stopPointId ?? null,
                count: items.length,
                arrivals: items,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: RouteParams;
        Querystring: RouteArrivalsQuery;
    }>("/api/routes/:routeId/vehicles", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const limit = parseLimit(request.query.limit, 25, 100);
            const [arrivals, sequence] = await Promise.all([
                tflClient.getRouteArrivals(routeId),
                tflClient.getRouteSequence(routeId, "all", "Regular"),
            ]);
            const stopPointCoordinates = buildStopPointCoordinateIndex(sequence);
            const items = normalizeVehicles(arrivals, limit, stopPointCoordinates);

            return {
                routeId,
                count: items.length,
                vehicles: items,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: VehicleParams;
        Querystring: RouteArrivalsQuery;
    }>("/api/vehicles/:vehicleId/arrivals", async (request, reply) => {
        try {
            const vehicleId = assertId(request.params.vehicleId, "vehicleId");
            const limit = parseLimit(request.query.limit, 25, 100);
            const arrivals = await tflClient.getVehicleArrivals(vehicleId);
            const items = normalizeArrivals(arrivals, { limit });

            return {
                vehicleId,
                count: items.length,
                arrivals: items,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: RouteParams;
        Querystring: RouteArrivalsQuery;
    }>("/api/tfl/route/:routeId/arrivals", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const stopPointId = request.query.stopPointId
                ? assertId(request.query.stopPointId, "stopPointId")
                : undefined;
            const limit = parseLimit(request.query.limit, 25, 100);
            const arrivals = await tflClient.getRouteArrivals(routeId);
            const items = normalizeArrivals(arrivals, { stopPointId, limit });

            return {
                routeId,
                stopPointId: stopPointId ?? null,
                count: items.length,
                arrivals: items,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: RouteParams;
        Querystring: RouteArrivalsQuery;
    }>("/api/tfl/route/:routeId/vehicles", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const limit = parseLimit(request.query.limit, 25, 100);
            const [arrivals, sequence] = await Promise.all([
                tflClient.getRouteArrivals(routeId),
                tflClient.getRouteSequence(routeId, "all", "Regular"),
            ]);
            const stopPointCoordinates = buildStopPointCoordinateIndex(sequence);
            const items = normalizeVehicles(arrivals, limit, stopPointCoordinates);

            return {
                routeId,
                count: items.length,
                vehicles: items,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: RouteParams;
        Querystring: DelaySummaryQuery;
    }>("/api/routes/:routeId/delays/summary", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const days = parsePositiveDays(request.query.days);

            return delayDatabase.getRouteDelaySummary(routeId, days);
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Querystring: DelayAverageQuery;
    }>("/api/delays/routes/average", async (request, reply) => {
        try {
            const days = parsePositiveDays(request.query.days);
            const limit = parseLimit(request.query.limit, 100, 500);
            const routes = delayDatabase.getAverageDelayByRoute(days, limit);

            return {
                days,
                count: routes.length,
                routes,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{ Params: RouteParams }>("/api/baseline/route/:routeId", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const periods = await getRoutePerformance(routeId);
            const qsiCurrentQuarter = await getQsiCurrentQuarterByRoute(routeId);
            const latest = periods[0] ?? null;
            const exceedsStandard =
                latest !== null &&
                latest.ewtMin !== null &&
                latest.minimumEwtStandard !== null &&
                latest.ewtMin > latest.minimumEwtStandard;

            return {
                routeId,
                count: periods.length,
                latest,
                trendSummary: latest
                    ? {
                          exceedsStandard,
                          message: exceedsStandard
                              ? "This route has historically exceeded its EWT standard."
                              : "This route is within or below its latest EWT standard.",
                      }
                    : null,
                periods,
                routePerformance: {
                    count: periods.length,
                    latest,
                    trendSummary: latest
                        ? {
                              exceedsStandard,
                              message: exceedsStandard
                                  ? "This route has historically exceeded its EWT standard."
                                  : "This route is within or below its latest EWT standard.",
                          }
                        : null,
                    periods,
                },
                currentQuarterQsi: {
                    count: qsiCurrentQuarter.length,
                    records: qsiCurrentQuarter,
                },
                coverage: {
                    hasRoutePerformance: periods.length > 0,
                    hasCurrentQuarterQsi: qsiCurrentQuarter.length > 0,
                },
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{ Params: RouteParams }>("/api/static/route/:routeId/stops", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const stops = await getGtfsRouteStops(routeId);

            return {
                routeId,
                count: stops.length,
                stops,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get("/api/road-segments", async () => {
        const segments = listRoadSegments();

        return {
            count: segments.length,
            segments,
        };
    });

    app.get<{
        Params: SegmentParams;
        Querystring: RefreshQuery;
    }>("/api/road-segments/:segmentId/traffic", async (request, reply) => {
        try {
            const segmentId = assertId(request.params.segmentId, "segmentId");
            const segment = getRoadSegment(segmentId);

            if (!segment) {
                reply.code(404).send({
                    error: "Road segment not found",
                });
                return;
            }

            const refresh = parseRefresh(request.query.refresh);
            const result = await fetchWithCache({
                cache: trafficCache,
                key: `segment:${segment.segmentId}`,
                ttlMs: config.trafficCacheTtlSeconds * 1000,
                refresh,
                load: () => tomtomClient.getTrafficConditions(segment),
            });

            return {
                ...result.value,
                ...result.meta,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: SegmentParams;
        Querystring: RefreshQuery;
    }>("/api/road-segments/:segmentId/weather", async (request, reply) => {
        try {
            const segmentId = assertId(request.params.segmentId, "segmentId");
            const segment = getRoadSegment(segmentId);

            if (!segment) {
                reply.code(404).send({
                    error: "Road segment not found",
                });
                return;
            }

            const refresh = parseRefresh(request.query.refresh);
            const result = await fetchWithCache({
                cache: weatherCache,
                key: `segment:${segment.segmentId}`,
                ttlMs: config.weatherCacheTtlSeconds * 1000,
                refresh,
                load: () => openMeteoClient.getSegmentWeather(segment),
            });

            return {
                ...normalizeSegmentWeather(result.value, segment.segmentId),
                ...result.meta,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: SegmentParams;
        Querystring: RefreshQuery;
    }>("/api/road-segments/:segmentId/conditions", async (request, reply) => {
        try {
            const segmentId = assertId(request.params.segmentId, "segmentId");
            const segment = getRoadSegment(segmentId);

            if (!segment) {
                reply.code(404).send({
                    error: "Road segment not found",
                });
                return;
            }

            const refresh = parseRefresh(request.query.refresh);
            const [traffic, weather] = await Promise.all([
                fetchWithCache({
                    cache: trafficCache,
                    key: `segment:${segment.segmentId}`,
                    ttlMs: config.trafficCacheTtlSeconds * 1000,
                    refresh,
                    load: () => tomtomClient.getTrafficConditions(segment),
                }),
                fetchWithCache({
                    cache: weatherCache,
                    key: `segment:${segment.segmentId}`,
                    ttlMs: config.weatherCacheTtlSeconds * 1000,
                    refresh,
                    load: () => openMeteoClient.getSegmentWeather(segment),
                }),
            ]);

            return {
                segment,
                traffic: {
                    ...traffic.value,
                    ...traffic.meta,
                },
                weather: {
                    ...normalizeSegmentWeather(weather.value, segment.segmentId),
                    ...weather.meta,
                },
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{ Querystring: RefreshQuery }>("/api/weather/london", async (request, reply) => {
        try {
            const refresh = parseRefresh(request.query.refresh);
            const result = await fetchWithCache({
                cache: weatherCache,
                key: "weather:london",
                ttlMs: config.weatherCacheTtlSeconds * 1000,
                refresh,
                load: () =>
                    openMeteoClient.getWeatherForLocation({
                        locationId: "london",
                        lat: config.openMeteoLondonLat,
                        lon: config.openMeteoLondonLon,
                        timezone: "Europe/London",
                    }),
            });

            return {
                ...normalizeLondonWeather(result.value),
                ...result.meta,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{
        Params: RouteParams;
        Querystring: RefreshQuery;
    }>("/api/corridor/route/:routeId/signals", async (request, reply) => {
        try {
            const routeId = assertId(request.params.routeId, "routeId");
            const refresh = parseRefresh(request.query.refresh);
            const corridor = await deriveRouteCorridor(routeId);

            const [traffic, incidents, weather] = await Promise.all([
                fetchWithCache({
                    cache: trafficCache,
                    key: `route-traffic:${routeId}`,
                    ttlMs: config.trafficCacheTtlSeconds * 1000,
                    refresh,
                    load: () =>
                        tomtomClient.getTrafficConditionsAt({
                            segmentId: routeId,
                            lat: corridor.flowLat,
                            lon: corridor.flowLon,
                            zoom: corridor.zoom,
                        }),
                }),
                fetchWithCache({
                    cache: incidentsCache,
                    key: `route-incidents:${routeId}`,
                    ttlMs: config.trafficCacheTtlSeconds * 1000,
                    refresh,
                    load: () => tomtomIncidentsClient.getIncidents(corridor.bbox),
                }),
                fetchWithCache({
                    cache: weatherCache,
                    key: `route-weather:${routeId}`,
                    ttlMs: config.weatherCacheTtlSeconds * 1000,
                    refresh,
                    load: () =>
                        openMeteoClient.getWeatherForLocation({
                            locationId: routeId,
                            lat: corridor.centerLat,
                            lon: corridor.centerLon,
                            timezone: "Europe/London",
                        }),
                }),
            ]);

            return {
                ...buildCorridorSignals(routeId, {
                    corridor,
                    traffic: traffic.value,
                    incidents: incidents.value,
                    weather: weather.value,
                }),
                cache: {
                    traffic: traffic.meta,
                    incidents: incidents.meta,
                    weather: weather.meta,
                },
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get("/api/recorders", async (_request, reply) => {
        try {
            const jobs = await listRecorderJobs();

            return {
                count: jobs.length,
                jobs,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.get<{ Params: JobParams }>("/api/recorders/:jobId", async (request, reply) => {
        try {
            const jobId = assertId(request.params.jobId, "jobId");
            const job = await getRecorderJob(jobId);

            if (!job) {
                reply.code(404).send({
                    error: "Recorder job not found",
                });
                return;
            }

            const snapshotCounts = await Promise.all(
                job.routes.map((routeId) =>
                    duckDbQuery<{ count: unknown }>(
                        `
                            SELECT COUNT(*) AS count
                            FROM arrival_snapshots
                            WHERE route_id = $routeId
                        `,
                        { routeId },
                    ),
                ),
            );
            const snapshotCount = snapshotCounts.reduce(
                (total, rows) => total + (coerceNumber(rows[0]?.count) ?? 0),
                0,
            );

            return {
                ...job,
                snapshotCount,
            };
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.post<{ Body: CreateRecorderBody }>("/api/recorders", async (request, reply) => {
        try {
            const body = request.body ?? {};
            const job = await createRecorderJob({
                routes: body.routes ?? [],
                intervalSeconds: body.intervalSeconds,
                startAt: body.startAt,
                endAt: body.endAt,
                notes: body.notes,
            });

            reply.code(201).send(job);
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.post<{ Params: JobParams }>("/api/recorders/:jobId/start", async (request, reply) => {
        try {
            const jobId = assertId(request.params.jobId, "jobId");
            const job = await updateRecorderJobStatus(jobId, "active");

            if (!job) {
                reply.code(404).send({
                    error: "Recorder job not found",
                });
                return;
            }

            return job;
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.post<{ Params: JobParams }>("/api/recorders/:jobId/pause", async (request, reply) => {
        try {
            const jobId = assertId(request.params.jobId, "jobId");
            const job = await updateRecorderJobStatus(jobId, "paused");

            if (!job) {
                reply.code(404).send({
                    error: "Recorder job not found",
                });
                return;
            }

            return job;
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });

    app.post<{ Params: JobParams }>("/api/recorders/:jobId/stop", async (request, reply) => {
        try {
            const jobId = assertId(request.params.jobId, "jobId");
            const job = await updateRecorderJobStatus(jobId, "stopped");

            if (!job) {
                reply.code(404).send({
                    error: "Recorder job not found",
                });
                return;
            }

            return job;
        } catch (error) {
            sendUpstreamError(error, reply);
        }
    });
}
