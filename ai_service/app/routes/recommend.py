from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.adapters.vehicle_adapter import RawVehicleInput, to_vehicle
from app.models.prediction import Prediction
from app.models.recommendation import Recommendation
from app.models.route_context import RouteContext
from app.recommendations.recommendation_engine import generate_recommendations


class RecommendRequest(BaseModel):
    vehicle: RawVehicleInput
    prediction: Prediction
    nearby_vehicles: list[RawVehicleInput] = []
    route_context: RouteContext


router = APIRouter()


@router.post("/recommend", response_model=list[Recommendation])
def recommend(request: RecommendRequest) -> list[Recommendation]:
    try:
        vehicle = to_vehicle(request.vehicle)
        nearby_vehicles = [to_vehicle(raw_vehicle) for raw_vehicle in request.nearby_vehicles]
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    return generate_recommendations(
        vehicle,
        request.prediction,
        nearby_vehicles,
        request.route_context,
    )
