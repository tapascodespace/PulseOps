from pydantic import BaseModel, Field


class Vehicle(BaseModel):
    vehicle_id: str = Field(..., description="Stable vehicle identifier")
    running_number: str | None = None
    label: str
    route: str
    lat: float | None = None
    lng: float | None = None
    direction: str = "unknown"
    next_stop_name: str | None = None
    next_stop_point_id: str | None = None

    current_trip_id: str | None = None
    previous_trip_id: str | None = None
    block_id: str | None = None

    current_delay_min: float = Field(0, ge=0)
    next_trip_start: str | None = None

    planned_headway_min: float = Field(..., gt=0)
    actual_headway_min: float = Field(..., gt=0)

    dwell_spike: bool = False
    recovery_margin_min: float = Field(4, ge=0)
    driver_relief_risk: bool = False

    timestamp: str | None = None
