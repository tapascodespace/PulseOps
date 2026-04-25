import test from "node:test";
import assert from "node:assert/strict";
import { mapWeatherCondition, summarizeVehicleSnapshots } from "./route-decision";
import type { LocationWeather } from "./open-meteo";

function createWeather(overrides: Partial<LocationWeather["current"]> = {}): LocationWeather {
    return {
        locationId: "25",
        provider: "open-meteo",
        current: {
            time: "2026-04-25T10:00:00Z",
            temperature_2m: 12,
            precipitation: 0,
            rain: 0,
            weather_code: 1,
            wind_speed_10m: 8,
            wind_gusts_10m: 12,
            visibility: 10000,
            ...overrides,
        },
        hourlyPreview: [],
    };
}

test("mapWeatherCondition maps heavy rain thresholds", () => {
    assert.equal(
        mapWeatherCondition(createWeather({ rain: 5, precipitation: 5, weather_code: 65 })),
        "heavy_rain",
    );
    assert.equal(
        mapWeatherCondition(createWeather({ rain: 1.2, precipitation: 1.2, weather_code: 61 })),
        "rain",
    );
    assert.equal(mapWeatherCondition(createWeather()), "clear");
});

test("summarizeVehicleSnapshots detects slippage and dwell spike", () => {
    const summary = summarizeVehicleSnapshots([
        {
            vehicleId: "bus-1",
            capturedAt: "2026-04-25T10:00:00.000Z",
            stopName: "Stratford",
            timeToStationSec: 240,
        },
        {
            vehicleId: "bus-1",
            capturedAt: "2026-04-25T10:03:00.000Z",
            stopName: "Stratford",
            timeToStationSec: 180,
        },
    ]);

    assert.equal(summary.currentDelayMin, 2);
    assert.equal(summary.dwellSpike, true);
});
