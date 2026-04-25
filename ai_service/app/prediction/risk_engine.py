from app.models.prediction import Confidence, Prediction, RiskFactor, RiskLevel
from app.models.route_context import HistoricalContext, RouteContext
from app.models.vehicle import Vehicle
from app.observability.logfire_setup import span
from app.prediction.delay_estimator import estimate_next_trip_delay


def get_risk_level(score: int) -> RiskLevel:
    if score >= 70:
        return "red"
    if score >= 40:
        return "amber"
    return "green"


def get_confidence(score: int, historical_context: HistoricalContext) -> Confidence:
    if historical_context.analogue_count >= 100 and score >= 70:
        return "High"
    if historical_context.analogue_count >= 30:
        return "Medium"
    return "Low"


def has_closure_incident(route_context: RouteContext) -> bool:
    description = (route_context.incident_description or "").lower()
    return "closed" in description or "closure" in description


def score_cctv_signal(route_context: RouteContext) -> tuple[int, int, RiskFactor | None]:
    signal = route_context.cctv_signal
    if not signal:
        return 0, 0, None

    score = 0
    impact_min = 0

    if signal.queue_growth_score >= 0.8:
        score += 10
        impact_min += 2
    elif signal.queue_growth_score >= 0.5:
        score += 5
        impact_min += 1

    if signal.junction_blockage_risk >= 0.7:
        score += 5
        impact_min += 1

    if signal.bus_lane_obstruction_probability >= 0.7:
        score += 5
        impact_min += 1

    score = min(score, 15)
    impact_min = min(impact_min, 3)

    if score == 0:
        return 0, 0, None

    return (
        score,
        impact_min,
        RiskFactor(
            code="CCTV_QUEUE_GROWTH",
            label=f"CCTV congestion signal near {signal.location_name}",
            impact_min=impact_min,
            severity="high" if score >= 15 else "medium",
        ),
    )


def calculate_risk(
    vehicle: Vehicle,
    route_context: RouteContext,
    historical_context: HistoricalContext,
) -> Prediction:
    with span(
        "calculate_risk",
        vehicle_id=vehicle.vehicle_id,
        route=vehicle.route,
        analogue_count=historical_context.analogue_count,
    ):
        score = 0
        factors: list[RiskFactor] = []

        if vehicle.current_delay_min >= 6:
            score += 45
            factors.append(
                RiskFactor(
                    code="CURRENT_DELAY_HIGH",
                    label="Current trip already significantly delayed",
                    impact_min=vehicle.current_delay_min,
                    severity="high",
                )
            )
        elif vehicle.current_delay_min >= 3:
            score += 22
            factors.append(
                RiskFactor(
                    code="CURRENT_DELAY_MEDIUM",
                    label="Current trip running behind schedule",
                    impact_min=vehicle.current_delay_min,
                    severity="medium",
                )
            )
        elif vehicle.current_delay_min > 0:
            score += 10
            factors.append(
                RiskFactor(
                    code="CURRENT_DELAY_LOW",
                    label="Minor current delay",
                    impact_min=vehicle.current_delay_min,
                    severity="low",
                )
            )

        if route_context.congestion_delay_min > 0:
            congestion_multiplier = 4 if route_context.congestion_delay_min >= 5 else 3
            congestion_risk = min(
                round(route_context.congestion_delay_min * congestion_multiplier),
                24,
            )
            score += congestion_risk
            factors.append(
                RiskFactor(
                    code="CONGESTION_AHEAD",
                    label=f"{route_context.congestion_segment} congestion",
                    impact_min=route_context.congestion_delay_min,
                    severity="high" if route_context.congestion_delay_min >= 5 else "medium",
                )
            )

        if vehicle.dwell_spike:
            score += 8
            factors.append(
                RiskFactor(
                    code="DWELL_SPIKE",
                    label="Dwell-time spike at Stratford",
                    impact_min=2,
                    severity="medium",
                )
            )

        if vehicle.actual_headway_min < vehicle.planned_headway_min * 0.6:
            score += 12
            factors.append(
                RiskFactor(
                    code="HEADWAY_COMPRESSION",
                    label="Headway compression with following bus",
                    impact_min=3,
                    severity="high",
                )
            )

        if vehicle.recovery_margin_min <= 2:
            score += 8
            factors.append(
                RiskFactor(
                    code="LOW_RECOVERY_MARGIN",
                    label="Low recovery margin before next trip",
                    impact_min=3,
                    severity="high",
                )
            )

        if route_context.incident_active:
            closure_incident = has_closure_incident(route_context)
            score += 15 if closure_incident else 5
            factors.append(
                RiskFactor(
                    code="ACTIVE_INCIDENT",
                    label=route_context.incident_description or "Active route incident",
                    impact_min=4 if closure_incident else 2,
                    severity="high" if closure_incident else "medium",
                )
            )

        if route_context.weather_condition == "heavy_rain":
            score += 6
            factors.append(
                RiskFactor(
                    code="WEATHER_HEAVY_RAIN",
                    label="Heavy rain increasing route variability",
                    impact_min=2,
                    severity="medium",
                )
            )
        elif route_context.weather_condition == "rain":
            score += 2
            factors.append(
                RiskFactor(
                    code="WEATHER_RAIN",
                    label="Rain increasing route variability",
                    impact_min=1,
                    severity="low",
                )
            )

        cctv_score, _, cctv_factor = score_cctv_signal(route_context)
        score += cctv_score
        if cctv_factor:
            factors.append(cctv_factor)

        risk_score = min(100, round(score))

        return Prediction(
            vehicle_id=vehicle.vehicle_id,
            route=vehicle.route,
            risk_score=risk_score,
            risk_level=get_risk_level(risk_score),
            predicted_next_trip_delay_min=estimate_next_trip_delay(vehicle, route_context),
            confidence=get_confidence(risk_score, historical_context),
            factors=factors,
        )
