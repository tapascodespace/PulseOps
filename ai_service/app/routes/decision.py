from typing import Any

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.adapters.vehicle_adapter import RawVehicleInput, to_vehicle
from app.copilot.context_builder import build_copilot_context
from app.copilot.generator import generate_copilot_result
from app.models.kpi import KPIState
from app.models.route_context import HistoricalContext, RouteContext
from app.observability.logfire_setup import span
from app.prediction.risk_engine import calculate_risk
from app.recommendations.recommendation_engine import generate_recommendations


class DecisionRequest(BaseModel):
    vehicle: RawVehicleInput
    nearby_vehicles: list[RawVehicleInput] = []
    route_context: RouteContext
    historical_context: HistoricalContext
    kpis: KPIState | None = None
    question: str | None = None


router = APIRouter()


@router.post("/decision")
async def decision(request: DecisionRequest) -> dict[str, Any]:
    with span(
        "pulseops_ai_decision",
        scenario="flexible_decision",
        route=request.route_context.route,
    ):
        try:
            vehicle = to_vehicle(request.vehicle)
            nearby_vehicles = [to_vehicle(raw_vehicle) for raw_vehicle in request.nearby_vehicles]
        except ValueError as exc:
            raise HTTPException(status_code=422, detail=str(exc)) from exc

        prediction = calculate_risk(
            vehicle,
            request.route_context,
            request.historical_context,
        )
        recommendations = generate_recommendations(
            vehicle,
            prediction,
            nearby_vehicles,
            request.route_context,
        )
        context = build_copilot_context(
            question=request.question or "Why is this route degrading?",
            selected_vehicle=vehicle,
            route_context=request.route_context,
            prediction=prediction,
            recommendations=recommendations,
            kpis=request.kpis,
        )
        copilot = await generate_copilot_result(context)

        return {
            "vehicle": vehicle,
            "route_context": request.route_context,
            "prediction": prediction,
            "recommendations": recommendations,
            "copilot": copilot,
            "source": copilot.source,
            "valid": copilot.valid,
            "validation_reason": copilot.validation_reason,
            "kpis": request.kpis,
        }
