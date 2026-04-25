from typing import Any

from app.models.route_context import HistoricalContext


def _get(payload: dict[str, Any], *keys: str) -> Any:
    for key in keys:
        value = payload.get(key)
        if value is not None:
            return value
    return None


def _latest_value(payload: dict[str, Any], key: str) -> Any:
    latest = payload.get("latest")
    if isinstance(latest, dict):
        return latest.get(key)
    return None


def to_historical_context(payload: dict[str, Any]) -> HistoricalContext:
    analogue_count = _get(payload, "sampleCount", "sample_count")
    if analogue_count is None:
        analogue_count = _get(payload, "count")

    average_delay_min = _get(
        payload,
        "averageDelayForSimilarPatternMin",
        "average_delay_for_similar_pattern_min",
        "avgDelayMin",
        "avg_delay_min",
    )

    if average_delay_min is None:
        avg_delay_seconds = _get(payload, "avgDelaySeconds", "avg_delay_seconds")
        if avg_delay_seconds is not None:
            average_delay_min = avg_delay_seconds / 60

    if average_delay_min is None:
        average_delay_min = _latest_value(payload, "ewtMin")

    return HistoricalContext(
        analogue_count=analogue_count or 0,
        average_delay_for_similar_pattern_min=average_delay_min or 0,
        baseline_dwell_min=_get(payload, "baselineDwellMin", "baseline_dwell_min"),
        baseline_headway_min=_get(payload, "baselineHeadwayMin", "baseline_headway_min"),
    )
