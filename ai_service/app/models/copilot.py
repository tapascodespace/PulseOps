from typing import Literal

from pydantic import BaseModel, Field

from app.models.kpi import KPIState
from app.models.prediction import Prediction
from app.models.recommendation import Recommendation
from app.models.route_context import RouteContext
from app.models.vehicle import Vehicle


class CopilotContext(BaseModel):
    user_question: str
    selected_vehicle: Vehicle
    route_context: RouteContext
    prediction: Prediction
    recommendations: list[Recommendation]
    kpis: KPIState | None = None


class CopilotAnswer(BaseModel):
    situation: str
    cause: str
    recommended_action: str
    expected_impact: str
    confidence: Literal["Low", "Medium", "High"]
    missing_data: list[str] = Field(default_factory=list)


class DemoCopilotResult(BaseModel):
    answer: CopilotAnswer
    source: Literal["canned", "fallback", "llm"]
    valid: bool
    validation_reason: str | None = None
