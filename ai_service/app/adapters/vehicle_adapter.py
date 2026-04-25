from pydantic import BaseModel

from app.models.vehicle import Vehicle


class RawVehicleInput(BaseModel):
    vehicle_id: str | None = None
    running_number: str | None = None
    label: str | None = None
    route: str | None = None
    route_id: str | None = None
    line_name: str | None = None
    lat: float | None = None
    lng: float | None = None
    direction: str | None = None
    next_stop_name: str | None = None
    next_stop_point_id: str | None = None
    current_trip_id: str | None = None
    previous_trip_id: str | None = None
    block_id: str | None = None
    delay_seconds: float | None = None
    current_delay_min: float | None = None
    planned_headway_min: float | None = None
    planned_headway_seconds: float | None = None
    actual_headway_min: float | None = None
    actual_headway_seconds: float | None = None
    dwell_spike: bool = False
    recovery_margin_min: float | None = None
    recovery_margin_seconds: float | None = None
    driver_relief_risk: bool = False
    timestamp: str | None = None


def _minutes_from(value_min: float | None, value_seconds: float | None, default: float) -> float:
    if value_min is not None:
        return value_min
    if value_seconds is not None:
        return value_seconds / 60
    return default


def to_vehicle(raw: RawVehicleInput) -> Vehicle:
    vehicle_id = raw.vehicle_id or raw.running_number
    if not vehicle_id:
        raise ValueError("vehicle_id or running_number is required")

    route = raw.route or raw.route_id or raw.line_name
    if not route:
        raise ValueError("route, route_id, or line_name is required")

    planned_headway_min = _minutes_from(
        raw.planned_headway_min,
        raw.planned_headway_seconds,
        8,
    )

    return Vehicle(
        vehicle_id=vehicle_id,
        running_number=raw.running_number,
        label=raw.label or (f"Bus {raw.running_number}" if raw.running_number else vehicle_id),
        route=route,
        lat=raw.lat,
        lng=raw.lng,
        direction=raw.direction or "unknown",
        next_stop_name=raw.next_stop_name,
        next_stop_point_id=raw.next_stop_point_id,
        current_trip_id=raw.current_trip_id,
        previous_trip_id=raw.previous_trip_id,
        block_id=raw.block_id,
        current_delay_min=_minutes_from(raw.current_delay_min, raw.delay_seconds, 0),
        planned_headway_min=planned_headway_min,
        actual_headway_min=_minutes_from(
            raw.actual_headway_min,
            raw.actual_headway_seconds,
            planned_headway_min,
        ),
        dwell_spike=raw.dwell_spike,
        recovery_margin_min=_minutes_from(
            raw.recovery_margin_min,
            raw.recovery_margin_seconds,
            4,
        ),
        driver_relief_risk=raw.driver_relief_risk,
        timestamp=raw.timestamp,
    )
