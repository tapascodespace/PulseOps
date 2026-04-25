/**
 * Simulated London bus network data for 3D visualization.
 * Route 25 (Oxford Circus → Ilford) is primary; neighboring routes provide visual density.
 */

export type BusStop = {
  id: string;
  name: string;
  position: [number, number]; // [lng, lat]
  delayMin: number;
  passengerLoad: number; // 0–100
  risk: "green" | "amber" | "red";
};

export type BusTrip = {
  id: string;
  route: string;
  path: [number, number, number][]; // [lng, lat, timestamp]
  color: [number, number, number, number];
};

export type RouteArc = {
  from: [number, number];
  to: [number, number];
  routeId: string;
  intensity: number; // 0–1
};

export type DelayHotspot = {
  position: [number, number];
  weight: number;
};

// ── Route 25 stops ──────────────────────────────────────────────────────────

export const ROUTE_25_STOPS: BusStop[] = [
  { id: "s01", name: "Oxford Circus", position: [-0.1410, 51.5152], delayMin: 3.2, passengerLoad: 85, risk: "amber" },
  { id: "s02", name: "Holborn", position: [-0.1195, 51.5175], delayMin: 1.5, passengerLoad: 62, risk: "green" },
  { id: "s03", name: "Bank", position: [-0.0886, 51.5134], delayMin: 5.1, passengerLoad: 91, risk: "red" },
  { id: "s04", name: "Aldgate", position: [-0.0755, 51.5139], delayMin: 4.3, passengerLoad: 78, risk: "red" },
  { id: "s05", name: "Whitechapel", position: [-0.0618, 51.5164], delayMin: 6.0, passengerLoad: 88, risk: "red" },
  { id: "s06", name: "Mile End", position: [-0.0332, 51.5249], delayMin: 2.1, passengerLoad: 55, risk: "green" },
  { id: "s07", name: "Bow Church", position: [-0.0148, 51.5290], delayMin: 3.8, passengerLoad: 70, risk: "amber" },
  { id: "s08", name: "Stratford", position: [-0.0024, 51.5413], delayMin: 4.5, passengerLoad: 82, risk: "amber" },
  { id: "s09", name: "Forest Gate", position: [0.0344, 51.5497], delayMin: 1.8, passengerLoad: 45, risk: "green" },
  { id: "s10", name: "Manor Park", position: [0.0520, 51.5530], delayMin: 2.0, passengerLoad: 40, risk: "green" },
  { id: "s11", name: "Ilford", position: [0.0736, 51.5594], delayMin: 1.2, passengerLoad: 35, risk: "green" },
];

// ── Neighboring route stops ──────────────────────────────────────────────────

const ROUTE_8_STOPS: BusStop[] = [
  { id: "r8_01", name: "Tottenham Court Rd", position: [-0.1307, 51.5165], delayMin: 2.5, passengerLoad: 70, risk: "amber" },
  { id: "r8_02", name: "New Oxford St", position: [-0.1255, 51.5170], delayMin: 1.8, passengerLoad: 58, risk: "green" },
  { id: "r8_03", name: "Shoreditch", position: [-0.0765, 51.5235], delayMin: 3.2, passengerLoad: 75, risk: "amber" },
  { id: "r8_04", name: "Bethnal Green", position: [-0.0548, 51.5270], delayMin: 2.0, passengerLoad: 50, risk: "green" },
  { id: "r8_05", name: "Bow Road", position: [-0.0200, 51.5275], delayMin: 4.0, passengerLoad: 65, risk: "amber" },
];

const ROUTE_15_STOPS: BusStop[] = [
  { id: "r15_01", name: "Trafalgar Square", position: [-0.1280, 51.5080], delayMin: 3.0, passengerLoad: 80, risk: "amber" },
  { id: "r15_02", name: "Strand", position: [-0.1155, 51.5110], delayMin: 2.2, passengerLoad: 65, risk: "green" },
  { id: "r15_03", name: "Fleet Street", position: [-0.1035, 51.5140], delayMin: 1.5, passengerLoad: 52, risk: "green" },
  { id: "r15_04", name: "Cannon Street", position: [-0.0905, 51.5115], delayMin: 4.8, passengerLoad: 85, risk: "red" },
  { id: "r15_05", name: "Tower Hill", position: [-0.0765, 51.5098], delayMin: 5.5, passengerLoad: 90, risk: "red" },
  { id: "r15_06", name: "Limehouse", position: [-0.0398, 51.5123], delayMin: 2.8, passengerLoad: 60, risk: "amber" },
  { id: "r15_07", name: "Poplar", position: [-0.0178, 51.5080], delayMin: 1.8, passengerLoad: 45, risk: "green" },
  { id: "r15_08", name: "Blackwall", position: [0.0042, 51.5082], delayMin: 1.5, passengerLoad: 38, risk: "green" },
];

const ROUTE_205_STOPS: BusStop[] = [
  { id: "r205_01", name: "Paddington", position: [-0.1755, 51.5155], delayMin: 2.0, passengerLoad: 55, risk: "green" },
  { id: "r205_02", name: "Marylebone", position: [-0.1560, 51.5210], delayMin: 1.8, passengerLoad: 48, risk: "green" },
  { id: "r205_03", name: "Euston", position: [-0.1340, 51.5280], delayMin: 3.5, passengerLoad: 78, risk: "amber" },
  { id: "r205_04", name: "Kings Cross", position: [-0.1245, 51.5305], delayMin: 4.2, passengerLoad: 82, risk: "amber" },
  { id: "r205_05", name: "Angel", position: [-0.1060, 51.5340], delayMin: 2.5, passengerLoad: 60, risk: "green" },
  { id: "r205_06", name: "Old Street", position: [-0.0875, 51.5265], delayMin: 3.0, passengerLoad: 65, risk: "amber" },
];

export const ALL_STOPS: BusStop[] = [
  ...ROUTE_25_STOPS,
  ...ROUTE_8_STOPS,
  ...ROUTE_15_STOPS,
  ...ROUTE_205_STOPS,
];

// ── Trip paths (animated vehicle movement) ──────────────────────────────────

function interpolatePath(
  stops: BusStop[],
  startTime: number,
  segmentDuration: number,
): [number, number, number][] {
  const path: [number, number, number][] = [];
  for (let i = 0; i < stops.length; i++) {
    const [lng, lat] = stops[i].position;
    path.push([lng, lat, startTime + i * segmentDuration]);
    if (i < stops.length - 1) {
      const [lng2, lat2] = stops[i + 1].position;
      const midLng = (lng + lng2) / 2 + (Math.random() - 0.5) * 0.002;
      const midLat = (lat + lat2) / 2 + (Math.random() - 0.5) * 0.001;
      path.push([midLng, midLat, startTime + i * segmentDuration + segmentDuration * 0.5]);
    }
  }
  return path;
}

const WARM_WHITE: [number, number, number, number] = [232, 201, 168, 200];
const WARM_GOLD: [number, number, number, number] = [212, 165, 116, 180];
const WARM_RED: [number, number, number, number] = [231, 140, 100, 200];
const WARM_GREEN: [number, number, number, number] = [120, 164, 130, 160];

export const BUS_TRIPS: BusTrip[] = [
  { id: "t25_1", route: "25", path: interpolatePath(ROUTE_25_STOPS, 0, 120), color: WARM_RED },
  { id: "t25_2", route: "25", path: interpolatePath([...ROUTE_25_STOPS].reverse(), 60, 120), color: WARM_GOLD },
  { id: "t25_3", route: "25", path: interpolatePath(ROUTE_25_STOPS, 200, 100), color: WARM_RED },
  { id: "t8_1", route: "8", path: interpolatePath(ROUTE_8_STOPS, 30, 110), color: WARM_WHITE },
  { id: "t8_2", route: "8", path: interpolatePath([...ROUTE_8_STOPS].reverse(), 90, 110), color: WARM_WHITE },
  { id: "t15_1", route: "15", path: interpolatePath(ROUTE_15_STOPS, 10, 100), color: WARM_GREEN },
  { id: "t15_2", route: "15", path: interpolatePath([...ROUTE_15_STOPS].reverse(), 70, 100), color: WARM_GREEN },
  { id: "t205_1", route: "205", path: interpolatePath(ROUTE_205_STOPS, 50, 90), color: WARM_WHITE },
  { id: "t205_2", route: "205", path: interpolatePath([...ROUTE_205_STOPS].reverse(), 120, 90), color: WARM_GOLD },
];

// ── Route arcs (connections between stops) ──────────────────────────────────

function stopsToArcs(stops: BusStop[], routeId: string): RouteArc[] {
  const arcs: RouteArc[] = [];
  for (let i = 0; i < stops.length - 1; i++) {
    arcs.push({
      from: stops[i].position,
      to: stops[i + 1].position,
      routeId,
      intensity: stops[i].delayMin / 6,
    });
  }
  return arcs;
}

export const ROUTE_ARCS: RouteArc[] = [
  ...stopsToArcs(ROUTE_25_STOPS, "25"),
  ...stopsToArcs(ROUTE_8_STOPS, "8"),
  ...stopsToArcs(ROUTE_15_STOPS, "15"),
  ...stopsToArcs(ROUTE_205_STOPS, "205"),
];

// ── Delay heatmap data ──────────────────────────────────────────────────────

export const DELAY_HOTSPOTS: DelayHotspot[] = ALL_STOPS.map((s) => ({
  position: s.position,
  weight: s.delayMin,
}));

// Extra density points around congestion segments
const EXTRA_HOTSPOTS: DelayHotspot[] = [
  { position: [-0.0700, 51.5155], weight: 7.0 },
  { position: [-0.0650, 51.5148], weight: 6.5 },
  { position: [-0.0580, 51.5162], weight: 5.8 },
  { position: [-0.0850, 51.5125], weight: 6.2 },
  { position: [-0.0810, 51.5100], weight: 5.5 },
  { position: [-0.0950, 51.5130], weight: 4.8 },
  { position: [-0.1050, 51.5145], weight: 3.5 },
  { position: [-0.1350, 51.5160], weight: 4.0 },
  { position: [-0.0400, 51.5120], weight: 3.2 },
  { position: [-0.0250, 51.5200], weight: 2.8 },
  { position: [-0.0100, 51.5280], weight: 3.5 },
  { position: [0.0100, 51.5400], weight: 2.0 },
  { position: [0.0500, 51.5520], weight: 1.5 },
];

export const ALL_DELAY_HOTSPOTS: DelayHotspot[] = [...DELAY_HOTSPOTS, ...EXTRA_HOTSPOTS];

// ── Camera waypoints for flythrough ─────────────────────────────────────────

export type CameraWaypoint = {
  center: [number, number];
  zoom: number;
  pitch: number;
  bearing: number;
  duration: number;
};

export const FLYTHROUGH_WAYPOINTS: CameraWaypoint[] = [
  // Start wide over London
  { center: [-0.0800, 51.5200], zoom: 11, pitch: 0, bearing: 0, duration: 0 },
  // Tilt into 3D
  { center: [-0.0800, 51.5200], zoom: 12, pitch: 55, bearing: -20, duration: 3000 },
  // Sweep to congestion zone (Aldgate–Whitechapel)
  { center: [-0.0680, 51.5150], zoom: 14, pitch: 60, bearing: -15, duration: 4000 },
  // Pull back to show full Route 25 corridor
  { center: [-0.0300, 51.5300], zoom: 12.5, pitch: 50, bearing: 10, duration: 4000 },
  // Settle at operations view
  { center: [-0.0500, 51.5220], zoom: 13, pitch: 50, bearing: -10, duration: 3000 },
];

// ── Loop duration for trip animation ────────────────────────────────────────

export const TRIP_LOOP_LENGTH = 1800; // seconds in the animation loop

// ── Visualization modes ─────────────────────────────────────────────────────

export type VisualizationMode =
  | "network"     // Glowing nodes + arc connections
  | "routes"      // Animated trip paths
  | "heatmap"     // Delay heatmap
  | "columns"     // 3D delay columns
  | "combined";   // All layers at reduced opacity

export const VIZ_MODE_ORDER: VisualizationMode[] = [
  "network",
  "routes",
  "heatmap",
  "columns",
  "combined",
];

export const VIZ_MODE_LABELS: Record<VisualizationMode, string> = {
  network: "NETWORK TOPOLOGY",
  routes: "LIVE ROUTE TRACKING",
  heatmap: "DELAY HEATMAP",
  columns: "DELAY INTENSITY",
  combined: "COMPOSITE VIEW",
};
