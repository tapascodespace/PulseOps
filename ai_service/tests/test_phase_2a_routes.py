from fastapi.testclient import TestClient

from app.main import app


client = TestClient(app)


ROUTE_73_CONTEXT = {
    "route": "73",
    "congestion_segment": "Oxford Circus",
    "congestion_delay_min": 4,
    "incident_active": False,
    "weather_condition": "clear",
}


BUS_412 = {
    "vehicle_id": "bus-412",
    "label": "Bus 412",
    "route": "73",
    "direction": "Stoke Newington -> Oxford Circus",
    "current_delay_min": 6,
    "planned_headway_min": 9,
    "actual_headway_min": 7,
    "dwell_spike": True,
    "recovery_margin_min": 2,
    "driver_relief_risk": True,
}


def test_predict_works_for_bus_412_on_route_73():
    response = client.post(
        "/ai/predict",
        json={
            "vehicle": BUS_412,
            "route_context": ROUTE_73_CONTEXT,
            "historical_context": {
                "analogue_count": 80,
                "average_delay_for_similar_pattern_min": 6,
            },
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["vehicle_id"] == "bus-412"
    assert body["route"] == "73"
    assert body["risk_level"] == "red"
    assert body["predicted_next_trip_delay_min"] >= 8


def test_recommend_returns_adjust_driver_relief_when_driver_relief_risk_true():
    prediction = client.post(
        "/ai/predict",
        json={
            "vehicle": BUS_412,
            "route_context": ROUTE_73_CONTEXT,
            "historical_context": {
                "analogue_count": 80,
                "average_delay_for_similar_pattern_min": 6,
            },
        },
    ).json()

    response = client.post(
        "/ai/recommend",
        json={
            "vehicle": BUS_412,
            "prediction": prediction,
            "nearby_vehicles": [],
            "route_context": ROUTE_73_CONTEXT,
        },
    )

    assert response.status_code == 200
    action_types = [recommendation["action_type"] for recommendation in response.json()]
    assert "adjust_driver_relief" in action_types


def test_decision_works_for_non_route_25_input_with_fallback_answer():
    response = client.post(
        "/ai/decision",
        json={
            "vehicle": BUS_412,
            "nearby_vehicles": [],
            "route_context": ROUTE_73_CONTEXT,
            "historical_context": {
                "analogue_count": 80,
                "average_delay_for_similar_pattern_min": 6,
            },
            "kpis": {
                "delays_prevented": 3,
                "passenger_wait_minutes_saved": 12,
                "bunching_events_avoided": 1,
                "on_time_departure_pct": 88,
                "baseline_on_time_departure_pct": 82,
            },
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["vehicle"]["vehicle_id"] == "bus-412"
    assert body["route_context"]["route"] == "73"
    assert body["prediction"]["vehicle_id"] == "bus-412"
    assert body["recommendations"]
    assert body["copilot"]["source"] == "fallback"
    assert body["copilot"]["valid"] is True
    assert "Bus 412" in body["copilot"]["answer"]["situation"]
