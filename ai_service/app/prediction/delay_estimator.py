from app.models.route_context import RouteContext
from app.models.vehicle import Vehicle


def estimate_next_trip_delay(vehicle: Vehicle, route_context: RouteContext) -> int:
    raw_delay = (
        vehicle.current_delay_min
        + route_context.congestion_delay_min
        + (2 if vehicle.dwell_spike else 0)
        - vehicle.recovery_margin_min
    )

    if route_context.cctv_signal:
        signal = route_context.cctv_signal

        if signal.queue_growth_score >= 0.8:
            raw_delay += 2
        elif signal.queue_growth_score >= 0.5:
            raw_delay += 1

        if signal.junction_blockage_risk >= 0.7:
            raw_delay += 1

        if signal.bus_lane_obstruction_probability >= 0.7:
            raw_delay += 2

    return max(0, round(raw_delay))
