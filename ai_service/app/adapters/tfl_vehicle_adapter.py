from typing import Any

from app.models.vehicle import Vehicle


def _get(payload: dict[str, Any], *keys: str) -> Any:
    for key in keys:
        value = payload.get(key)
        if value is not None:
            return value
    return None


def to_vehicle(payload: dict[str, Any]) -> Vehicle:
    vehicle_id = _get(payload, "vehicleId", "vehicle_id")
    route = _get(payload, "routeId", "route_id", "route", "lineName", "line_name")

    if not vehicle_id:
        raise ValueError("vehicleId is required")
    if not route:
        raise ValueError("routeId is required")

    label = _get(payload, "routeName", "route_name", "label") or str(vehicle_id)

    return Vehicle(
        vehicle_id=str(vehicle_id),
        label=str(label),
        route=str(route),
        lat=_get(payload, "lat", "latitude"),
        lng=_get(payload, "lon", "lng", "longitude"),
        direction=_get(payload, "destination", "direction") or "unknown",
        next_stop_name=_get(payload, "nextStopName", "next_stop_name"),
        next_stop_point_id=_get(payload, "nextStopPointId", "next_stop_point_id"),
        current_trip_id=_get(payload, "tripId", "trip_id", "current_trip_id"),
        current_delay_min=0,
        planned_headway_min=8,
        actual_headway_min=8,
        dwell_spike=False,
        recovery_margin_min=4,
        driver_relief_risk=False,
        timestamp=_get(payload, "timestamp"),
    )
