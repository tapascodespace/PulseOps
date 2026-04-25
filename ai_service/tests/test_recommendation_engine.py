from app.prediction.fixtures import (
    demo_historical_context_25,
    demo_route_context_25,
    demo_vehicle_256,
    demo_vehicle_258,
)
from app.models.prediction import Prediction
from app.models.route_context import HistoricalContext, RouteContext
from app.models.vehicle import Vehicle
from app.prediction.risk_engine import calculate_risk
from app.recommendations.recommendation_engine import generate_recommendations


def test_hold_bus_258_is_top_recommendation():
    prediction = calculate_risk(
        demo_vehicle_256,
        demo_route_context_25,
        demo_historical_context_25,
    )

    recommendations = generate_recommendations(
        demo_vehicle_256,
        prediction,
        [demo_vehicle_258],
        demo_route_context_25,
    )

    assert recommendations
    assert recommendations[0].action_type == "hold_following_bus"
    assert recommendations[0].target_vehicle_id == "bus-258"
    assert recommendations[0].title == "Hold Bus 258 at Stratford for 90 seconds"
    assert recommendations[0].location == "Stratford"


def test_hold_recommendation_uses_vehicle_next_stop_for_live_route():
    vehicle = Vehicle(
        vehicle_id="veh-route55-lead",
        label="Bus LTZ1379",
        route="55",
        direction="Oxford Circus",
        next_stop_name="Old Street Station",
        current_delay_min=4,
        planned_headway_min=8,
        actual_headway_min=4,
        recovery_margin_min=1,
    )
    following_bus = Vehicle(
        vehicle_id="veh-route55-following",
        label="Bus LTZ1380",
        route="55",
        direction="Oxford Circus",
        next_stop_name="Great Eastern Street",
        current_delay_min=0,
        planned_headway_min=8,
        actual_headway_min=4,
        recovery_margin_min=4,
    )
    route_context = RouteContext(
        route="55",
        congestion_segment="Old Street corridor",
        congestion_delay_min=5,
        incident_active=True,
        incident_description="Closed",
    )
    prediction = calculate_risk(vehicle, route_context, HistoricalContext(analogue_count=50))

    recommendations = generate_recommendations(
        vehicle,
        prediction,
        [following_bus],
        route_context,
    )

    assert recommendations[0].action_type == "hold_following_bus"
    assert recommendations[0].title == "Hold Bus LTZ1380 at Old Street Station for 90 seconds"
    assert recommendations[0].location == "Old Street Station"


def test_hold_recommendation_falls_back_to_congestion_segment():
    vehicle = Vehicle(
        vehicle_id="veh-route55-lead",
        label="Bus LTZ1379",
        route="55",
        direction="Oxford Circus",
        current_delay_min=4,
        planned_headway_min=8,
        actual_headway_min=4,
        recovery_margin_min=1,
    )
    following_bus = Vehicle(
        vehicle_id="veh-route55-following",
        label="Bus LTZ1380",
        route="55",
        direction="Oxford Circus",
        current_delay_min=0,
        planned_headway_min=8,
        actual_headway_min=4,
        recovery_margin_min=4,
    )
    route_context = RouteContext(
        route="55",
        congestion_segment="Old Street corridor",
        congestion_delay_min=5,
        incident_active=True,
        incident_description="Closed",
    )
    prediction = Prediction(
        vehicle_id=vehicle.vehicle_id,
        route=vehicle.route,
        risk_score=75,
        risk_level="red",
        predicted_next_trip_delay_min=6,
        confidence="Medium",
        factors=[],
    )

    recommendations = generate_recommendations(
        vehicle,
        prediction,
        [following_bus],
        route_context,
    )

    assert recommendations[0].title == "Hold Bus LTZ1380 at Old Street corridor for 90 seconds"
    assert recommendations[0].location == "Old Street corridor"
