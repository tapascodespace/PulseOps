from pydantic import BaseModel, Field


class KPIState(BaseModel):
    delays_prevented: int = Field(0, ge=0)
    passenger_wait_minutes_saved: float = Field(0, ge=0)
    bunching_events_avoided: int = Field(0, ge=0)
    on_time_departure_pct: float = Field(0, ge=0, le=100)
    baseline_on_time_departure_pct: float = Field(0, ge=0, le=100)
