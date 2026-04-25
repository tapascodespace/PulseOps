from app.adapters.vehicle_adapter import RawVehicleInput, to_vehicle


def test_adapter_converts_running_number_and_delay_seconds():
    vehicle = to_vehicle(
        RawVehicleInput(
            running_number="412",
            route_id="73",
            next_stop_name="Stoke Newington Town Hall",
            next_stop_point_id="490013741N",
            delay_seconds=360,
            planned_headway_seconds=540,
            actual_headway_seconds=420,
            recovery_margin_seconds=120,
        )
    )

    assert vehicle.vehicle_id == "412"
    assert vehicle.label == "Bus 412"
    assert vehicle.route == "73"
    assert vehicle.next_stop_name == "Stoke Newington Town Hall"
    assert vehicle.next_stop_point_id == "490013741N"
    assert vehicle.current_delay_min == 6
    assert vehicle.planned_headway_min == 9
    assert vehicle.actual_headway_min == 7
    assert vehicle.recovery_margin_min == 2


def test_adapter_applies_safe_defaults_for_missing_optional_fields():
    vehicle = to_vehicle(RawVehicleInput(vehicle_id="bus-x", line_name="149"))

    assert vehicle.vehicle_id == "bus-x"
    assert vehicle.label == "bus-x"
    assert vehicle.route == "149"
    assert vehicle.current_delay_min == 0
    assert vehicle.planned_headway_min == 8
    assert vehicle.actual_headway_min == 8
    assert vehicle.recovery_margin_min == 4
    assert vehicle.direction == "unknown"
