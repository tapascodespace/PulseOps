from app.copilot.context_builder import build_copilot_context
from app.copilot.validator import validate_copilot_answer
from app.models.copilot import CopilotAnswer
from app.prediction.fixtures import (
    demo_historical_context_25,
    demo_kpis,
    demo_route_context_25,
    demo_vehicle_256,
    demo_vehicle_258,
)
from app.prediction.risk_engine import calculate_risk
from app.recommendations.recommendation_engine import generate_recommendations


def test_validator_rejects_unsupported_accident_claim():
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

    answer = CopilotAnswer(
        situation="Bus 256 is delayed because of an accident.",
        cause="An accident is blocking the route.",
        recommended_action="Hold Bus 258 at Stratford for 90 seconds.",
        expected_impact="This should prevent bunching.",
        confidence="High",
    )

    valid, reason = validate_copilot_answer(answer, context)

    assert not valid
    assert reason is not None
    assert "accident" in reason.lower()

