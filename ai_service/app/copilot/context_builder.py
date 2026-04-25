from app.models.copilot import CopilotContext
from app.models.kpi import KPIState
from app.models.prediction import Prediction
from app.models.recommendation import Recommendation
from app.models.route_context import RouteContext
from app.models.vehicle import Vehicle
from app.observability.logfire_setup import span


def build_copilot_context(
    question: str,
    selected_vehicle: Vehicle,
    route_context: RouteContext,
    prediction: Prediction,
    recommendations: list[Recommendation],
    kpis: KPIState | None = None,
) -> CopilotContext:
    with span(
        "build_copilot_context",
        vehicle_id=selected_vehicle.vehicle_id,
        route=selected_vehicle.route,
        risk_level=prediction.risk_level,
        risk_score=prediction.risk_score,
        recommendation_count=len(recommendations),
    ):
        return CopilotContext(
            user_question=question,
            selected_vehicle=selected_vehicle,
            route_context=route_context,
            prediction=prediction,
            recommendations=recommendations,
            kpis=kpis,
        )
