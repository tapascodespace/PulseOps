from app.models.cctv import CCTVSignal
from app.models.kpi import KPIState
from app.models.route_context import HistoricalContext, RouteContext
from app.models.vehicle import Vehicle


demo_vehicle_256 = Vehicle(
    vehicle_id="bus-256",
    label="Bus 256",
    route="25",
    lat=51.5413,
    lng=-0.0032,
    direction="Ilford -> Oxford Circus",
    current_delay_min=4,
    next_trip_start="09:02",
    planned_headway_min=8,
    actual_headway_min=4,
    dwell_spike=True,
    recovery_margin_min=2,
    driver_relief_risk=False,
)

demo_vehicle_258 = Vehicle(
    vehicle_id="bus-258",
    label="Bus 258",
    route="25",
    lat=51.5421,
    lng=-0.0061,
    direction="Ilford -> Oxford Circus",
    current_delay_min=0,
    next_trip_start="09:04",
    planned_headway_min=8,
    actual_headway_min=4,
    dwell_spike=False,
    recovery_margin_min=5,
    driver_relief_risk=False,
)

demo_route_context_25 = RouteContext(
    route="25",
    congestion_segment="A12 eastbound",
    recommended_hold_location="Stratford",
    congestion_delay_min=4,
    incident_active=True,
    incident_description="Congestion building near Stratford",
    weather_condition="rain",
    cctv_signal=CCTVSignal(
        camera_id="jamcam-stratford-a12-01",
        location_name="Stratford High Street / A12",
        route="25",
        nearest_stop="Stratford",
        nearest_segment="A12 eastbound",
        queue_growth_score=0.82,
        junction_blockage_risk=0.74,
        bus_lane_obstruction_probability=0.66,
        confidence="High",
        source="mock",
    ),
)

demo_historical_context_25 = HistoricalContext(
    analogue_count=214,
    average_delay_for_similar_pattern_min=8,
    baseline_dwell_min=1.2,
    baseline_headway_min=8,
)

demo_kpis = KPIState(
    delays_prevented=17,
    passenger_wait_minutes_saved=43,
    bunching_events_avoided=8,
    on_time_departure_pct=94.2,
    baseline_on_time_departure_pct=82.1,
)

synthetic_vehicles = [
    demo_vehicle_256,
    demo_vehicle_258,
    Vehicle(
        vehicle_id="bus-301",
        label="Bus 301",
        route="38",
        direction="Hackney Central -> Victoria",
        current_delay_min=1,
        planned_headway_min=10,
        actual_headway_min=10,
        dwell_spike=False,
        recovery_margin_min=8,
    ),
    Vehicle(
        vehicle_id="bus-412",
        label="Bus 412",
        route="73",
        direction="Stoke Newington -> Oxford Circus",
        current_delay_min=6,
        planned_headway_min=9,
        actual_headway_min=7,
        dwell_spike=True,
        recovery_margin_min=2,
        driver_relief_risk=True,
    ),
    Vehicle(
        vehicle_id="bus-119",
        label="Bus 119",
        route="149",
        direction="Edmonton Green -> London Bridge",
        current_delay_min=2,
        planned_headway_min=12,
        actual_headway_min=11,
        dwell_spike=False,
        recovery_margin_min=6,
    ),
]
