# PulseOps AI Service

This service powers the deterministic AI layer for PulseOps:

- Validates vehicle, route, CCTV-derived congestion, prediction, recommendation, KPI, and copilot data with Pydantic.
- Calculates next-trip delay risk deterministically.
- Generates controller recommendations.
- Emits optional Logfire traces without breaking local development when Logfire is unavailable or unconfigured.
- Exposes FastAPI endpoints for the demo path and arbitrary Person 2 bus/route payloads.

## Quick Demo Check

From inside `ai_service/`:

```bash
uvicorn app.main:app --reload
```

In another terminal:

```bash
curl -s http://127.0.0.1:8000/ai/demo-decision | python -m json.tool
```

Expected:

```txt
prediction.risk_level is "red"
prediction.confidence is "High"
recommendations[0].action_type is "hold_following_bus"
recommendations[0].target_vehicle_id is "bus-258"
```

This helps teammates quickly verify that the service works.

## Frontend Field Mapping

Use `GET /ai/demo-decision` first for the stable scripted demo.

Suggested mapping:

- `vehicle` -> selected bus / marker metadata
- `prediction.risk_level` -> marker color
  - green = healthy
  - amber = at risk
  - red = likely late
- `prediction.risk_score` -> prediction card headline
- `prediction.predicted_next_trip_delay_min` -> predicted delay text
- `prediction.factors` -> contributing factors list
- `recommendations[0]` -> primary action card
- `recommendations` -> ranked action list
- `copilot.answer` -> chat response
- `kpis` -> KPI dashboard tiles

This will save Person 1 time.

## Logfire

Logfire is optional locally. If `LOGFIRE_TOKEN` is not set, the service still runs without sending traces.

To enable Logfire:

```bash
export LOGFIRE_TOKEN="your-logfire-token"
uvicorn app.main:app --reload
```

Then trigger a trace:

```bash
curl -s http://127.0.0.1:8000/ai/demo-decision
```

The expected trace should include the deterministic decision path:

```txt
pulseops_ai_decision
calculate_risk
generate_recommendations
build_copilot_context
generate_copilot_answer
validate_copilot_answer
```

When live copilot mode is enabled, Logfire also attempts to instrument Pydantic AI agent calls.

This is important for the sponsor bounty.

## Current LLM Status

Default mode does not call a live LLM.

Copilot text is currently deterministic:

- canned answer for known demo questions
- fallback answer generated from prediction + recommendation data

Optional live copilot mode is available through Pydantic AI. Even when live copilot is enabled, the risk score and recommendations remain deterministic. The LLM only explains the already-validated `CopilotContext`.

To enable live copilot with Pydantic AI Gateway:

```bash
export USE_LIVE_COPILOT=true
export PYDANTIC_AI_MODEL="gateway/openai:gpt-4o-mini"
export PYDANTIC_AI_GATEWAY_API_KEY="your-gateway-key"
uvicorn app.main:app --reload
```

If the Pydantic AI package, model config, gateway key, provider API key, or generation call fails, the service falls back to deterministic canned/fallback copilot text.

## Environment

```bash
conda create -n pulseops-ai python=3.12 -y
conda activate pulseops-ai
pip install -r requirements.txt
```

## Run Locally

Run from inside `ai_service/`:

```bash
uvicorn app.main:app --reload
```

## Test

Run from inside `ai_service/`:

```bash
pytest
```

## Endpoints

```txt
GET /health
GET /ai/demo-decision
POST /ai/predict
POST /ai/recommend
POST /ai/decision
```

## Demo Contract

`GET /ai/demo-decision` returns:

- Bus 256 on Route 25.
- Red next-trip delay risk.
- High confidence.
- Top recommendation: hold Bus 258 at Stratford for 90 seconds.
- A canned copilot answer explaining why Route 25 is degrading.

## Person 2 API Examples

Predict risk for an arbitrary bus and route:

```bash
curl -s http://127.0.0.1:8000/ai/predict \
  -H 'Content-Type: application/json' \
  -d '{
    "vehicle": {
      "vehicle_id": "bus-412",
      "label": "Bus 412",
      "route": "73",
      "current_delay_min": 6,
      "planned_headway_min": 9,
      "actual_headway_min": 7,
      "dwell_spike": true,
      "recovery_margin_min": 2,
      "driver_relief_risk": true
    },
    "route_context": {
      "route": "73",
      "congestion_segment": "Oxford Circus",
      "congestion_delay_min": 4,
      "incident_active": false,
      "weather_condition": "clear"
    },
    "historical_context": {
      "analogue_count": 80,
      "average_delay_for_similar_pattern_min": 6
    }
  }'
```

Generate recommendations from a prediction:

```bash
curl -s http://127.0.0.1:8000/ai/recommend \
  -H 'Content-Type: application/json' \
  -d '{
    "vehicle": {
      "vehicle_id": "bus-412",
      "label": "Bus 412",
      "route": "73",
      "current_delay_min": 6,
      "planned_headway_min": 9,
      "actual_headway_min": 7,
      "dwell_spike": true,
      "recovery_margin_min": 2,
      "driver_relief_risk": true
    },
    "prediction": {
      "vehicle_id": "bus-412",
      "route": "73",
      "risk_score": 90,
      "risk_level": "red",
      "predicted_next_trip_delay_min": 8,
      "confidence": "Medium",
      "factors": []
    },
    "nearby_vehicles": [],
    "route_context": {
      "route": "73",
      "congestion_segment": "Oxford Circus",
      "congestion_delay_min": 4
    }
  }'
```

Get a full deterministic decision bundle:

```bash
curl -s http://127.0.0.1:8000/ai/decision \
  -H 'Content-Type: application/json' \
  -d '{
    "vehicle": {
      "running_number": "412",
      "route_id": "73",
      "delay_seconds": 360,
      "planned_headway_seconds": 540,
      "actual_headway_seconds": 420,
      "recovery_margin_seconds": 120,
      "dwell_spike": true,
      "driver_relief_risk": true
    },
    "nearby_vehicles": [],
    "route_context": {
      "route": "73",
      "congestion_segment": "Oxford Circus",
      "congestion_delay_min": 4,
      "incident_active": false,
      "weather_condition": "clear"
    },
    "historical_context": {
      "analogue_count": 80,
      "average_delay_for_similar_pattern_min": 6
    }
  }'
```

## Antonio Backend Integration

Phase 3A adds adapter modules for Antonio-shaped backend payloads. The AI service does not call Antonio's backend over HTTP yet; these adapters are pure conversion helpers for the future bridge.

Backend mapping:

- `/api/tfl/route/:routeId/vehicles` -> `Vehicle` via `app.adapters.tfl_vehicle_adapter.to_vehicle`
- `/api/corridor/route/:routeId/signals` -> `RouteContext` via `app.adapters.route_context_adapter.to_route_context`
- `/api/baseline/route/:routeId` -> `HistoricalContext` via `app.adapters.historical_context_adapter.to_historical_context`
- `/api/routes/:routeId/delays/summary` -> `HistoricalContext` via `app.adapters.historical_context_adapter.to_historical_context`

Example Antonio-shaped payloads live in `examples/`:

```txt
examples/antonio_vehicle_route55.json
examples/antonio_corridor_route55.json
examples/antonio_baseline_route55.json
```

Until the backend bridge is ready, the frontend can keep using `GET /ai/demo-decision` for the stable scripted demo.

## Current Scope

This pass intentionally excludes `/ai/copilot`, Render config, Pydantic AI Gateway setup, Mubit, and raw CCTV/video processing.

CCTV/JamCam is represented only as structured operational signal:

```txt
queue_growth_score
junction_blockage_risk
bus_lane_obstruction_probability
confidence
source
```
