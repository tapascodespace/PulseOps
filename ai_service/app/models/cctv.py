from typing import Literal

from pydantic import BaseModel, Field


class CCTVSignal(BaseModel):
    camera_id: str
    location_name: str
    route: str | None = None
    nearest_stop: str | None = None
    nearest_segment: str
    timestamp: str | None = None

    queue_growth_score: float = Field(..., ge=0, le=1)
    junction_blockage_risk: float = Field(..., ge=0, le=1)
    bus_lane_obstruction_probability: float = Field(..., ge=0, le=1)

    confidence: Literal["Low", "Medium", "High"]
    source: Literal["jamcam", "mock", "manual"] = "mock"
