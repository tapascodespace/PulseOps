from fastapi.testclient import TestClient

from app.main import app


client = TestClient(app)


def test_health_returns_ok():
    response = client.get("/health")

    assert response.status_code == 200
    assert response.json() == {"status": "ok", "service": "pulseops-ai"}


def test_demo_decision_returns_route_25_story():
    response = client.get("/ai/demo-decision")

    assert response.status_code == 200
    body = response.json()

    assert body["vehicle"]["vehicle_id"] == "bus-256"
    assert body["prediction"]["risk_level"] == "red"
    assert body["prediction"]["confidence"] == "High"
    assert body["recommendations"][0]["action_type"] == "hold_following_bus"
    assert body["recommendations"][0]["target_vehicle_id"] == "bus-258"
    assert "90 seconds" in body["recommendations"][0]["title"]
    assert body["copilot"]["source"] == "canned"
    assert body["copilot"]["valid"] is True
