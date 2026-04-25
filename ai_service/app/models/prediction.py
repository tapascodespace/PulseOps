from typing import Literal

from pydantic import BaseModel, Field


Severity = Literal["low", "medium", "high"]
RiskLevel = Literal["green", "amber", "red"]
Confidence = Literal["Low", "Medium", "High"]


class RiskFactor(BaseModel):
    code: str
    label: str
    impact_min: float = Field(..., ge=0)
    severity: Severity


class Prediction(BaseModel):
    vehicle_id: str
    route: str
    risk_score: int = Field(..., ge=0, le=100)
    risk_level: RiskLevel
    predicted_next_trip_delay_min: int = Field(..., ge=0)
    confidence: Confidence
    factors: list[RiskFactor]
