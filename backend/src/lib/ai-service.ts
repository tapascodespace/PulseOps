import { config } from "../config";
import { ExternalApiError } from "./http";

export type AiVehicleInput = {
    vehicle_id: string;
    label: string;
    route: string;
    lat: number | null;
    lng: number | null;
    direction: string;
    next_stop_name: string | null;
    next_stop_point_id: string | null;
    current_trip_id: string | null;
    current_delay_min: number;
    planned_headway_min: number;
    actual_headway_min: number;
    dwell_spike: boolean;
    recovery_margin_min: number;
    driver_relief_risk: boolean;
    timestamp: string | null;
};

export type AiRouteContext = {
    route: string;
    congestion_segment: string;
    recommended_hold_location?: string | null;
    congestion_delay_min: number;
    incident_active: boolean;
    incident_description: string | null;
    weather_condition: "clear" | "rain" | "heavy_rain";
    cctv_signal: null;
    timestamp: string;
};

export type AiHistoricalContext = {
    analogue_count: number;
    average_delay_for_similar_pattern_min: number;
    baseline_dwell_min: number | null;
    baseline_headway_min: number | null;
};

export type AiKpis = {
    delays_prevented: number;
    passenger_wait_minutes_saved: number;
    bunching_events_avoided: number;
    on_time_departure_pct: number;
    baseline_on_time_departure_pct: number;
};

export type AiDecisionRequest = {
    vehicle: AiVehicleInput;
    nearby_vehicles: AiVehicleInput[];
    route_context: AiRouteContext;
    historical_context: AiHistoricalContext;
    kpis: AiKpis;
    question?: string;
};

export type AiDecisionResponse = {
    vehicle: Record<string, unknown>;
    route_context: Record<string, unknown>;
    prediction: Record<string, unknown>;
    recommendations: Array<Record<string, unknown>>;
    copilot: Record<string, unknown>;
    source: unknown;
    valid: unknown;
    validation_reason: unknown;
    kpis: Record<string, unknown> | null;
};

export async function requestAiDecision(
    payload: AiDecisionRequest,
): Promise<AiDecisionResponse> {
    let response: Response;

    try {
        response = await fetch(new URL("/ai/decision", config.aiServiceUrl), {
            method: "POST",
            headers: {
                accept: "application/json",
                "content-type": "application/json",
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(config.aiServiceTimeoutMs),
        });
    } catch (error) {
        throw new ExternalApiError(
            502,
            "Failed to reach ai_service",
            error instanceof Error ? error.message : undefined,
        );
    }

    if (!response.ok) {
        throw new ExternalApiError(
            response.status,
            "ai_service request failed",
            await response.text(),
        );
    }

    return (await response.json()) as AiDecisionResponse;
}
