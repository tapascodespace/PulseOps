import { LocationWeather, openMeteoClient } from "./open-meteo";
import { TrafficConditions, tomtomClient } from "./tomtom";
import { TomTomIncident, tomtomIncidentsClient } from "./tomtom-incidents";
import { tflClient } from "./tfl";

export type UpstreamCorridorSignal = {
    routeId: string;
    corridor: string;
    distanceAheadKm: number;
    signalType:
        | "speed_collapse"
        | "traffic_incident"
        | "road_closure"
        | "weather_risk"
        | "camera_observed_congestion"
        | "scripted_camera_signal"
        | "scripted_demo";
    severity: "low" | "medium" | "high" | "critical";
    confidence: number;
    delayImpactMin: number;
    source:
        | "tomtom_flow"
        | "tomtom_incident"
        | "open_meteo"
        | "tfl_jamcam_cv"
        | "scripted_demo";
    description: string;
    updatedAt: string;
};

export type DerivedRouteCorridor = {
    routeId: string;
    corridor: string;
    distanceAheadKm: number;
    centerLat: number;
    centerLon: number;
    flowLat: number;
    flowLon: number;
    zoom: number;
    bbox: [number, number, number, number];
};

function severityRank(
    severity: UpstreamCorridorSignal["severity"],
): number {
    switch (severity) {
        case "critical":
            return 4;
        case "high":
            return 3;
        case "medium":
            return 2;
        case "low":
        default:
            return 1;
    }
}

function compareSignals(
    left: UpstreamCorridorSignal,
    right: UpstreamCorridorSignal,
): number {
    const severityDifference = severityRank(right.severity) - severityRank(left.severity);

    if (severityDifference !== 0) {
        return severityDifference;
    }

    if (right.delayImpactMin !== left.delayImpactMin) {
        return right.delayImpactMin - left.delayImpactMin;
    }

    return right.updatedAt.localeCompare(left.updatedAt);
}

function padBoundingBox(
    minLat: number,
    minLon: number,
    maxLat: number,
    maxLon: number,
): [number, number, number, number] {
    const latPadding = 0.003;
    const lonPadding = 0.005;

    return [
        minLon - lonPadding,
        minLat - latPadding,
        maxLon + lonPadding,
        maxLat + latPadding,
    ];
}

export async function deriveRouteCorridor(
    routeId: string,
): Promise<DerivedRouteCorridor> {
    const sequence = await tflClient.getRouteSequence(routeId, "all", "Regular");
    const stopPoints = (sequence.stopPointSequences ?? []).flatMap(
        (branch) => branch.stopPoint ?? [],
    );
    const points = stopPoints.filter(
        (stop): stop is typeof stop & { lat: number; lon: number } =>
            typeof stop.lat === "number" && typeof stop.lon === "number",
    );

    if (!points.length) {
        throw new Error(`No route geometry available for route ${routeId}`);
    }

    const middlePoint = points[Math.floor(points.length / 2)];
    const minLat = Math.min(...points.map((point) => point.lat));
    const maxLat = Math.max(...points.map((point) => point.lat));
    const minLon = Math.min(...points.map((point) => point.lon));
    const maxLon = Math.max(...points.map((point) => point.lon));

    return {
        routeId,
        corridor: sequence.lineName
            ? `${sequence.lineName} corridor`
            : `Route ${routeId} corridor`,
        distanceAheadKm: 2.5,
        centerLat: (minLat + maxLat) / 2,
        centerLon: (minLon + maxLon) / 2,
        flowLat: middlePoint.lat,
        flowLon: middlePoint.lon,
        zoom: 12,
        bbox: padBoundingBox(minLat, minLon, maxLat, maxLon),
    };
}

function buildFlowSignals(
    corridor: DerivedRouteCorridor,
    traffic: TrafficConditions,
): UpstreamCorridorSignal[] {
    if (traffic.roadClosure) {
        return [
            {
                routeId: corridor.routeId,
                corridor: corridor.corridor,
                distanceAheadKm: corridor.distanceAheadKm,
                signalType: "road_closure",
                severity: "critical",
                confidence: traffic.confidence ?? 1,
                delayImpactMin: 20,
                source: "tomtom_flow",
                description: `TomTom reports a road closure ahead on ${corridor.corridor}.`,
                updatedAt: new Date().toISOString(),
            },
        ];
    }

    const score = traffic.trafficScore;

    if (score < 15) {
        return [];
    }

    const severity: UpstreamCorridorSignal["severity"] =
        score >= 60 ? "critical" : score >= 40 ? "high" : score >= 25 ? "medium" : "low";

    const delayImpactMin =
        traffic.currentTravelTime !== null && traffic.freeFlowTravelTime !== null
            ? Math.max(
                  1,
                  Math.round(
                      (traffic.currentTravelTime - traffic.freeFlowTravelTime) / 60,
                  ),
              )
            : Math.max(1, Math.round(score / 10));

    return [
        {
            routeId: corridor.routeId,
            corridor: corridor.corridor,
            distanceAheadKm: corridor.distanceAheadKm,
            signalType: "speed_collapse",
            severity,
            confidence: traffic.confidence ?? 0.8,
            delayImpactMin,
            source: "tomtom_flow",
            description: `Traffic speed has dropped ahead on ${corridor.corridor} (score ${score}).`,
            updatedAt: new Date().toISOString(),
        },
    ];
}

function incidentSeverity(incident: TomTomIncident): UpstreamCorridorSignal["severity"] {
    if (incident.iconCategory === 8) {
        return "critical";
    }

    if (incident.magnitudeOfDelay === 3 || incident.iconCategory === 1) {
        return "high";
    }

    if (incident.magnitudeOfDelay === 2 || incident.iconCategory === 6) {
        return "medium";
    }

    return "low";
}

function buildIncidentSignals(
    corridor: DerivedRouteCorridor,
    incidents: TomTomIncident[],
): UpstreamCorridorSignal[] {
    const deduplicated = new Map<string, UpstreamCorridorSignal>();

    for (const incident of incidents) {
        const signal: UpstreamCorridorSignal = {
            routeId: corridor.routeId,
            corridor: corridor.corridor,
            distanceAheadKm: corridor.distanceAheadKm,
            signalType:
                incident.iconCategory === 8 ? "road_closure" : "traffic_incident",
            severity: incidentSeverity(incident),
            confidence: 0.85,
            delayImpactMin: Math.max(
                2,
                Math.round((incident.delaySeconds ?? 300) / 60),
            ),
            source: "tomtom_incident",
            description:
                incident.description ??
                `Traffic incident affecting ${incident.roadNumbers.join(", ") || corridor.corridor}.`,
            updatedAt: incident.lastReportTime ?? new Date().toISOString(),
        };
        const key = [
            signal.signalType,
            signal.description,
            incident.roadNumbers.join(","),
            signal.updatedAt,
        ].join("|");
        const existing = deduplicated.get(key);

        if (!existing || compareSignals(signal, existing) < 0) {
            deduplicated.set(key, signal);
        }
    }

    return [...deduplicated.values()].sort(compareSignals).slice(0, 8);
}

function buildWeatherSignal(
    corridor: DerivedRouteCorridor,
    weather: LocationWeather,
): UpstreamCorridorSignal[] {
    const rain = weather.current.rain ?? 0;
    const precipitation = weather.current.precipitation ?? 0;
    const windSpeed = weather.current.wind_speed_10m ?? 0;
    const visibility = weather.current.visibility ?? 99999;

    let severity: UpstreamCorridorSignal["severity"] | null = null;
    let description = "";
    let delayImpactMin = 0;

    if (rain >= 4 || windSpeed >= 35 || visibility <= 1000) {
        severity = "high";
        description = "Severe weather conditions are likely to slow boarding and corridor travel.";
        delayImpactMin = 8;
    } else if (rain >= 1 || precipitation >= 1 || windSpeed >= 22 || visibility <= 3000) {
        severity = "medium";
        description = "Wet or windy conditions may increase dwell time and travel time.";
        delayImpactMin = 5;
    } else if (precipitation > 0 || windSpeed >= 15) {
        severity = "low";
        description = "Mild weather friction is present on the corridor.";
        delayImpactMin = 2;
    }

    if (!severity) {
        return [];
    }

    return [
        {
            routeId: corridor.routeId,
            corridor: corridor.corridor,
            distanceAheadKm: corridor.distanceAheadKm,
            signalType: "weather_risk",
            severity,
            confidence: 0.7,
            delayImpactMin,
            source: "open_meteo",
            description,
            updatedAt: weather.current.time ?? new Date().toISOString(),
        },
    ];
}

export async function getCorridorSignalInputs(routeId: string): Promise<{
    corridor: DerivedRouteCorridor;
    traffic: TrafficConditions;
    incidents: TomTomIncident[];
    weather: LocationWeather;
}> {
    const corridor = await deriveRouteCorridor(routeId);
    const [traffic, incidents, weather] = await Promise.all([
        tomtomClient.getTrafficConditionsAt({
            segmentId: routeId,
            lat: corridor.flowLat,
            lon: corridor.flowLon,
            zoom: corridor.zoom,
        }),
        tomtomIncidentsClient.getIncidents(corridor.bbox),
        openMeteoClient.getWeatherForLocation({
            locationId: routeId,
            lat: corridor.centerLat,
            lon: corridor.centerLon,
            timezone: "Europe/London",
        }),
    ]);

    return {
        corridor,
        traffic,
        incidents,
        weather,
    };
}

export function buildCorridorSignals(
    routeId: string,
    inputs: {
        corridor: DerivedRouteCorridor;
        traffic: TrafficConditions;
        incidents: TomTomIncident[];
        weather: LocationWeather;
        additionalSignals?: UpstreamCorridorSignal[];
    },
): {
    routeId: string;
    corridor: string;
    distanceAheadKm: number;
    highestSeverity: UpstreamCorridorSignal["severity"] | null;
    estimatedDelayImpactMin: number;
    updatedAt: string;
    signals: UpstreamCorridorSignal[];
} {
    const flowSignals = buildFlowSignals(inputs.corridor, inputs.traffic);
    const incidentSignals = buildIncidentSignals(inputs.corridor, inputs.incidents);
    const weatherSignals = buildWeatherSignal(inputs.corridor, inputs.weather);
    const signals = [
        ...flowSignals,
        ...incidentSignals,
        ...weatherSignals,
        ...(inputs.additionalSignals ?? []),
    ].sort(compareSignals);

    const highestSeverity =
        signals.length === 0
            ? null
            : signals[0].severity;

    return {
        routeId,
        corridor: inputs.corridor.corridor,
        distanceAheadKm: inputs.corridor.distanceAheadKm,
        highestSeverity,
        estimatedDelayImpactMin: signals.reduce(
            (max, signal) => Math.max(max, signal.delayImpactMin),
            0,
        ),
        updatedAt: new Date().toISOString(),
        signals,
    };
}
