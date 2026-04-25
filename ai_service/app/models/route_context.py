from typing import Literal

from pydantic import BaseModel, Field

from app.models.cctv import CCTVSignal


class RouteContext(BaseModel):
    route: str
    congestion_segment: str
    recommended_hold_location: str | None = Field(default=None, exclude=True)
    congestion_delay_min: float = Field(0, ge=0)
    incident_active: bool = False
    incident_description: str | None = None
    weather_condition: Literal["clear", "rain", "heavy_rain"] = "clear"
    cctv_signal: CCTVSignal | None = None
    timestamp: str | None = None


class HistoricalContext(BaseModel):
    analogue_count: int = Field(0, ge=0)
    average_delay_for_similar_pattern_min: float = Field(0, ge=0)
    baseline_dwell_min: float | None = None
    baseline_headway_min: float | None = None
