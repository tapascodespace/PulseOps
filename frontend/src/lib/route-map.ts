import type {
  RouteSequenceResponse,
  RouteStaticStopsResponse,
  VehiclePosition,
} from "@/lib/api";

export type RouteMapStop = {
  id: string;
  name: string;
  indicator: string | null;
  sequence: number;
  position: [number, number];
};

export type SnappedVehicle = VehiclePosition & {
  snappedPosition: [number, number];
  routeBearing: number;
};

type Point = [number, number];

function sqr(value: number): number {
  return value * value;
}

function distanceSquared(a: Point, b: Point): number {
  return sqr(a[0] - b[0]) + sqr(a[1] - b[1]);
}

function dedupePoints(points: Point[]): Point[] {
  const result: Point[] = [];

  for (const point of points) {
    const previous = result[result.length - 1];

    if (!previous || previous[0] !== point[0] || previous[1] !== point[1]) {
      result.push(point);
    }
  }

  return result;
}

export function buildRouteStops(
  sequence: RouteSequenceResponse | null,
  staticStops: RouteStaticStopsResponse | null
): RouteMapStop[] {
  const staticIndex = new Map(
    (staticStops?.stops ?? []).map((stop, index) => [
      stop.stopId ?? `${stop.stopName ?? "stop"}-${index}`,
      {
        name: stop.stopName,
        sequence: (() => {
          const parsed =
            stop.stopSequence !== null && stop.stopSequence !== undefined
              ? Number(stop.stopSequence)
              : Number.NaN;

          return Number.isFinite(parsed) ? parsed : index;
        })(),
      },
    ])
  );

  const branch =
    sequence?.branches.find((candidate) => candidate.stopPoints.length > 1) ??
    sequence?.branches[0];

  if (!branch) {
    return [];
  }

  return branch.stopPoints
    .map((stop, index) => {
      if (
        stop.id === null ||
        stop.name === null ||
        stop.lat === null ||
        stop.lon === null
      ) {
        return null;
      }

      const staticMatch = staticIndex.get(stop.id);

      return {
        id: stop.id,
        name: staticMatch?.name ?? stop.name,
        indicator: stop.indicator,
        sequence: staticMatch?.sequence ?? index,
        position: [stop.lon, stop.lat] as Point,
      };
    })
    .filter((stop): stop is RouteMapStop => stop !== null)
    .sort((left, right) => left.sequence - right.sequence);
}

export function buildRoutePath(stops: RouteMapStop[]): Point[] {
  return dedupePoints(stops.map((stop) => stop.position));
}

function bearingDegrees(from: Point, to: Point): number {
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  return (90 - (angle * 180) / Math.PI + 360) % 360;
}

function snapPointToSegment(point: Point, start: Point, end: Point) {
  const dx = end[0] - start[0];
  const dy = end[1] - start[1];
  const segmentLengthSquared = dx * dx + dy * dy;

  if (segmentLengthSquared === 0) {
    return {
      point: start,
      distanceSquared: distanceSquared(point, start),
      bearing: 0,
    };
  }

  const t = Math.max(
    0,
    Math.min(
      1,
      ((point[0] - start[0]) * dx + (point[1] - start[1]) * dy) /
        segmentLengthSquared
    )
  );
  const snapped: Point = [start[0] + dx * t, start[1] + dy * t];

  return {
    point: snapped,
    distanceSquared: distanceSquared(point, snapped),
    bearing: bearingDegrees(start, end),
  };
}

function snapPointToPath(point: Point, path: Point[]) {
  if (path.length === 0) {
    return {
      point,
      bearing: 0,
    };
  }

  if (path.length === 1) {
    return {
      point: path[0],
      bearing: 0,
    };
  }

  let bestMatch = {
    point: path[0],
    distanceSquared: Number.POSITIVE_INFINITY,
    bearing: 0,
  };

  for (let index = 0; index < path.length - 1; index += 1) {
    const snapped = snapPointToSegment(point, path[index], path[index + 1]);

    if (snapped.distanceSquared < bestMatch.distanceSquared) {
      bestMatch = snapped;
    }
  }

  return {
    point: bestMatch.point,
    bearing: bestMatch.bearing,
  };
}

export function snapVehiclesToPath(
  vehicles: VehiclePosition[],
  path: Point[]
): SnappedVehicle[] {
  return vehicles.map((vehicle) => {
    const snapped = snapPointToPath([vehicle.lon, vehicle.lat], path);

    return {
      ...vehicle,
      snappedPosition: snapped.point,
      routeBearing: snapped.bearing,
    };
  });
}
