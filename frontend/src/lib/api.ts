const BACKEND_BASE =
  process.env.NEXT_PUBLIC_BACKEND_URL || "http://localhost:3001";

async function fetchJSON<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return res.json() as Promise<T>;
}

export async function fetchRouteDecision(routeId: string) {
  return fetchJSON<DecisionResponse>(
    `${BACKEND_BASE}/api/ai/routes/${encodeURIComponent(routeId)}/decision`
  );
}

export async function fetchVehicles(routeId: string) {
  return fetchJSON<VehiclesResponse>(
    `${BACKEND_BASE}/api/tfl/route/${routeId}/vehicles`
  );
}

export async function fetchRouteSequence(routeId: string) {
  return fetchJSON<RouteSequenceResponse>(
    `${BACKEND_BASE}/api/routes/${encodeURIComponent(routeId)}/sequence`
  );
}

export async function fetchRouteStops(routeId: string) {
  return fetchJSON<RouteStaticStopsResponse>(
    `${BACKEND_BASE}/api/static/route/${encodeURIComponent(routeId)}/stops`
  );
}

export async function fetchWeather() {
  return fetchJSON<WeatherResponse>(`${BACKEND_BASE}/api/weather/london`);
}

export async function fetchCorridorSignals(routeId: string) {
  return fetchJSON<CorridorResponse>(
    `${BACKEND_BASE}/api/corridor/route/${routeId}/signals`
  );
}

export async function fetchBaseline(routeId: string) {
  return fetchJSON<BaselineResponse>(
    `${BACKEND_BASE}/api/baseline/route/${routeId}`
  );
}

// ── Response types ──

export type Factor = {
  code: string;
  label: string;
  impact_min: number;
  severity: "low" | "medium" | "high";
};

export type Prediction = {
  vehicle_id: string;
  route: string;
  risk_score: number;
  risk_level: "green" | "amber" | "red";
  predicted_next_trip_delay_min: number;
  confidence: string;
  factors: Factor[];
};

export type ProjectedImpact = {
  wait_minutes_saved: number;
  bunching_events_avoided: number;
  delay_reduction_min: number;
};

export type Recommendation = {
  id: string;
  vehicle_id: string;
  action_type: string;
  title: string;
  description: string;
  target_vehicle_id?: string;
  location?: string;
  duration_sec?: number;
  projected_impact: ProjectedImpact;
  confidence: string;
};

export type CopilotAnswer = {
  situation: string;
  cause: string;
  recommended_action: string;
  expected_impact: string;
  confidence: string;
  missing_data: string[];
};

export type Vehicle = {
  vehicle_id: string;
  label: string;
  route: string;
  lat: number | null;
  lng: number | null;
  direction: string;
  current_delay_min: number;
  next_trip_start?: string | null;
  planned_headway_min: number;
  actual_headway_min: number;
  dwell_spike: boolean;
  recovery_margin_min: number;
  driver_relief_risk: boolean;
};

export type CctvSignal = {
  camera_id: string;
  location_name: string;
  route: string;
  nearest_stop: string;
  nearest_segment: string;
  queue_growth_score: number;
  junction_blockage_risk: number;
  bus_lane_obstruction_probability: number;
  confidence: string;
  source: string;
};

export type KPIs = {
  delays_prevented: number;
  passenger_wait_minutes_saved: number;
  bunching_events_avoided: number;
  on_time_departure_pct: number;
  baseline_on_time_departure_pct: number;
};

export type DecisionResponse = {
  vehicle: Vehicle;
  route_context: {
    route: string;
    congestion_segment: string;
    congestion_delay_min: number;
    incident_active: boolean;
    incident_description: string | null;
    weather_condition: string;
    cctv_signal: CctvSignal | null;
  };
  prediction: Prediction;
  recommendations: Recommendation[];
  copilot: {
    answer: CopilotAnswer;
    source: string;
    valid: boolean;
    validation_reason: string | null;
  };
  kpis: KPIs;
};

export type VehiclesResponse = {
  routeId: string;
  count: number;
  vehicles: VehiclePosition[];
};

export type VehiclePosition = {
  vehicleId: string;
  tripId: string | null;
  routeId: string;
  destination: string | null;
  nextStopName: string | null;
  etaSeconds: number | null;
  lat: number;
  lon: number;
  positionSource: string | null;
  timestamp: string | null;
};

export type RouteSequenceResponse = {
  routeId: string | null;
  routeName: string | null;
  direction: string | null;
  branches: Array<{
    branchId: string | null;
    serviceType: string | null;
    direction: string | null;
    stopPoints: Array<{
      id: string | null;
      name: string | null;
      lat: number | null;
      lon: number | null;
      indicator: string | null;
      towards: string | null;
      zone: string | null;
    }>;
  }>;
};

export type RouteStaticStopsResponse = {
  routeId: string;
  count: number;
  stops: Array<{
    routeLabel: string | null;
    tripId: string | null;
    stopSequence: string | null;
    stopId: string | null;
    stopName: string | null;
    stopLat: string | null;
    stopLon: string | null;
    arrivalTime: string | null;
    departureTime: string | null;
  }>;
};

export type WeatherResponse = {
  locationId: string;
  provider: string;
  current: Record<string, number | string | null>;
  hourlyPreview: Array<Record<string, number | string | null>>;
};

export type CorridorResponse = {
  routeId: string;
  signals: Array<{
    signalType: string;
    severity: string;
    description: string;
    delayImpactMin: number;
    source: string;
  }>;
};

export type BaselineResponse = {
  routeId: string;
  latest: {
    period: string;
    yearBand: string;
    ewtMin: number;
    mileageOperatedPct: number;
    minimumEwtStandard: number | null;
  } | null;
};
