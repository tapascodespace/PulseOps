from app.prediction.fixtures import (
    demo_historical_context_25,
    demo_route_context_25,
    synthetic_vehicles,
)
from app.models.route_context import HistoricalContext, RouteContext
from app.models.vehicle import Vehicle
from app.prediction.risk_engine import calculate_risk


def test_bus_256_is_red_high_confidence_and_late():
    prediction = calculate_risk(
        synthetic_vehicles[0],
        demo_route_context_25,
        demo_historical_context_25,
    )

    assert prediction.vehicle_id == "bus-256"
    assert prediction.risk_level == "red"
    assert 80 <= prediction.risk_score <= 90
    assert 9 <= prediction.predicted_next_trip_delay_min <= 11
    assert prediction.confidence == "High"
    assert any(factor.code == "CCTV_QUEUE_GROWTH" for factor in prediction.factors)


def test_five_synthetic_buses_have_valid_predictions():
    for vehicle in synthetic_vehicles:
        route_context = demo_route_context_25
        if vehicle.route != "25":
            route_context = demo_route_context_25.model_copy(
                update={
                    "route": vehicle.route,
                    "congestion_delay_min": 0,
                    "incident_active": False,
                    "incident_description": None,
                    "cctv_signal": None,
                    "weather_condition": "clear",
                }
            )

        prediction = calculate_risk(
            vehicle,
            route_context,
            demo_historical_context_25,
        )

        assert 0 <= prediction.risk_score <= 100
        assert prediction.risk_level in {"green", "amber", "red"}
        assert prediction.confidence in {"Low", "Medium", "High"}


def test_closure_with_congestion_pushes_minor_delay_to_amber():
    vehicle = Vehicle(
        vehicle_id="route-55-test-bus",
        label="Route 55 Test Bus",
        route="55",
        current_delay_min=1,
        planned_headway_min=8,
        actual_headway_min=8,
        recovery_margin_min=4,
    )
    route_context = RouteContext(
        route="55",
        congestion_segment="Old Street corridor",
        congestion_delay_min=5,
        incident_active=True,
        incident_description="Closed",
        weather_condition="clear",
    )

    prediction = calculate_risk(
        vehicle,
        route_context,
        HistoricalContext(analogue_count=20),
    )

    assert prediction.risk_level in {"amber", "red"}
    assert any(
        factor.code == "ACTIVE_INCIDENT" and factor.severity == "high"
        for factor in prediction.factors
    )
