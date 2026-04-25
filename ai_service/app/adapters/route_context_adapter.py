from typing import Any

from app.models.route_context import RouteContext


def _get(payload: dict[str, Any], *keys: str) -> Any:
    for key in keys:
        value = payload.get(key)
        if value is not None:
            return value
    return None


def _minutes_from(payload: dict[str, Any]) -> float:
    minutes = _get(
        payload,
        "congestionDelayMin",
        "congestion_delay_min",
        "delayMinutes",
        "delay_min",
    )
    if minutes is not None:
        return minutes

    seconds = _get(payload, "delaySeconds", "delay_seconds", "trafficDelaySeconds")
    if seconds is not None:
        return seconds / 60

    return 0


def _incident_description(payload: dict[str, Any]) -> str | None:
    explicit_description = _get(payload, "incidentDescription", "incident_description", "description")
    if explicit_description:
        return explicit_description

    incidents = payload.get("incidents")
    if isinstance(incidents, list) and incidents:
        first_incident = incidents[0]
        if isinstance(first_incident, dict):
            return _get(first_incident, "incidentDescription", "description", "summary")
        if isinstance(first_incident, str):
            return first_incident

    return None


def _weather_condition(payload: dict[str, Any]) -> str:
    weather = _get(payload, "weatherCondition", "weather_condition", "weather") or "clear"
    if weather in {"clear", "rain", "heavy_rain"}:
        return weather
    return "clear"


def to_route_context(payload: dict[str, Any]) -> RouteContext:
    route = _get(payload, "routeId", "route_id", "route")
    if not route:
        raise ValueError("routeId, route_id, or route is required")

    incident_active = _get(payload, "incidentActive", "incident_active")
    incidents = payload.get("incidents")

    return RouteContext(
        route=str(route),
        congestion_segment=_get(
            payload,
            "congestionSegment",
            "congestion_segment",
            "segment",
            "corridor",
        )
        or "Unknown corridor",
        recommended_hold_location=_get(
            payload,
            "recommendedHoldLocation",
            "recommended_hold_location",
        ),
        congestion_delay_min=_minutes_from(payload),
        incident_active=bool(incident_active) if incident_active is not None else False,
        incident_description=_incident_description(payload),
        weather_condition=_weather_condition(payload),
    )
