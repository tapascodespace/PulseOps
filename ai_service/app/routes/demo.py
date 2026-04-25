from fastapi import APIRouter

from app.copilot.context_builder import build_copilot_context
from app.copilot.generator import generate_copilot_result
from app.observability.logfire_setup import span
from app.prediction.fixtures import (
    demo_historical_context_25,
    demo_kpis,
    demo_route_context_25,
    demo_vehicle_256,
    demo_vehicle_258,
)
from app.prediction.risk_engine import calculate_risk
from app.recommendations.recommendation_engine import generate_recommendations


router = APIRouter()


@router.get("/demo-decision")
async def demo_decision() -> dict:
    with span("pulseops_ai_decision", scenario="route_25_demo", route="25", vehicle_id="bus-256"):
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
        copilot = await generate_copilot_result(context)

        return {
            "vehicle": demo_vehicle_256,
            "route_context": demo_route_context_25,
            "prediction": prediction,
            "recommendations": recommendations,
            "copilot": copilot,
            "kpis": demo_kpis,
        }
