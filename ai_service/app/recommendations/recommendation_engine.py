from app.models.prediction import Prediction
from app.models.recommendation import ProjectedImpact, Recommendation
from app.models.route_context import RouteContext
from app.models.vehicle import Vehicle
from app.observability.logfire_setup import span


def find_following_bus(vehicle: Vehicle, nearby_vehicles: list[Vehicle]) -> Vehicle | None:
    same_route = [
        candidate
        for candidate in nearby_vehicles
        if candidate.route == vehicle.route and candidate.vehicle_id != vehicle.vehicle_id
    ]
    if not same_route:
        return None

    return same_route[0]


def resolve_recommendation_location(
    vehicle: Vehicle,
    route_context: RouteContext,
    following_bus: Vehicle | None = None,
) -> str:
    return (
        route_context.recommended_hold_location
        or vehicle.next_stop_name
        or (following_bus.next_stop_name if following_bus else None)
        or route_context.congestion_segment
        or "next timing point"
    )


def generate_recommendations(
    vehicle: Vehicle,
    prediction: Prediction,
    nearby_vehicles: list[Vehicle],
    route_context: RouteContext,
) -> list[Recommendation]:
    with span(
        "generate_recommendations",
        vehicle_id=vehicle.vehicle_id,
        route=vehicle.route,
        risk_level=prediction.risk_level,
        risk_score=prediction.risk_score,
    ):
        recommendations: list[Recommendation] = []
        following_bus = find_following_bus(vehicle, nearby_vehicles)
        headway_compressed = vehicle.actual_headway_min < vehicle.planned_headway_min * 0.6
        action_location = resolve_recommendation_location(
            vehicle,
            route_context,
            following_bus,
        )

        if prediction.risk_score >= 70 and following_bus and headway_compressed:
            recommendations.append(
                Recommendation(
                    id="rec-hold-following-bus",
                    vehicle_id=vehicle.vehicle_id,
                    action_type="hold_following_bus",
                    title=f"Hold {following_bus.label} at {action_location} for 90 seconds",
                    description=(
                        "Prevents bunching by restoring spacing between the delayed bus "
                        "and the following service."
                    ),
                    target_vehicle_id=following_bus.vehicle_id,
                    location=action_location,
                    duration_sec=90,
                    projected_impact=ProjectedImpact(
                        wait_minutes_saved=6,
                        bunching_events_avoided=1,
                        delay_reduction_min=4,
                    ),
                    confidence="High",
                )
            )

        if prediction.predicted_next_trip_delay_min >= 8:
            recommendations.append(
                Recommendation(
                    id="rec-short-turn",
                    vehicle_id=vehicle.vehicle_id,
                    action_type="short_turn",
                    title=f"Short-turn {vehicle.label} after {action_location}",
                    description=(
                        "Terminates the delayed trip early so the bus can re-enter service "
                        "in the opposite direction closer to schedule."
                    ),
                    location=action_location,
                    projected_impact=ProjectedImpact(
                        wait_minutes_saved=9,
                        bunching_events_avoided=1,
                        delay_reduction_min=9,
                    ),
                    confidence="Medium",
                )
            )

        has_hold_action = any(
            recommendation.action_type == "hold_following_bus"
            for recommendation in recommendations
        )

        if prediction.risk_score >= 85 and not has_hold_action:
            recommendations.append(
                Recommendation(
                    id="rec-reallocate-spare",
                    vehicle_id=vehicle.vehicle_id,
                    action_type="reallocate_spare",
                    title="Dispatch standby bus from depot",
                    description=(
                        "Use a spare vehicle to protect the next departure if spacing "
                        "intervention is not available."
                    ),
                    projected_impact=ProjectedImpact(
                        wait_minutes_saved=8,
                        bunching_events_avoided=0,
                        delay_reduction_min=6,
                    ),
                    confidence="Medium",
                )
            )

        if vehicle.driver_relief_risk:
            recommendations.append(
                Recommendation(
                    id="rec-adjust-driver-relief",
                    vehicle_id=vehicle.vehicle_id,
                    action_type="adjust_driver_relief",
                    title="Adjust driver relief window",
                    description=(
                        "Move the planned relief to absorb the delay without creating "
                        "a service gap."
                    ),
                    projected_impact=ProjectedImpact(
                        wait_minutes_saved=4,
                        bunching_events_avoided=0,
                        delay_reduction_min=3,
                    ),
                    confidence="Medium",
                )
            )

        recommendations.append(
            Recommendation(
                id="rec-notify-controller",
                vehicle_id=vehicle.vehicle_id,
                action_type="notify_controller",
                title="Notify controller with drafted intervention",
                description="Prepare a concise controller message with the risk and recommended action.",
                projected_impact=ProjectedImpact(
                    wait_minutes_saved=0,
                    bunching_events_avoided=0,
                    delay_reduction_min=0,
                ),
                confidence="High",
            )
        )

        return recommendations
