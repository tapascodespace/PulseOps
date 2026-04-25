from fastapi import APIRouter, HTTPException
from pydantic import BaseModel

from app.adapters.vehicle_adapter import RawVehicleInput, to_vehicle
from app.models.prediction import Prediction
from app.models.route_context import HistoricalContext, RouteContext
from app.prediction.risk_engine import calculate_risk


class PredictRequest(BaseModel):
    vehicle: RawVehicleInput
    route_context: RouteContext
    historical_context: HistoricalContext


router = APIRouter()


@router.post("/predict", response_model=Prediction)
def predict(request: PredictRequest) -> Prediction:
    try:
        vehicle = to_vehicle(request.vehicle)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc

    return calculate_risk(
        vehicle,
        request.route_context,
        request.historical_context,
    )
