"use client";

import { startTransition, useEffect, useMemo, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { MapboxOverlay } from "@deck.gl/mapbox";
import {
  IconLayer,
  PathLayer,
  ScatterplotLayer,
  TextLayer,
} from "@deck.gl/layers";
import {
  fetchRouteSequence,
  fetchRouteStops,
  type DecisionResponse,
  type RouteSequenceResponse,
  type RouteStaticStopsResponse,
  type VehiclePosition,
} from "@/lib/api";
import {
  buildRoutePath,
  buildRouteStops,
  snapVehiclesToPath,
  type RouteMapStop,
  type SnappedVehicle,
} from "@/lib/route-map";
import { usePulseOpsStore } from "@/stores/pulseops-store";
import { type RiskLevel } from "@/lib/colors";
import { HudOverlay } from "./HudOverlay";

const MAP_STYLE = "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";
const DEFAULT_CENTER: [number, number] = [-0.087, 51.515];

const STOP_ICON = {
  url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`
    <svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
      <rect x="29" y="24" width="6" height="30" rx="3" fill="#8B939E"/>
      <circle cx="32" cy="20" r="14" fill="#CF2B2B" stroke="#F7F2E8" stroke-width="4"/>
      <rect x="22" y="17" width="20" height="6" rx="3" fill="#F7F2E8"/>
    </svg>
  `)}`,
  width: 64,
  height: 64,
  anchorY: 54,
};

const BUS_ICON = {
  url: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(`
    <svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 96 96">
      <rect x="18" y="20" width="60" height="42" rx="10" fill="#D4A574" stroke="#F7F2E8" stroke-width="4"/>
      <rect x="24" y="26" width="48" height="16" rx="4" fill="#1D242C"/>
      <rect x="24" y="45" width="20" height="12" rx="3" fill="#1D242C"/>
      <rect x="48" y="45" width="24" height="12" rx="3" fill="#1D242C"/>
      <circle cx="32" cy="66" r="8" fill="#1D242C" stroke="#F7F2E8" stroke-width="3"/>
      <circle cx="64" cy="66" r="8" fill="#1D242C" stroke="#F7F2E8" stroke-width="3"/>
    </svg>
  `)}`,
  width: 96,
  height: 96,
  anchorY: 52,
};

const RISK_COLORS: Record<RiskLevel, [number, number, number, number]> = {
  green: [50, 164, 103, 255],
  amber: [236, 154, 60, 255],
  red: [231, 106, 110, 255],
};

type RoutePathData = {
  path: [number, number][];
};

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

function getDecisionRiskLevel(decision: DecisionResponse | null): RiskLevel {
  const risk = decision?.prediction.risk_level;
  return risk === "green" || risk === "amber" || risk === "red" ? risk : "amber";
}

function toBounds(points: Array<[number, number]>) {
  const bounds = new maplibregl.LngLatBounds();

  for (const point of points) {
    bounds.extend(point);
  }

  return bounds;
}

export function OperationsMap3D() {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const hasFittedRef = useRef(false);

  const decision = usePulseOpsStore((s) => s.decision);
  const routeVehicles = usePulseOpsStore((s) => s.routeVehicles);
  const selectedRoute = usePulseOpsStore((s) => s.selectedRoute);

  const [mapReady, setMapReady] = useState(false);
  const [routeSequence, setRouteSequence] = useState<RouteSequenceResponse | null>(
    null
  );
  const [routeStaticStops, setRouteStaticStops] =
    useState<RouteStaticStopsResponse | null>(null);
  const [routeLoading, setRouteLoading] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);

  const routeStops = useMemo(
    () => buildRouteStops(routeSequence, routeStaticStops),
    [routeSequence, routeStaticStops]
  );
  const routePath = useMemo(() => buildRoutePath(routeStops), [routeStops]);
  const snappedVehicles = useMemo<SnappedVehicle[]>(() => {
    if (routePath.length > 1) {
      return snapVehiclesToPath(routeVehicles, routePath);
    }

    return routeVehicles.map((vehicle) => ({
      ...vehicle,
      snappedPosition: [vehicle.lon, vehicle.lat],
      routeBearing: 0,
    }));
  }, [routeVehicles, routePath]);

  const selectedVehicle = useMemo(() => {
    return (
      snappedVehicles.find(
        (vehicle) => vehicle.vehicleId === decision?.vehicle.vehicle_id
      ) ?? null
    );
  }, [decision?.vehicle.vehicle_id, snappedVehicles]);

  const fallbackDecisionPosition = useMemo(() => {
    if (!decision || !hasCoordinates(decision.vehicle)) {
      return null;
    }

    const base: VehiclePosition = {
      vehicleId: decision.vehicle.vehicle_id,
      tripId: null,
      routeId: decision.vehicle.route,
      destination: null,
      nextStopName: decision.vehicle.next_trip_start ?? null,
      etaSeconds: null,
      lat: decision.vehicle.lat,
      lon: decision.vehicle.lng,
      positionSource: "decision",
      timestamp: null,
    };

    return routePath.length > 1
      ? snapVehiclesToPath([base], routePath)[0]
      : {
          ...base,
          snappedPosition: [base.lon, base.lat] as [number, number],
          routeBearing: 0,
        };
  }, [decision, routePath]);

  const riskLevel = getDecisionRiskLevel(decision);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: MAP_STYLE,
      center: DEFAULT_CENTER,
      zoom: 12.5,
      pitch: 50,
      bearing: -8,
      maxPitch: 70,
      pixelRatio: Math.min(window.devicePixelRatio, 2),
    });

    map.on("style.load", () => {
      const layers = map.getStyle().layers;
      const labelLayer = layers?.find((layer) => layer.type === "symbol");
      const beforeId = labelLayer?.id;

      map.addLayer(
        {
          id: "3d-buildings",
          source: "carto",
          "source-layer": "building",
          type: "fill-extrusion",
          minzoom: 13,
          paint: {
            "fill-extrusion-color": "#171B20",
            "fill-extrusion-height": [
              "interpolate",
              ["linear"],
              ["zoom"],
              13,
              0,
              13.5,
              ["get", "render_height"],
            ],
            "fill-extrusion-base": [
              "interpolate",
              ["linear"],
              ["zoom"],
              13,
              0,
              13.5,
              ["get", "render_min_height"],
            ],
            "fill-extrusion-opacity": 0.58,
          },
        },
        beforeId
      );

      const overlay = new MapboxOverlay({
        interleaved: false,
        layers: [],
      });

      map.addControl(overlay as unknown as maplibregl.IControl);
      overlayRef.current = overlay;
      setMapReady(true);
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      overlayRef.current = null;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    startTransition(() => {
      setRouteLoading(true);
      setRouteError(null);
    });

    Promise.all([fetchRouteSequence(selectedRoute), fetchRouteStops(selectedRoute)])
      .then(([sequence, stops]) => {
        if (!cancelled) {
          setRouteSequence(sequence);
          setRouteStaticStops(stops);
          hasFittedRef.current = false;
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setRouteSequence(null);
          setRouteStaticStops(null);
          setRouteError(
            error instanceof Error
              ? error.message
              : "Failed to fetch route geometry"
          );
        }
      })
      .finally(() => {
        if (!cancelled) {
          setRouteLoading(false);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [selectedRoute]);

  useEffect(() => {
    if (!mapReady || !mapRef.current || hasFittedRef.current || routePath.length < 2) {
      return;
    }

    mapRef.current.fitBounds(toBounds(routePath), {
      padding: { top: 120, right: 80, bottom: 120, left: 80 },
      duration: 1400,
      pitch: 48,
      bearing: -8,
      maxZoom: 14.8,
    });
    hasFittedRef.current = true;
  }, [mapReady, routePath]);

  const layers = useMemo(() => {
    const builtLayers = [];

    if (routePath.length > 1) {
      builtLayers.push(
        new PathLayer<RoutePathData>({
          id: "route-path-outline",
          data: [{ path: routePath }],
          getPath: (item) => item.path,
          getColor: [16, 21, 28, 240],
          getWidth: 11,
          widthUnits: "pixels",
          rounded: true,
        }),
        new PathLayer<RoutePathData>({
          id: "route-path-core",
          data: [{ path: routePath }],
          getPath: (item) => item.path,
          getColor: [212, 165, 116, 230],
          getWidth: 5,
          widthUnits: "pixels",
          rounded: true,
        })
      );
    }

    if (routeStops.length > 0) {
      builtLayers.push(
        new IconLayer<RouteMapStop>({
          id: "route-stops",
          data: routeStops,
          pickable: true,
          getPosition: (stop) => stop.position,
          getIcon: () => STOP_ICON,
          getSize: 18,
          sizeUnits: "pixels",
          sizeMinPixels: 18,
          sizeMaxPixels: 20,
        }),
        new TextLayer<RouteMapStop>({
          id: "route-stop-labels",
          data: routeStops,
          getPosition: (stop) => stop.position,
          getText: (stop) => stop.name,
          getSize: 11,
          getColor: [231, 235, 239, 220],
          getBackgroundColor: [18, 22, 27, 150],
          background: true,
          getTextAnchor: "start",
          getAlignmentBaseline: "center",
          getPixelOffset: [14, 0],
          fontFamily: "Geist Mono, monospace",
          sizeUnits: "pixels",
        })
      );
    }

    if (selectedVehicle ?? fallbackDecisionPosition) {
      const focus = selectedVehicle ?? fallbackDecisionPosition;

      if (focus) {
        builtLayers.push(
          new ScatterplotLayer<SnappedVehicle>({
            id: "selected-bus-highlight",
            data: [focus],
            getPosition: (vehicle) => vehicle.snappedPosition,
            getRadius: 38,
            radiusUnits: "pixels",
            getFillColor: [...RISK_COLORS[riskLevel].slice(0, 3), 56] as [
              number,
              number,
              number,
              number
            ],
          })
        );
      }
    }

    if (snappedVehicles.length > 0) {
      builtLayers.push(
        new IconLayer<SnappedVehicle>({
          id: "route-buses",
          data: snappedVehicles,
          pickable: true,
          getPosition: (vehicle) => vehicle.snappedPosition,
          getIcon: () => BUS_ICON,
          getAngle: (vehicle) => vehicle.routeBearing,
          getSize: (vehicle) =>
            vehicle.vehicleId === decision?.vehicle.vehicle_id ? 30 : 24,
          sizeUnits: "pixels",
          sizeMinPixels: 22,
          sizeMaxPixels: 30,
        }),
        new TextLayer<SnappedVehicle>({
          id: "route-bus-labels",
          data: snappedVehicles,
          getPosition: (vehicle) => vehicle.snappedPosition,
          getText: (vehicle) => vehicle.vehicleId,
          getSize: 10,
          getColor: [244, 247, 250, 235],
          getBackgroundColor: [18, 22, 27, 160],
          background: true,
          getPixelOffset: [0, 18],
          getTextAnchor: "middle",
          fontFamily: "Geist Mono, monospace",
          sizeUnits: "pixels",
        })
      );
    }

    return builtLayers;
  }, [
    decision?.vehicle.vehicle_id,
    fallbackDecisionPosition,
    riskLevel,
    routePath,
    routeStops,
    selectedVehicle,
    snappedVehicles,
  ]);

  useEffect(() => {
    if (!overlayRef.current) return;
    overlayRef.current.setProps({ layers });
  }, [layers]);

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#0E1116]">
      <div ref={containerRef} className="h-full w-full" />

      <HudOverlay
        decision={decision}
        selectedRoute={selectedRoute}
        routeError={routeError}
        routeLoading={routeLoading}
        stopCount={routeStops.length}
        vehicleCount={snappedVehicles.length}
      />

      <div
        className="pointer-events-none absolute inset-0 z-10"
        style={{
          background:
            "radial-gradient(circle at top, rgba(212,165,116,0.05), transparent 42%), radial-gradient(circle at bottom, rgba(14,17,22,0), rgba(14,17,22,0.72) 100%)",
        }}
      />
    </div>
  );
}
