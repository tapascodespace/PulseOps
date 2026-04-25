from typing import Literal

from pydantic import BaseModel, Field


Confidence = Literal["Low", "Medium", "High"]

ActionType = Literal[
    "hold_following_bus",
    "short_turn",
    "reallocate_spare",
    "adjust_driver_relief",
    "notify_controller",
]


class ProjectedImpact(BaseModel):
    wait_minutes_saved: float = Field(..., ge=0)
    bunching_events_avoided: int = Field(..., ge=0)
    delay_reduction_min: float = Field(..., ge=0)


class Recommendation(BaseModel):
    id: str
    vehicle_id: str
    action_type: ActionType
    title: str
    description: str
    target_vehicle_id: str | None = None
    location: str | None = None
    duration_sec: int | None = Field(None, ge=0)
    projected_impact: ProjectedImpact
    confidence: Confidence
