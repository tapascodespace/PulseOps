import { config } from "../config";
import { fetchJson } from "./http";
import { RoadSegment } from "./road-segments";

type OpenMeteoResponse = {
    current?: {
        time?: string;
        temperature_2m?: number;
        precipitation?: number;
        rain?: number;
        weather_code?: number;
        wind_speed_10m?: number;
        wind_gusts_10m?: number;
        visibility?: number;
    };
    hourly?: {
        time?: string[];
        temperature_2m?: number[];
        precipitation?: number[];
        rain?: number[];
        weather_code?: number[];
        wind_speed_10m?: number[];
        wind_gusts_10m?: number[];
        visibility?: number[];
    };
};

export type LocationWeather = {
    locationId: string;
    provider: "open-meteo";
    current: {
        time: string | null;
        temperature_2m: number | null;
        precipitation: number | null;
        rain: number | null;
        weather_code: number | null;
        wind_speed_10m: number | null;
        wind_gusts_10m: number | null;
        visibility: number | null;
    };
    hourlyPreview: Array<{
        time: string | null;
        temperature_2m: number | null;
        precipitation: number | null;
        rain: number | null;
        weather_code: number | null;
        wind_speed_10m: number | null;
        wind_gusts_10m: number | null;
        visibility: number | null;
    }>;
};

function roundNumber(value: number | undefined): number | null {
    return typeof value === "number" ? Number(value.toFixed(2)) : null;
}

export const openMeteoClient = {
    configured(): boolean {
        return true;
    },

    async getWeatherForLocation(options: {
        locationId: string;
        lat: number;
        lon: number;
        timezone?: string;
    }): Promise<LocationWeather> {
        const response = await fetchJson<OpenMeteoResponse>({
            baseUrl: config.openMeteoBaseUrl,
            path: "/v1/forecast",
            query: {
                latitude: options.lat,
                longitude: options.lon,
                current: [
                    "temperature_2m",
                    "precipitation",
                    "rain",
                    "weather_code",
                    "wind_speed_10m",
                    "wind_gusts_10m",
                    "visibility",
                ],
                hourly: [
                    "temperature_2m",
                    "precipitation",
                    "rain",
                    "weather_code",
                    "wind_speed_10m",
                    "wind_gusts_10m",
                    "visibility",
                ],
                forecast_hours: 6,
                timezone: options.timezone ?? "auto",
            },
            providerName: "Open-Meteo",
        });

        const times = response.hourly?.time ?? [];
        const temperatures = response.hourly?.temperature_2m ?? [];
        const precipitation = response.hourly?.precipitation ?? [];
        const rain = response.hourly?.rain ?? [];
        const weatherCodes = response.hourly?.weather_code ?? [];
        const windSpeeds = response.hourly?.wind_speed_10m ?? [];
        const windGusts = response.hourly?.wind_gusts_10m ?? [];
        const visibility = response.hourly?.visibility ?? [];

        return {
            locationId: options.locationId,
            provider: "open-meteo",
            current: {
                time: response.current?.time ?? null,
                temperature_2m: roundNumber(response.current?.temperature_2m),
                precipitation: roundNumber(response.current?.precipitation),
                rain: roundNumber(response.current?.rain),
                weather_code:
                    typeof response.current?.weather_code === "number"
                        ? response.current.weather_code
                        : null,
                wind_speed_10m: roundNumber(response.current?.wind_speed_10m),
                wind_gusts_10m: roundNumber(response.current?.wind_gusts_10m),
                visibility: roundNumber(response.current?.visibility),
            },
            hourlyPreview: times.map((time, index) => ({
                time,
                temperature_2m: roundNumber(temperatures[index]),
                precipitation: roundNumber(precipitation[index]),
                rain: roundNumber(rain[index]),
                weather_code:
                    typeof weatherCodes[index] === "number"
                        ? weatherCodes[index]
                        : null,
                wind_speed_10m: roundNumber(windSpeeds[index]),
                wind_gusts_10m: roundNumber(windGusts[index]),
                visibility: roundNumber(visibility[index]),
            })),
        };
    },

    async getSegmentWeather(segment: RoadSegment): Promise<LocationWeather> {
        return this.getWeatherForLocation({
            locationId: segment.segmentId,
            lat: segment.weatherLat,
            lon: segment.weatherLon,
        });
    },
};
