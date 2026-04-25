import json
from pathlib import Path

from app.adapters.historical_context_adapter import to_historical_context
from app.adapters.route_context_adapter import to_route_context
from app.adapters.tfl_vehicle_adapter import to_vehicle
from app.prediction.risk_engine import calculate_risk
from app.recommendations.recommendation_engine import generate_recommendations


EXAMPLES_DIR = Path(__file__).resolve().parents[1] / "examples"


def load_example(filename: str) -> dict:
    return json.loads((EXAMPLES_DIR / filename).read_text())


def test_tfl_vehicle_adapter_maps_antonio_vehicle_payload():
    vehicle = to_vehicle(load_example("antonio_vehicle_route55.json"))

    assert vehicle.vehicle_id == "tfl-bus-55-9001"
    assert vehicle.route == "55"
    assert vehicle.label == "Route 55"
    assert vehicle.current_trip_id == "trip-route55-east-001"
    assert vehicle.direction == "Oxford Circus"
    assert vehicle.next_stop_name == "Old Street Station"
    assert vehicle.next_stop_point_id == "490000235A"
    assert vehicle.lat == 51.5257
    assert vehicle.lng == -0.0874
    assert vehicle.timestamp == "2026-04-25T09:15:00Z"
    assert vehicle.current_delay_min == 0
    assert vehicle.planned_headway_min == 8
    assert vehicle.actual_headway_min == 8
    assert vehicle.recovery_margin_min == 4
    assert vehicle.dwell_spike is False
    assert vehicle.driver_relief_risk is False


def test_route_context_adapter_maps_antonio_corridor_payload():
    route_context = to_route_context(load_example("antonio_corridor_route55.json"))

    assert route_context.route == "55"
    assert route_context.congestion_segment == "Old Street corridor"
    assert route_context.congestion_delay_min == 7
    assert route_context.incident_active is True
    assert route_context.incident_description == "Roadworks causing queue growth near Old Street"
    assert route_context.weather_condition == "rain"


def test_route_context_adapter_supports_snake_case_and_delay_minutes():
    route_context = to_route_context(
        {
            "route_id": "149",
            "segment": "London Bridge",
            "delay_min": 3.5,
            "incident_active": False,
            "weather": "heavy_rain",
        }
    )

    assert route_context.route == "149"
    assert route_context.congestion_segment == "London Bridge"
    assert route_context.congestion_delay_min == 3.5
    assert route_context.incident_active is False
    assert route_context.weather_condition == "heavy_rain"


def test_route_context_adapter_applies_safe_defaults():
    route_context = to_route_context({"route": "55"})

    assert route_context.route == "55"
    assert route_context.congestion_segment == "Unknown corridor"
    assert route_context.congestion_delay_min == 0
    assert route_context.incident_active is False
    assert route_context.weather_condition == "clear"


def test_historical_context_adapter_maps_baseline_payload():
    historical_context = to_historical_context(load_example("antonio_baseline_route55.json"))

    assert historical_context.analogue_count == 128
    assert historical_context.average_delay_for_similar_pattern_min == 6
    assert historical_context.baseline_headway_min == 8
    assert historical_context.baseline_dwell_min == 1.4


def test_historical_context_adapter_uses_latest_ewt_and_count_fallbacks():
    historical_context = to_historical_context(
        {
            "count": 42,
            "latest": {
                "ewtMin": 4.25,
            },
        }
    )

    assert historical_context.analogue_count == 42
    assert historical_context.average_delay_for_similar_pattern_min == 4.25


def test_historical_context_adapter_applies_safe_defaults():
    historical_context = to_historical_context({})

    assert historical_context.analogue_count == 0
    assert historical_context.average_delay_for_similar_pattern_min == 0


def test_backend_shaped_payloads_can_drive_prediction_and_recommendations():
    vehicle = to_vehicle(load_example("antonio_vehicle_route55.json"))
    route_context = to_route_context(load_example("antonio_corridor_route55.json"))
    historical_context = to_historical_context(load_example("antonio_baseline_route55.json"))

    prediction = calculate_risk(vehicle, route_context, historical_context)
    recommendations = generate_recommendations(
        vehicle,
        prediction,
        nearby_vehicles=[],
        route_context=route_context,
    )

    assert prediction.vehicle_id == "tfl-bus-55-9001"
    assert prediction.route == "55"
    assert 0 <= prediction.risk_score <= 100
    assert prediction.risk_level in {"green", "amber", "red"}
    assert prediction.confidence in {"Low", "Medium", "High"}
    assert recommendations
