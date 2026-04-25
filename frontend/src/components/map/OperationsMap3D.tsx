"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { ScatterplotLayer, ArcLayer, ColumnLayer } from "@deck.gl/layers";
import { TripsLayer } from "@deck.gl/geo-layers";
import { HeatmapLayer } from "@deck.gl/aggregation-layers";
import type { VehiclePosition } from "@/lib/api";
import { usePulseOpsStore } from "@/stores/pulseops-store";
import { type RiskLevel } from "@/lib/colors";
import {
  ALL_STOPS,
  BUS_TRIPS,
  ROUTE_ARCS,
  ALL_DELAY_HOTSPOTS,
  FLYTHROUGH_WAYPOINTS,
  TRIP_LOOP_LENGTH,
  VIZ_MODE_ORDER,
  type VisualizationMode,
  type BusStop,
  type BusTrip,
  type RouteArc,
  type DelayHotspot,
} from "@/lib/map-data";
import { HudOverlay } from "./HudOverlay";
import { BusHologram } from "./BusHologram";

const MAP_STYLE = "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

// Warm palette for map layers
const WARM_RISK_MAP: Record<string, [number, number, number]> = {
  green: [50, 164, 103],
  amber: [212, 165, 116],
  red: [231, 106, 110],
};

const GOLD: [number, number, number] = [212, 165, 116];
const GOLD_DIM: [number, number, number] = [160, 120, 80];

const MODE_CYCLE_INTERVAL = 10_000;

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

export function OperationsMap3D() {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const animFrameRef = useRef<number>(0);
  const startTimeRef = useRef<number>(0);

  const decision = usePulseOpsStore((s) => s.decision);
  const routeVehicles = usePulseOpsStore((s) => s.routeVehicles);
  const [mapReady, setMapReady] = useState(false);
  const [currentMode, setCurrentMode] = useState<VisualizationMode>("network");
  const [tripTime, setTripTime] = useState(0);
  const [flythroughDone, setFlythroughDone] = useState(false);
  const modeIndexRef = useRef(0);

  // Initialize map
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: MAP_STYLE,
      center: FLYTHROUGH_WAYPOINTS[0].center,
      zoom: FLYTHROUGH_WAYPOINTS[0].zoom,
      pitch: FLYTHROUGH_WAYPOINTS[0].pitch,
      bearing: FLYTHROUGH_WAYPOINTS[0].bearing,
      maxPitch: 70,
      pixelRatio: Math.min(window.devicePixelRatio, 2),
    });

    map.on("style.load", () => {
      // 3D building extrusions — warm subtle tint
      const layers = map.getStyle().layers;
      const labelLayer = layers?.find((l) => l.type === "symbol");
      const beforeId = labelLayer?.id;

      map.addLayer(
        {
          id: "3d-buildings",
          source: "carto",
          "source-layer": "building",
          type: "fill-extrusion",
          minzoom: 13,
          paint: {
            "fill-extrusion-color": "#1E1C18",
            "fill-extrusion-height": [
              "interpolate", ["linear"], ["zoom"],
              13, 0,
              13.5, ["get", "render_height"],
            ],
            "fill-extrusion-base": [
              "interpolate", ["linear"], ["zoom"],
              13, 0,
              13.5, ["get", "render_min_height"],
            ],
            "fill-extrusion-opacity": 0.5,
          },
        },
        beforeId,
      );

      // Initialize deck.gl overlay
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

  // Camera flythrough on load
  useEffect(() => {
    if (!mapReady || !mapRef.current || flythroughDone) return;

    const map = mapRef.current;
    let waypointIdx = 1;

    function flyNext() {
      if (waypointIdx >= FLYTHROUGH_WAYPOINTS.length) {
        setFlythroughDone(true);
        return;
      }
      const wp = FLYTHROUGH_WAYPOINTS[waypointIdx];
      map.flyTo({
        center: wp.center,
        zoom: wp.zoom,
        pitch: wp.pitch,
        bearing: wp.bearing,
        duration: wp.duration,
        essential: true,
      });
      map.once("moveend", () => {
        waypointIdx++;
        flyNext();
      });
    }

    const timeout = setTimeout(flyNext, 500);
    return () => clearTimeout(timeout);
  }, [mapReady, flythroughDone]);

  // Trip animation loop
  useEffect(() => {
    if (!mapReady) return;
    startTimeRef.current = Date.now();

    function animate() {
      const elapsed = (Date.now() - startTimeRef.current) / 1000;
      setTripTime(elapsed % TRIP_LOOP_LENGTH);
      animFrameRef.current = requestAnimationFrame(animate);
    }

    animFrameRef.current = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(animFrameRef.current);
  }, [mapReady]);

  // Mode cycling
  useEffect(() => {
    if (!flythroughDone) return;

    const interval = setInterval(() => {
      modeIndexRef.current = (modeIndexRef.current + 1) % VIZ_MODE_ORDER.length;
      setCurrentMode(VIZ_MODE_ORDER[modeIndexRef.current]);
    }, MODE_CYCLE_INTERVAL);

    return () => clearInterval(interval);
  }, [flythroughDone]);

  // Build deck.gl layers — warm palette
  const buildLayers = useCallback(() => {
    const isActive = (mode: VisualizationMode) =>
      currentMode === mode || currentMode === "combined";
    const opacity = (mode: VisualizationMode) =>
      currentMode === "combined" ? 0.5 : currentMode === mode ? 1 : 0;

    const layers = [];

    // Glowing stop nodes — warm gold/amber
    if (isActive("network") || isActive("routes")) {
      layers.push(
        new ScatterplotLayer<BusStop>({
          id: "stop-glow",
          data: ALL_STOPS,
          getPosition: (d) => d.position,
          getRadius: (d) => 80 + d.delayMin * 30,
          getFillColor: (d) => [...WARM_RISK_MAP[d.risk], 40] as [number, number, number, number],
          radiusMinPixels: 6,
          radiusMaxPixels: 40,
          opacity: opacity("network") * 0.6,
          transitions: { opacity: 800 },
        }),
        new ScatterplotLayer<BusStop>({
          id: "stop-core",
          data: ALL_STOPS,
          getPosition: (d) => d.position,
          getRadius: 40,
          getFillColor: (d) => [...WARM_RISK_MAP[d.risk], 200] as [number, number, number, number],
          radiusMinPixels: 3,
          radiusMaxPixels: 12,
          opacity: opacity("network"),
          transitions: { opacity: 800 },
        }),
      );
    }

    // Route arc connections — warm gold gradient
    if (isActive("network")) {
      layers.push(
        new ArcLayer<RouteArc>({
          id: "route-arcs",
          data: ROUTE_ARCS,
          getSourcePosition: (d) => d.from,
          getTargetPosition: (d) => d.to,
          getSourceColor: (d) => {
            const i = Math.min(d.intensity, 1);
            return [
              Math.round(GOLD_DIM[0] + (231 - GOLD_DIM[0]) * i),
              Math.round(GOLD_DIM[1] + (106 - GOLD_DIM[1]) * i),
              Math.round(GOLD_DIM[2] + (110 - GOLD_DIM[2]) * i),
              120,
            ] as [number, number, number, number];
          },
          getTargetColor: (d) => {
            const i = Math.min(d.intensity, 1);
            return [
              Math.round(GOLD_DIM[0] + (231 - GOLD_DIM[0]) * i),
              Math.round(GOLD_DIM[1] + (106 - GOLD_DIM[1]) * i),
              Math.round(GOLD_DIM[2] + (110 - GOLD_DIM[2]) * i),
              120,
            ] as [number, number, number, number];
          },
          getWidth: 1.5,
          getHeight: 0.3,
          opacity: opacity("network"),
          transitions: { opacity: 800 },
        }),
      );
    }

    // Animated trip paths — warm white/gold trails
    if (isActive("routes")) {
      layers.push(
        new TripsLayer<BusTrip>({
          id: "bus-trips",
          data: BUS_TRIPS,
          getPath: (d) => d.path,
          getTimestamps: (d) => d.path.map((p) => p[2]),
          getColor: (d) => d.color,
          widthMinPixels: 2,
          trailLength: 200,
          currentTime: tripTime,
          opacity: opacity("routes"),
          transitions: { opacity: 800 },
        }),
      );
    }

    // Delay heatmap — warm amber/red tones
    if (isActive("heatmap")) {
      layers.push(
        new HeatmapLayer<DelayHotspot>({
          id: "delay-heatmap",
          data: ALL_DELAY_HOTSPOTS,
          getPosition: (d) => d.position,
          getWeight: (d) => d.weight,
          radiusPixels: 60,
          intensity: 1.0,
          threshold: 0.1,
          colorRange: [
            [160, 120, 80, 40],
            [180, 140, 90, 80],
            [212, 165, 116, 120],
            [212, 165, 116, 160],
            [231, 140, 100, 200],
            [231, 106, 110, 240],
          ],
          opacity: opacity("heatmap") * 0.65,
          transitions: { opacity: 800 },
        }),
      );
    }

    // 3D delay columns — warm palette
    if (isActive("columns")) {
      layers.push(
        new ColumnLayer<BusStop>({
          id: "delay-columns",
          data: ALL_STOPS,
          diskResolution: 12,
          radius: 50,
          extruded: true,
          elevationScale: 80,
          getPosition: (d) => d.position,
          getElevation: (d) => d.delayMin * 100,
          getFillColor: (d) => [...WARM_RISK_MAP[d.risk], 160] as [number, number, number, number],
          opacity: opacity("columns"),
          transitions: { opacity: 800, getElevation: 1000 },
        }),
      );
    }

    // Live route vehicles
    if (routeVehicles.length > 0) {
      layers.push(
        new ScatterplotLayer<VehiclePosition>({
          id: "route-vehicles-glow",
          data: routeVehicles,
          getPosition: (d) => [d.lon, d.lat],
          getRadius: (d) =>
            decision?.vehicle.vehicle_id === d.vehicleId ? 140 : 70,
          getFillColor: (d) =>
            decision?.vehicle.vehicle_id === d.vehicleId
              ? [...GOLD, 42]
              : [...GOLD_DIM, 28],
          radiusMinPixels: 10,
          radiusMaxPixels: 34,
          opacity: 0.8,
          pickable: true,
        }),
        new ScatterplotLayer<VehiclePosition>({
          id: "route-vehicles",
          data: routeVehicles,
          getPosition: (d) => [d.lon, d.lat],
          getRadius: (d) =>
            decision?.vehicle.vehicle_id === d.vehicleId ? 44 : 22,
          getFillColor: (d) =>
            decision?.vehicle.vehicle_id === d.vehicleId
              ? [...GOLD, 235]
              : [196, 176, 142, 185],
          radiusMinPixels: 4,
          radiusMaxPixels: 12,
          stroked: true,
          getLineColor: [30, 28, 24, 220],
          getLineWidth: 1.5,
          lineWidthMinPixels: 1,
          pickable: true,
        })
      );
    }

    // Primary decision vehicle fallback marker
    if (decision && hasCoordinates(decision.vehicle)) {
      const level = decision.prediction.risk_level as RiskLevel;
      const color = WARM_RISK_MAP[level] || WARM_RISK_MAP.amber;
      const primaryVehiclePresent = routeVehicles.some(
        (vehicle) => vehicle.vehicleId === decision.vehicle.vehicle_id
      );

      if (!primaryVehiclePresent) {
        layers.push(
          new ScatterplotLayer({
            id: "primary-bus-glow",
            data: [{ position: [decision.vehicle.lng, decision.vehicle.lat] }],
            getPosition: (d) => d.position as [number, number],
            getRadius: 180,
            getFillColor: [...color, 50] as [number, number, number, number],
            radiusMinPixels: 18,
            radiusMaxPixels: 50,
          }),
          new ScatterplotLayer({
            id: "primary-bus",
            data: [{ position: [decision.vehicle.lng, decision.vehicle.lat] }],
            getPosition: (d) => d.position as [number, number],
            getRadius: 50,
            getFillColor: [...GOLD, 230] as [number, number, number, number],
            radiusMinPixels: 5,
            radiusMaxPixels: 15,
            stroked: true,
            getLineColor: [30, 28, 24, 255],
            getLineWidth: 2,
            lineWidthMinPixels: 1,
          })
        );
      }
    }

    return layers;
  }, [currentMode, tripTime, decision, routeVehicles]);

  // Update deck.gl layers
  useEffect(() => {
    if (!overlayRef.current) return;
    overlayRef.current.setProps({ layers: buildLayers() });
  }, [buildLayers]);

  const handleModeChange = useCallback((mode: VisualizationMode) => {
    const idx = VIZ_MODE_ORDER.indexOf(mode);
    if (idx !== -1) {
      modeIndexRef.current = idx;
      setCurrentMode(mode);
    }
  }, []);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0D0E10]">
      {/* Map container — full bleed */}
      <div ref={containerRef} className="w-full h-full" />

      {/* HUD overlay */}
      <HudOverlay
        currentMode={currentMode}
        onModeChange={handleModeChange}
        decision={decision}
        flythroughDone={flythroughDone}
      />

      {/* 3D Bus hologram */}
      {flythroughDone && (
        <div className="absolute bottom-6 left-6 z-20 w-[180px] h-[180px]">
          <BusHologram
            riskLevel={decision?.prediction.risk_level as RiskLevel | undefined}
          />
        </div>
      )}

      {/* Vignette — warm tinted edges */}
      <div
        className="pointer-events-none absolute inset-0 z-10"
        style={{
          background: "radial-gradient(ellipse at center, transparent 40%, rgba(13,14,16,0.7) 100%)",
        }}
      />
    </div>
  );
}
