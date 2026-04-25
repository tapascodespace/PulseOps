"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { usePulseOpsStore } from "@/stores/pulseops-store";
import { riskColors, type RiskLevel } from "@/lib/colors";

const LONDON_CENTER: [number, number] = [-0.1276, 51.5074];
const MAP_STYLE = "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

function hasCoordinates(
  vehicle: { lat: number | null; lng: number | null } | null | undefined
): vehicle is { lat: number; lng: number } {
  return Boolean(
    vehicle &&
      typeof vehicle.lat === "number" &&
      Number.isFinite(vehicle.lat) &&
      typeof vehicle.lng === "number" &&
      Number.isFinite(vehicle.lng)
  );
}

export function OperationsMap() {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const decision = usePulseOpsStore((s) => s.decision);
  const [mapReady, setMapReady] = useState(false);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: MAP_STYLE,
      center: LONDON_CENTER,
      zoom: 13,
      pitch: 45,
      bearing: -15,
    });

    map.on("load", () => {
      setMapReady(true);
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!mapReady || !mapRef.current || !decision || !hasCoordinates(decision.vehicle)) {
      return;
    }

    const map = mapRef.current;
    const vehicle = decision.vehicle;
    const level = decision.prediction.risk_level as RiskLevel;
    const colors = riskColors[level];

    const sourceId = "bus-source";
    const layerId = "bus-layer";
    const pulseLayerId = "bus-pulse-layer";

    if (map.getSource(sourceId)) {
      (map.getSource(sourceId) as maplibregl.GeoJSONSource).setData({
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            geometry: {
              type: "Point",
              coordinates: [vehicle.lng, vehicle.lat],
            },
            properties: {
              id: vehicle.vehicle_id,
              label: vehicle.label,
              riskLevel: level,
            },
          },
        ],
      });
      return;
    }

    map.addSource(sourceId, {
      type: "geojson",
      data: {
        type: "FeatureCollection",
        features: [
          {
            type: "Feature",
            geometry: {
              type: "Point",
              coordinates: [vehicle.lng, vehicle.lat],
            },
            properties: {
              id: vehicle.vehicle_id,
              label: vehicle.label,
              riskLevel: level,
            },
          },
        ],
      },
    });

    map.addLayer({
      id: pulseLayerId,
      type: "circle",
      source: sourceId,
      paint: {
        "circle-radius": 24,
        "circle-color": colors.primary,
        "circle-opacity": 0.15,
      },
    });

    map.addLayer({
      id: layerId,
      type: "circle",
      source: sourceId,
      paint: {
        "circle-radius": 8,
        "circle-color": colors.primary,
        "circle-stroke-color": "#111418",
        "circle-stroke-width": 2,
      },
    });

    map.addLayer({
      id: "bus-label-layer",
      type: "symbol",
      source: sourceId,
      layout: {
        "text-field": ["get", "label"],
        "text-font": ["Open Sans Bold"],
        "text-size": 11,
        "text-offset": [0, -2],
        "text-anchor": "bottom",
      },
      paint: {
        "text-color": "#F6F7F9",
        "text-halo-color": "#111418",
        "text-halo-width": 1.5,
      },
    });

    map.flyTo({
      center: [vehicle.lng, vehicle.lat],
      zoom: 14.5,
      pitch: 50,
      bearing: -10,
      duration: 2000,
      essential: true,
    });
  }, [mapReady, decision]);

  return (
    <div className="relative w-full h-full">
      <div ref={containerRef} className="w-full h-full" />

      {decision && (
        <div className="absolute top-4 left-4 z-10 bg-[var(--surface-1)] border border-[var(--surface-4)] p-3 max-w-[280px]" style={{ boxShadow: "0 4px 12px rgba(0,0,0,0.5)" }}>
          <p className="text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--text-tertiary)] mb-2">
            Active Monitoring
          </p>
          <div className="flex items-center gap-2 mb-1">
            <span
              className="w-2 h-2 rounded-full animate-heartbeat"
              style={{
                backgroundColor: riskColors[decision.prediction.risk_level as RiskLevel].primary,
              }}
            />
            <span className="text-[13px] font-semibold text-[var(--text-primary)]">
              Bus {decision.vehicle.label}
            </span>
            <span className="text-[11px] font-mono text-[var(--text-secondary)]">
              Route {decision.vehicle.route}
            </span>
          </div>
          <p className="text-[11px] text-[var(--text-tertiary)]">
            {decision.route_context.congestion_segment}
          </p>
        </div>
      )}

      <div className="absolute bottom-4 left-4 z-10 flex items-center gap-4 bg-[var(--surface-1)]/80 backdrop-blur border border-[var(--surface-4)] px-3 py-2">
        {(["green", "amber", "red"] as const).map((level) => (
          <div key={level} className="flex items-center gap-1.5">
            <span
              className="w-2 h-2 rounded-full"
              style={{ backgroundColor: riskColors[level].primary }}
            />
            <span className="text-[10px] uppercase tracking-[0.05em] text-[var(--text-tertiary)]">
              {level}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
