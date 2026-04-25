# PulseOps AI — Frontend Data Integration Guide

> **Purpose:** This document catalogs every data point consumed by the frontend, maps mock data to the real API endpoints that should replace them, and provides a step-by-step guide for backend engineers to transition from hardcoded/demo data to live APIs.

---

## Table of Contents

1. [Architecture Overview](#architecture-overview)
2. [Environment Variables](#environment-variables)
3. [Data Source 1: AI Service (Live)](#data-source-1-ai-service-live)
4. [Data Source 2: Backend Service (Stubbed)](#data-source-2-backend-service-stubbed)
5. [Data Source 3: 3D Map Mock Data (Hardcoded)](#data-source-3-3d-map-mock-data-hardcoded)
6. [Data Source 4: Dashboard Sparklines (Hardcoded)](#data-source-4-dashboard-sparklines-hardcoded)
7. [Data Source 5: Copilot Chat (Simulated)](#data-source-5-copilot-chat-simulated)
8. [Screen-by-Screen Data Map](#screen-by-screen-data-map)
9. [Integration Priority & Checklist](#integration-priority--checklist)
10. [TypeScript Types Reference](#typescript-types-reference)

---

## Architecture Overview

```
┌──────────────────────────────────────────────────────────────┐
│                     FRONTEND (Next.js 16)                    │
│                                                              │
│  Zustand Store (pulseops-store.ts)                           │
│  ├── decision: DemoDecisionResponse | null   ← AI Service    │
│  ├── chatMessages: ChatMessage[]             ← Simulated     │
│  ├── selectedRoute: string                   ← UI state      │
│  ├── copilotOpen: boolean                    ← UI state      │
│  └── dataLoaded: boolean                     ← UI state      │
│                                                              │
│  3D Map Data (map-data.ts)                                   │
│  ├── ALL_STOPS: BusStop[]                    ← HARDCODED     │
│  ├── BUS_TRIPS: BusTrip[]                    ← HARDCODED     │
│  ├── ROUTE_ARCS: RouteArc[]                  ← HARDCODED     │
│  └── ALL_DELAY_HOTSPOTS: DelayHotspot[]      ← HARDCODED     │
│                                                              │
│  Dashboard Sparklines (dashboard/page.tsx)                    │
│  └── sparkData: { delays, onTime, ... }      ← HARDCODED     │
└───────────────┬──────────────────────┬───────────────────────┘
                │                      │
        ┌───────▼───────┐      ┌───────▼───────┐
        │  AI Service   │      │   Backend     │
        │  :8000        │      │   :3001       │
        │  ✅ CONNECTED  │      │  ⬜ STUBBED   │
        └───────────────┘      └───────────────┘
```

**Current state:** The frontend fetches one endpoint from the AI service (`GET /ai/demo-decision`). Everything else is either hardcoded mock data or function stubs that point to the backend but are never called.

---

## Environment Variables

| Variable | Default | Description |
|---|---|---|
| `NEXT_PUBLIC_AI_URL` | `http://localhost:8000` | AI service base URL |
| `NEXT_PUBLIC_BACKEND_URL` | `http://localhost:3001` | Backend service base URL |

Set these in `.env.local` or at deploy time to point at your services.

---

## Data Source 1: AI Service (Live)

**Status: ✅ CONNECTED — this is the only live data source today.**

### Endpoint: `GET /ai/demo-decision`

**File:** `src/lib/api.ts` → `fetchDemoDecision()`
**Hook:** `src/hooks/useDecision.ts` → `useDecision()`
**Store:** `src/stores/pulseops-store.ts` → `decision`

This single endpoint returns all data for the demo. The response is a `DemoDecisionResponse` with 6 top-level sections:

#### 1.1 `vehicle` — Primary Bus Being Monitored

| Field | Type | Example Value | Used In |
|---|---|---|---|
| `vehicle_id` | `string` | `"BUS256"` | Prediction panel, Recommendations header |
| `label` | `string` | `"Bus 256"` | 3D map monitoring card, TopBar |
| `route` | `string` | `"25"` | All screens |
| `lat` | `number` | `51.5155` | 3D map primary bus marker |
| `lng` | `number` | `-0.0688` | 3D map primary bus marker |
| `direction` | `string` | `"eastbound"` | Monitoring card |
| `current_delay_min` | `number` | `4.0` | Live Ops ticker, HUD data bar |
| `next_trip_start` | `string` | `"14:35"` | (Available, not displayed) |
| `planned_headway_min` | `number` | `8` | Prediction panel, HUD data bar |
| `actual_headway_min` | `number` | `4` | Prediction panel, HUD data bar |
| `dwell_spike` | `boolean` | `true` | Prediction panel vehicle details |
| `recovery_margin_min` | `number` | `1.5` | Prediction panel vehicle details |
| `driver_relief_risk` | `boolean` | `false` | Prediction panel vehicle details |

#### 1.2 `route_context` — Corridor Conditions

| Field | Type | Example Value | Used In |
|---|---|---|---|
| `route` | `string` | `"25"` | Prediction panel header |
| `congestion_segment` | `string` | `"A12 eastbound"` | Monitoring card, Prediction panel |
| `congestion_delay_min` | `number` | `3.5` | Prediction panel, HUD data bar |
| `incident_active` | `boolean` | `true` | HUD data bar (shows "ACTIVE"), Prediction panel |
| `incident_description` | `string` | `"Road closure..."` | Prediction panel (when incident_active) |
| `weather_condition` | `string` | `"overcast"` | Prediction panel, HUD data bar |
| `cctv_signal` | `CctvSignal` | *(see below)* | (Available, not directly displayed) |

##### `cctv_signal` Sub-object

| Field | Type | Example Value |
|---|---|---|
| `camera_id` | `string` | `"CAM_ALD_003"` |
| `location_name` | `string` | `"Aldgate High Street"` |
| `route` | `string` | `"25"` |
| `nearest_stop` | `string` | `"Aldgate East"` |
| `nearest_segment` | `string` | `"Whitechapel–Aldgate"` |
| `queue_growth_score` | `number` | `0.8` |
| `junction_blockage_risk` | `number` | `0.6` |
| `bus_lane_obstruction_probability` | `number` | `0.45` |
| `confidence` | `string` | `"medium"` |
| `source` | `string` | `"computer_vision"` |

> **Note:** CCTV data is received but not yet displayed in the UI. This is available for future visualization (e.g., overlay on 3D map at camera locations).

#### 1.3 `prediction` — Risk Assessment

| Field | Type | Example Value | Used In |
|---|---|---|---|
| `vehicle_id` | `string` | `"BUS256"` | Internal reference |
| `route` | `string` | `"25"` | Prediction panel header |
| `risk_score` | `number` | `100` | Prediction panel (large number), HUD top bar, Monitoring card |
| `risk_level` | `"green" \| "amber" \| "red"` | `"red"` | Colors throughout all screens |
| `predicted_next_trip_delay_min` | `number` | `15.0` | Prediction panel, Monitoring card |
| `confidence` | `string` | `"high"` | Monitoring card, Prediction panel |
| `factors` | `Factor[]` | *(see below)* | Prediction panel factor list |

##### `factors[]` Array Items

| Field | Type | Example Value | Used In |
|---|---|---|---|
| `code` | `string` | `"HEADWAY_IRR"` | (Available, not displayed) |
| `label` | `string` | `"Headway irregularity"` | Prediction panel factor list |
| `impact_min` | `number` | `3.2` | Prediction panel factor list |
| `severity` | `"low" \| "medium" \| "high"` | `"high"` | Factor list color coding |

#### 1.4 `recommendations[]` — Agent Actions

Each recommendation is an object:

| Field | Type | Example Value | Used In |
|---|---|---|---|
| `id` | `string` | `"rec_hold"` | React key |
| `vehicle_id` | `string` | `"BUS256"` | Action card |
| `action_type` | `string` | `"hold_at_stop"` | Action card left edge color |
| `title` | `string` | `"Hold Bus 258 at Mile End"` | Action card title |
| `description` | `string` | `"Hold following bus..."` | Action card body |
| `target_vehicle_id` | `string?` | `"BUS258"` | (Available, not displayed) |
| `location` | `string?` | `"Mile End Station"` | (Available, not displayed) |
| `duration_sec` | `number?` | `90` | (Available, not displayed) |
| `projected_impact.wait_minutes_saved` | `number` | `6.2` | Action card metric |
| `projected_impact.bunching_events_avoided` | `number` | `2` | Action card metric |
| `projected_impact.delay_reduction_min` | `number` | `4.5` | Action card metric |
| `confidence` | `string` | `"high"` | Action card confidence badge |

#### 1.5 `copilot` — AI Chat Response

| Field | Type | Example Value | Used In |
|---|---|---|---|
| `answer.situation` | `string` | `"Route 25 is experiencing..."` | Copilot chat response |
| `answer.cause` | `string` | `"Primary cause is..."` | Copilot chat response |
| `answer.recommended_action` | `string` | `"Hold Bus 258..."` | Copilot chat response (bolded) |
| `answer.expected_impact` | `string` | `"Will reduce wait..."` | Copilot chat response (bolded) |
| `answer.confidence` | `string` | `"high"` | Copilot confidence badge |
| `answer.missing_data` | `string[]` | `["passenger_counts"]` | (Available, not displayed) |
| `source` | `string` | `"decision_engine"` | (Available, not displayed) |
| `valid` | `boolean` | `true` | (Available, not displayed) |
| `validation_reason` | `string \| null` | `null` | (Available, not displayed) |

#### 1.6 `kpis` — Key Performance Indicators

| Field | Type | Example Value | Used In |
|---|---|---|---|
| `delays_prevented` | `number` | `17` | KPI Dashboard card + sparkline |
| `passenger_wait_minutes_saved` | `number` | `43` | KPI Dashboard card + sparkline |
| `bunching_events_avoided` | `number` | `8` | KPI Dashboard card + sparkline |
| `on_time_departure_pct` | `number` | `94.2` | KPI Dashboard card + sparkline |
| `baseline_on_time_departure_pct` | `number` | `82.1` | KPI Dashboard baseline label |

---

## Data Source 2: Backend Service (Stubbed)

**Status: ⬜ FUNCTION STUBS EXIST but are NEVER CALLED by the UI.**

These functions exist in `src/lib/api.ts` and are ready to be wired up:

### 2.1 `GET /api/tfl/route/{routeId}/vehicles`

**Function:** `fetchVehicles(routeId)`

Returns real-time bus positions from TfL API. Response type:

```typescript
type VehiclesResponse = {
  routeId: string;
  count: number;
  vehicles: Array<{
    vehicleId: string;      // e.g. "LTZ1234"
    tripId: string;
    routeId: string;
    destination: string;    // e.g. "Ilford"
    nextStopName: string;
    etaSeconds: number;
    lat: number;
    lon: number;
    positionSource: string; // "GPS" | "estimated"
    timestamp: string;      // ISO 8601
  }>;
};
```

**Integration target:** Replace the single hardcoded bus marker on the 3D map with real-time positions for ALL vehicles on a route. Each vehicle should become a ScatterplotLayer point with a pulsing glow based on its delay status.

### 2.2 `GET /api/weather/london`

**Function:** `fetchWeather()`

```typescript
type WeatherResponse = {
  locationId: string;
  provider: string;
  current: Record<string, number | string | null>;
  hourlyPreview: Array<Record<string, number | string | null>>;
};
```

**Integration target:** Replace the `route_context.weather_condition` string with richer weather data. Could add weather overlay on the 3D map (rain/fog effects).

### 2.3 `GET /api/corridor/route/{routeId}/signals`

**Function:** `fetchCorridorSignals(routeId)`

```typescript
type CorridorResponse = {
  routeId: string;
  signals: Array<{
    signalType: string;     // e.g. "congestion", "incident", "roadwork"
    severity: string;       // "low" | "medium" | "high"
    description: string;
    delayImpactMin: number;
    source: string;
  }>;
};
```

**Integration target:** Add corridor signal markers to the 3D map (icons at signal locations). Feed into prediction factors.

### 2.4 `GET /api/baseline/route/{routeId}`

**Function:** `fetchBaseline(routeId)`

```typescript
type BaselineResponse = {
  routeId: string;
  latest: {
    period: string;
    yearBand: string;
    ewtMin: number;                   // Excess Wait Time in minutes
    mileageOperatedPct: number;
    minimumEwtStandard: number | null;
  } | null;
};
```

**Integration target:** Show EWT baseline comparison on the KPI Dashboard. Add historical trend data to sparklines.

---

## Data Source 3: 3D Map Mock Data (Hardcoded)

**Status: 🟡 HARDCODED in `src/lib/map-data.ts` — needs real API replacement.**

This is the highest-priority data to replace. All of it is currently static arrays.

### 3.1 Bus Stops — `ALL_STOPS: BusStop[]`

**30 hardcoded stops** across 4 routes (25, 8, 15, 205).

```typescript
type BusStop = {
  id: string;                          // e.g. "s01"
  name: string;                        // e.g. "Oxford Circus"
  position: [number, number];          // [lng, lat]
  delayMin: number;                    // current delay at this stop
  passengerLoad: number;               // 0–100 percentage
  risk: "green" | "amber" | "red";     // risk level
};
```

**Used by:**
- `ScatterplotLayer` (glowing nodes in NETWORK TOPOLOGY mode)
- `ColumnLayer` (3D bars in DELAY INTENSITY mode)
- `HeatmapLayer` (heat source in DELAY HEATMAP mode)

**To replace:** Create a new endpoint that returns real-time stop data:
```
GET /api/stops?routes=25,8,15,205
```
Response should include `[lng, lat]`, current average delay, passenger load estimate, and computed risk level for each stop.

### 3.2 Bus Trips — `BUS_TRIPS: BusTrip[]`

**9 hardcoded animated trips** across 4 routes.

```typescript
type BusTrip = {
  id: string;                                   // e.g. "t25_1"
  route: string;                                // e.g. "25"
  path: [number, number, number][];             // [lng, lat, timestamp]
  color: [number, number, number, number];      // RGBA
};
```

**Used by:** `TripsLayer` (animated vehicle paths in LIVE ROUTE TRACKING mode)

**To replace:** Use `fetchVehicles()` data to build trip paths from historical GPS positions. Each vehicle's recent position history becomes a path. The timestamp values control animation timing — the TripsLayer loops through them to animate the vehicle moving.

**New endpoint suggestion:**
```
GET /api/vehicles/tracks?routes=25,8,15,205&minutes=30
```
Return last 30 minutes of GPS tracks per vehicle as `[lng, lat, unix_timestamp][]`.

### 3.3 Route Arcs — `ROUTE_ARCS: RouteArc[]`

**Derived from stops** (connections between consecutive stops on each route).

```typescript
type RouteArc = {
  from: [number, number];     // [lng, lat] of source stop
  to: [number, number];       // [lng, lat] of destination stop
  routeId: string;
  intensity: number;          // 0–1, derived from delay (delayMin / 6)
};
```

**Used by:** `ArcLayer` (curved connections in NETWORK TOPOLOGY mode)

**To replace:** Auto-generated from stop data. Once you have real stops, arcs are computed client-side by connecting consecutive stops. No separate endpoint needed.

### 3.4 Delay Hotspots — `ALL_DELAY_HOTSPOTS: DelayHotspot[]`

**43 hardcoded points** (30 from stops + 13 extra density points in congestion zones).

```typescript
type DelayHotspot = {
  position: [number, number];   // [lng, lat]
  weight: number;               // delay intensity (0–7+)
};
```

**Used by:** `HeatmapLayer` (DELAY HEATMAP mode)

**To replace:** Generate from real stop delay data + any additional corridor signal locations. The weight should be the actual delay in minutes at that location.

### 3.5 Camera Flythrough — `FLYTHROUGH_WAYPOINTS: CameraWaypoint[]`

**5 hardcoded camera positions** for the entrance animation.

```typescript
type CameraWaypoint = {
  center: [number, number];   // [lng, lat]
  zoom: number;
  pitch: number;              // 0–70 degrees
  bearing: number;            // -180 to 180
  duration: number;           // milliseconds
};
```

**No replacement needed** — this is a fixed cinematic animation. However, you could dynamically adjust the final waypoint's center to focus on the highest-risk area.

---

## Data Source 4: Dashboard Sparklines (Hardcoded)

**Status: 🟡 HARDCODED in `src/app/dashboard/page.tsx`.**

```typescript
const sparkData = {
  delays:   [4, 8, 12, 7, 3, 5, 2, 6, 14, 9, 5, 3],       // 12 data points
  onTime:   [88, 89, 91, 90, 93, 92, 94, 93, 95, 94, 96, 95],
  bunching: [6, 5, 7, 4, 3, 5, 2, 4, 6, 3, 2, 1],
  wait:     [120, 140, 110, 95, 130, 100, 85, 115, 90, 80, 105, 72],
};
```

**Used by:** 4 `MiniSparkline` charts on the KPI Dashboard.

**To replace:** Create an endpoint that returns time-series KPI data:
```
GET /api/kpis/history?route=25&hours=12&interval=1h
```
Response:
```json
{
  "timestamps": ["2024-01-01T00:00Z", ...],
  "delays_prevented": [4, 8, 12, ...],
  "on_time_departure_pct": [88, 89, 91, ...],
  "bunching_events_avoided": [6, 5, 7, ...],
  "passenger_wait_minutes_saved": [120, 140, 110, ...]
}
```

---

## Data Source 5: Copilot Chat (Simulated)

**Status: 🟡 SIMULATED — always returns the same pre-loaded AI response.**

**File:** `src/components/layout/CopilotPanel.tsx`

Currently, when a user sends any message, the copilot responds with the pre-loaded `decision.copilot.answer` content after a 600ms delay. It doesn't actually send the user's question to any API.

**To replace:** Create a real chat endpoint:
```
POST /ai/copilot/ask
Content-Type: application/json

{
  "question": "Why is Route 25 degrading?",
  "context": {
    "route": "25",
    "vehicle_id": "BUS256"
  }
}
```
Response:
```json
{
  "answer": {
    "situation": "...",
    "cause": "...",
    "recommended_action": "...",
    "expected_impact": "...",
    "confidence": "high",
    "missing_data": []
  }
}
```

---

## Screen-by-Screen Data Map

### Screen 1: Live Operations (3D Map)

| UI Element | Data Source | Status | File |
|---|---|---|---|
| Map basemap | CARTO dark-matter tiles (CDN) | ✅ Live | `OperationsMap3D.tsx` |
| 3D Buildings | CARTO `building` source-layer | ✅ Live | `OperationsMap3D.tsx` |
| Primary bus marker (red glow) | `decision.vehicle.{lat,lng}` | ✅ AI Service | `OperationsMap3D.tsx` |
| Monitoring card (Bus 256, Risk 100) | `decision.{vehicle,prediction}` | ✅ AI Service | `HudOverlay.tsx` |
| HUD top bar (RISK 100/100, FEED: LIVE) | `decision.prediction.{risk_score,risk_level}` | ✅ AI Service | `HudOverlay.tsx` |
| HUD bottom bar (Bus/Route/Delay/Headway/Weather/Congestion/Incident) | `decision.{vehicle,route_context}` | ✅ AI Service | `HudOverlay.tsx` |
| Bus stop nodes (30 glowing dots) | `ALL_STOPS[]` | 🟡 Hardcoded | `map-data.ts` |
| Route arc connections | `ROUTE_ARCS[]` | 🟡 Hardcoded | `map-data.ts` |
| Animated bus trip paths | `BUS_TRIPS[]` | 🟡 Hardcoded | `map-data.ts` |
| Delay heatmap clusters | `ALL_DELAY_HOTSPOTS[]` | 🟡 Hardcoded | `map-data.ts` |
| 3D delay columns | `ALL_STOPS[].delayMin` | 🟡 Hardcoded | `map-data.ts` |
| 3D Bus hologram | Risk level color only | ✅ AI Service | `BusHologram.tsx` |

### Screen 2: Prediction Panel

| UI Element | Data Source | Status |
|---|---|---|
| Risk score (100/100) | `decision.prediction.risk_score` | ✅ AI Service |
| Risk level (RED) | `decision.prediction.risk_level` | ✅ AI Service |
| Predicted delay (15.0 min) | `decision.prediction.predicted_next_trip_delay_min` | ✅ AI Service |
| Confidence (HIGH) | `decision.prediction.confidence` | ✅ AI Service |
| Contributing factors (8 items) | `decision.prediction.factors[]` | ✅ AI Service |
| Route context (congestion, weather, incident) | `decision.route_context.*` | ✅ AI Service |
| Vehicle details (headway, dwell, recovery) | `decision.vehicle.*` | ✅ AI Service |

### Screen 3: Recommendations

| UI Element | Data Source | Status |
|---|---|---|
| Action cards (3 items) | `decision.recommendations[]` | ✅ AI Service |
| Impact metrics (wait saved, bunching, delay) | `recommendation.projected_impact.*` | ✅ AI Service |
| Confidence badges | `recommendation.confidence` | ✅ AI Service |

### Screen 4: KPI Dashboard

| UI Element | Data Source | Status |
|---|---|---|
| Delays Prevented | `decision.kpis.delays_prevented` | ✅ AI Service |
| Wait Minutes Saved | `decision.kpis.passenger_wait_minutes_saved` | ✅ AI Service |
| Bunching Events Avoided | `decision.kpis.bunching_events_avoided` | ✅ AI Service |
| On-Time Departure % | `decision.kpis.on_time_departure_pct` | ✅ AI Service |
| Baseline On-Time % | `decision.kpis.baseline_on_time_departure_pct` | ✅ AI Service |
| Sparkline: Delays trend | `sparkData.delays` | 🟡 Hardcoded |
| Sparkline: On-Time trend | `sparkData.onTime` | 🟡 Hardcoded |
| Sparkline: Bunching trend | `sparkData.bunching` | 🟡 Hardcoded |
| Sparkline: Wait trend | `sparkData.wait` | 🟡 Hardcoded |

### Copilot Panel (Persistent)

| UI Element | Data Source | Status |
|---|---|---|
| Quick action buttons | Static array in component | 🟡 Hardcoded |
| Chat response content | `decision.copilot.answer.*` (pre-loaded) | 🟡 Simulated |
| Confidence badge | `decision.copilot.answer.confidence` | ✅ AI Service |

---

## Integration Priority & Checklist

### Priority 1: 3D Map Real-Time Vehicles ⭐

Replace the single hardcoded bus marker with live vehicle positions for all buses on the monitored routes.

- [ ] Wire `fetchVehicles("25")` into `OperationsMap3D.tsx`
- [ ] Replace `ALL_STOPS` hardcoded data with real stop positions from TfL
- [ ] Generate `BUS_TRIPS` paths from vehicle GPS tracks
- [ ] Update `ROUTE_ARCS` to use real stop positions
- [ ] Generate `ALL_DELAY_HOTSPOTS` from real delay data at stops

**Files to modify:**
- `src/lib/map-data.ts` — Replace static arrays with fetcher functions
- `src/components/map/OperationsMap3D.tsx` — Add data fetching and refresh interval
- `src/hooks/useDecision.ts` — Add polling or WebSocket support

### Priority 2: Dashboard Historical Data

Replace hardcoded sparkline arrays with real time-series KPI history.

- [ ] Create `GET /api/kpis/history` endpoint
- [ ] Replace `sparkData` in `src/app/dashboard/page.tsx` with API call
- [ ] Add auto-refresh interval (e.g., every 60 seconds)

**Files to modify:**
- `src/app/dashboard/page.tsx` — Replace `sparkData` constant with state + fetch

### Priority 3: Real Copilot Chat

Replace simulated chat with actual AI question-answering.

- [ ] Create `POST /ai/copilot/ask` endpoint
- [ ] Update `CopilotPanel.tsx` `handleSend()` to call real API
- [ ] Add loading state while waiting for response
- [ ] Handle errors gracefully

**Files to modify:**
- `src/lib/api.ts` — Add `askCopilot()` function
- `src/components/layout/CopilotPanel.tsx` — Wire up real API call

### Priority 4: Multi-Route Support

Extend from single-route (Route 25) to multi-route monitoring.

- [ ] Add route selector to TopBar or Live Operations page
- [ ] Pass `selectedRoute` to all fetch functions
- [ ] Fetch decision data per selected route
- [ ] Update 3D map to highlight selected route

**Files to modify:**
- `src/stores/pulseops-store.ts` — Already has `selectedRoute` state
- `src/hooks/useDecision.ts` — Pass route param to API
- `src/components/layout/TopBar.tsx` — Add route dropdown

### Priority 5: Weather & Corridor Signals

Wire up remaining backend endpoints for richer context.

- [ ] Call `fetchWeather()` and display on map/dashboard
- [ ] Call `fetchCorridorSignals()` and show as map markers
- [ ] Call `fetchBaseline()` and display historical comparison

---

## TypeScript Types Reference

All types are defined in `src/lib/api.ts`. Key types:

```typescript
// Main response from AI service
DemoDecisionResponse

// Sub-types
Vehicle           // Bus position, headway, delays
Prediction        // Risk score, factors, confidence
Factor            // Individual prediction factor
Recommendation    // Action card data
ProjectedImpact   // Impact metrics per recommendation
CopilotAnswer     // Chat response structure
KPIs              // Dashboard metrics
CctvSignal        // Camera intelligence (available, not displayed)

// Backend response types (stubbed)
VehiclesResponse      // TfL real-time vehicle positions
WeatherResponse       // Weather data
CorridorResponse      // Traffic signals
BaselineResponse      // Historical baseline metrics
```

**3D map types** are in `src/lib/map-data.ts`:

```typescript
BusStop          // Stop position, delay, passenger load, risk
BusTrip          // Animated vehicle path with timestamps
RouteArc         // Connection between consecutive stops
DelayHotspot     // Heatmap data point
CameraWaypoint   // Flythrough camera position
VisualizationMode // "network" | "routes" | "heatmap" | "columns" | "combined"
```

---

## Quick Start for Backend Engineers

1. **Run the AI service** on `:8000` — this gives the frontend live data immediately
2. **Run the backend** on `:3001` — frontend will call it once you wire up the stubs
3. **Replace mock data** starting with Priority 1 (3D map vehicles)
4. **Test each integration** by running `npm run dev` in the `frontend/` directory

The frontend gracefully handles missing data — if an API call fails, it falls back to hardcoded values. You can replace data sources one at a time without breaking anything.
