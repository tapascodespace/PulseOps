from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.copilot.context_builder import build_copilot_context
from app.main import app
from app.prediction.fixtures import (
    demo_historical_context_25,
    demo_kpis,
    demo_route_context_25,
    demo_vehicle_256,
    demo_vehicle_258,
)
from app.prediction.risk_engine import calculate_risk
from app.recommendations.recommendation_engine import generate_recommendations


client = TestClient(app)


def test_live_copilot_disabled_uses_canned_or_fallback(monkeypatch):
    monkeypatch.setenv("USE_LIVE_COPILOT", "false")

    demo_response = client.get("/ai/demo-decision")
    decision_response = client.post(
        "/ai/decision",
        json={
            "vehicle": {
                "vehicle_id": "bus-412",
                "label": "Bus 412",
                "route": "73",
                "current_delay_min": 6,
                "planned_headway_min": 9,
                "actual_headway_min": 7,
                "dwell_spike": True,
                "recovery_margin_min": 2,
            },
            "nearby_vehicles": [],
            "route_context": {
                "route": "73",
                "congestion_segment": "Oxford Circus",
                "congestion_delay_min": 4,
            },
            "historical_context": {
                "analogue_count": 80,
                "average_delay_for_similar_pattern_min": 6,
            },
            "question": "What is happening on Route 73?",
        },
    )

    assert demo_response.status_code == 200
    assert demo_response.json()["copilot"]["source"] == "canned"
    assert decision_response.status_code == 200
    assert decision_response.json()["copilot"]["source"] == "fallback"


def test_missing_live_copilot_config_does_not_break_decision(monkeypatch):
    monkeypatch.setenv("USE_LIVE_COPILOT", "true")
    monkeypatch.delenv("PYDANTIC_AI_MODEL", raising=False)

    response = client.post(
        "/ai/decision",
        json={
            "vehicle": {
                "vehicle_id": "bus-412",
                "label": "Bus 412",
                "route": "73",
                "current_delay_min": 6,
                "planned_headway_min": 9,
                "actual_headway_min": 7,
                "dwell_spike": True,
                "recovery_margin_min": 2,
            },
            "nearby_vehicles": [],
            "route_context": {
                "route": "73",
                "congestion_segment": "Oxford Circus",
                "congestion_delay_min": 4,
            },
            "historical_context": {
                "analogue_count": 80,
                "average_delay_for_similar_pattern_min": 6,
            },
            "question": "What is happening on Route 73?",
        },
    )

    assert response.status_code == 200
    body = response.json()
    assert body["copilot"]["source"] == "fallback"
    assert body["copilot"]["valid"] is True


@pytest.mark.anyio
async def test_live_agent_returns_none_without_model_config(monkeypatch):
    from app.copilot.live_agent import generate_live_copilot_answer

    monkeypatch.setenv("USE_LIVE_COPILOT", "true")
    monkeypatch.delenv("PYDANTIC_AI_MODEL", raising=False)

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
    context = build_copilot_context(
        question="Why is Route 25 degrading?",
        selected_vehicle=demo_vehicle_256,
        route_context=demo_route_context_25,
        prediction=prediction,
        recommendations=recommendations,
        kpis=demo_kpis,
    )

    assert await generate_live_copilot_answer(context) is None


def test_env_example_documents_live_copilot_configuration():
    env_example = Path(".env.example").read_text()

    assert "USE_LIVE_COPILOT=false" in env_example
    assert "PYDANTIC_AI_MODEL=gateway/openai:gpt-4o-mini" in env_example
    assert "PYDANTIC_AI_GATEWAY_API_KEY=" in env_example
    assert "OPENAI_API_KEY=" in env_example
    assert "ANTHROPIC_API_KEY=" in env_example


@pytest.mark.anyio
async def test_live_agent_returns_none_without_gateway_key(monkeypatch):
    from app.copilot.live_agent import generate_live_copilot_answer

    monkeypatch.setenv("USE_LIVE_COPILOT", "true")
    monkeypatch.setenv("PYDANTIC_AI_MODEL", "gateway/openai:gpt-4o-mini")
    monkeypatch.delenv("PYDANTIC_AI_GATEWAY_API_KEY", raising=False)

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
    context = build_copilot_context(
        question="Why is Route 25 degrading?",
        selected_vehicle=demo_vehicle_256,
        route_context=demo_route_context_25,
        prediction=prediction,
        recommendations=recommendations,
        kpis=demo_kpis,
    )

    assert await generate_live_copilot_answer(context) is None
