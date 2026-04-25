"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Script from "next/script"
import { Card, CardContent } from "@/components/ui/card"
import { BusSidebar, type RankedRoute, type VisibleBus } from "@/components/bus-sidebar"

const BACKEND = "http://localhost:3001"
const POLL_INTERVAL = 15_000
const CLIENT_CACHE_TTL = 30_000

// Fallback worst routes when no historical delay data exists
const FALLBACK_WORST_ROUTES = ["55", "149", "73", "25", "36"]

const RISK_COLORS: Record<string, string> = {
  green: "#22c55e",
  amber: "#f59e0b",
  red: "#ef4444",
}

type RouteVehicle = {
  vehicleId: string
  routeId: string
  destination: string | null
  nextStopName: string | null
  lat: number | null
  lon: number | null
  bearing?: number | string | null
  etaSeconds?: number | null
}

type VehicleViewportResponse = {
  vehicles?: RouteVehicle[]
  failedRoutes?: string[]
}

type MapImage = {
  width: number
  height: number
  data: Uint8ClampedArray
}

function computeRisk(etaSeconds: number) {
  const delay = etaSeconds / 60
  const score = Math.min(100, Math.max(0, Math.round(delay * 10)))
  const level = score >= 70 ? "red" : score >= 38 ? "amber" : "green"
  return { score, level }
}

// Generate an arrow icon canvas for map.addImage()
function generateArrowIcon(color: string, size: number, highlighted: boolean): HTMLCanvasElement {
  const canvas = document.createElement("canvas")
  canvas.width = size
  canvas.height = size
  const ctx = canvas.getContext("2d")!
  const cx = size / 2
  const cy = size / 2
  const r = size * 0.38

  ctx.translate(cx, cy)

  // Arrow pointing up (bearing 0 = north)
  ctx.beginPath()
  ctx.moveTo(0, -r)
  ctx.lineTo(r * 0.6, r * 0.5)
  ctx.lineTo(0, r * 0.2)
  ctx.lineTo(-r * 0.6, r * 0.5)
  ctx.closePath()

  ctx.fillStyle = color
  ctx.fill()

  if (highlighted) {
    ctx.shadowColor = color
    ctx.shadowBlur = 10
    ctx.fill()
    ctx.shadowBlur = 0
    ctx.strokeStyle = "#ffffff"
    ctx.lineWidth = 3
  } else {
    ctx.strokeStyle = "rgba(255,255,255,0.85)"
    ctx.lineWidth = 1.5
  }
  ctx.stroke()

  return canvas
}

function toFiniteNumber(value: unknown, fallback = 0) {
  if (value == null || value === "") {
    return fallback
  }
  const num = typeof value === "number" ? value : Number(value)
  return Number.isFinite(num) ? num : fallback
}

function canvasToMapImage(canvas: HTMLCanvasElement): MapImage {
  const ctx = canvas.getContext("2d")
  if (!ctx) {
    return { width: 1, height: 1, data: new Uint8ClampedArray(4) }
  }

  const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height)
  return { width, height, data }
}

export default function Home() {
  const mapRef = useRef<HTMLDivElement>(null)
  const mapInstanceRef = useRef<any>(null)
  const moveRefreshTimeoutRef = useRef<number | null>(null)
  const [scriptLoaded, setScriptLoaded] = useState(false)

  // Multi-route state
  const [worstRoutes, setWorstRoutes] = useState<RankedRoute[]>([])
  const [activeRouteIds, setActiveRouteIds] = useState<Set<string>>(new Set())
  const [manualRouteIds, setManualRouteIds] = useState<Set<string>>(new Set())
  const [visibleBuses, setVisibleBuses] = useState<VisibleBus[]>([])
  const [failedRouteIds, setFailedRouteIds] = useState<string[]>([])
  const [isLoadingVehicles, setIsLoadingVehicles] = useState(true)
  const [sidebarMessage, setSidebarMessage] = useState<string | null>(null)
  const vehicleCacheRef = useRef<Map<string, { data: RouteVehicle[]; fetchedAt: number }>>(new Map())
  const activeRouteIdsRef = useRef<Set<string>>(new Set())

  // Keep ref in sync with state
  useEffect(() => { activeRouteIdsRef.current = activeRouteIds }, [activeRouteIds])

  // Fetch vehicles for given route IDs using viewport endpoint
  const fetchVehicles = useCallback(async (routeIds: string[], options?: { force?: boolean }) => {
    if (routeIds.length === 0) {
      setFailedRouteIds([])
      return []
    }

    const now = Date.now()
    const force = options?.force ?? false
    const staleIds: string[] = []
    const freshVehicles: RouteVehicle[] = []

    for (const id of routeIds) {
      const cached = vehicleCacheRef.current.get(id)
      if (!force && cached && now - cached.fetchedAt < CLIENT_CACHE_TTL) {
        freshVehicles.push(...cached.data)
      } else {
        staleIds.push(id)
      }
    }

    if (staleIds.length > 0) {
      try {
        setIsLoadingVehicles(true)
        const res = await fetch(`${BACKEND}/api/vehicles/viewport`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ routeIds: staleIds }),
        })
        const data = await res.json() as VehicleViewportResponse
        if (!res.ok) {
          throw new Error("Vehicle viewport request failed")
        }
        // Group by route and cache
        const byRoute = new Map<string, RouteVehicle[]>()
        for (const v of data.vehicles || []) {
          const bucket = byRoute.get(v.routeId) || []
          bucket.push(v)
          byRoute.set(v.routeId, bucket)
        }
        for (const [routeId, vehicles] of byRoute) {
          vehicleCacheRef.current.set(routeId, { data: vehicles, fetchedAt: now })
          freshVehicles.push(...vehicles)
        }
        // Cache empty results for routes with no vehicles
        for (const id of staleIds) {
          if (!byRoute.has(id)) {
            vehicleCacheRef.current.set(id, { data: [], fetchedAt: now })
          }
        }
        setFailedRouteIds(data.failedRoutes || [])
        setSidebarMessage(
          data.failedRoutes?.length
            ? `Live data unavailable for ${data.failedRoutes.join(", ")}`
            : null
        )
      } catch (e) {
        console.error("Failed to fetch vehicles:", e)
        const fallbackRoutes: string[] = []
        for (const id of staleIds) {
          const cached = vehicleCacheRef.current.get(id)
          if (cached) {
            freshVehicles.push(...cached.data)
            fallbackRoutes.push(id)
          }
        }
        setFailedRouteIds(staleIds)
        setSidebarMessage(
          fallbackRoutes.length > 0
            ? `Showing cached data for ${fallbackRoutes.join(", ")}`
            : "Unable to load live vehicle data"
        )
      } finally {
        setIsLoadingVehicles(false)
      }
    }

    return freshVehicles
  }, [])

  // Update map source with vehicle data
  const updateMapData = useCallback((map: any, vehicles: RouteVehicle[]) => {
    // Compute risk and find worst bus
    const processed = vehicles
      .filter((v) => Number.isFinite(toFiniteNumber(v.lat, Number.NaN)) && Number.isFinite(toFiniteNumber(v.lon, Number.NaN)))
      .map((v) => {
        const risk = computeRisk(v.etaSeconds || 0)
        return {
          ...v,
          lat: toFiniteNumber(v.lat),
          lon: toFiniteNumber(v.lon),
          bearing: toFiniteNumber(v.bearing),
          etaSeconds: toFiniteNumber(v.etaSeconds),
          riskScore: risk.score,
          riskLevel: risk.level,
        }
      })

    const sorted = [...processed].sort((a, b) => b.riskScore - a.riskScore)
    const worstId = sorted[0]?.vehicleId ?? null

    const features = processed.map((v) => ({
      type: "Feature" as const,
      geometry: { type: "Point" as const, coordinates: [v.lon, v.lat] },
      properties: {
        vehicleId: v.vehicleId || "",
        routeId: v.routeId || "",
        destination: v.destination || "",
        nextStopName: v.nextStopName || "",
        riskScore: v.riskScore,
        riskLevel: v.riskLevel,
        bearing: toFiniteNumber(v.bearing),
        isWorst: v.vehicleId === worstId,
        iconColor: RISK_COLORS[v.riskLevel] || RISK_COLORS.green,
      },
    }))

    const geojson = { type: "FeatureCollection" as const, features }

    const source = map.getSource("vehicles")
    if (source) {
      source.setData(geojson)
    }

    // Update sidebar bus list
    setVisibleBuses(
      processed.map((v) => ({
        vehicleId: v.vehicleId,
        routeId: v.routeId,
        riskScore: v.riskScore,
        riskLevel: v.riskLevel,
        destination: v.destination || "",
        lat: v.lat,
        lon: v.lon,
      }))
    )
  }, [])

  const syncRouteCounts = useCallback((vehicles: RouteVehicle[]) => {
    const countMap = new Map<string, number>()
    for (const v of vehicles) {
      countMap.set(v.routeId, (countMap.get(v.routeId) || 0) + 1)
    }
    setWorstRoutes((prev) =>
      prev.map((route) => ({ ...route, liveCount: countMap.get(route.routeId) || 0 }))
    )
  }, [])

  const refreshVehicles = useCallback(async (routeIds: string[], options?: { force?: boolean }) => {
    const map = mapInstanceRef.current
    if (!map || routeIds.length === 0) {
      setVisibleBuses([])
      setIsLoadingVehicles(false)
      return
    }

    const vehicles = await fetchVehicles(routeIds, options)
    updateMapData(map, vehicles)
    syncRouteCounts(vehicles)
  }, [fetchVehicles, syncRouteCounts, updateMapData])

  // Initialize map
  useEffect(() => {
    if (!scriptLoaded || !mapRef.current || mapInstanceRef.current) return

    const maplibregl = (window as any).maplibregl
    if (!maplibregl) return

    const map = new maplibregl.Map({
      container: mapRef.current,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [-0.07, 51.545],
      zoom: 12.5,
      pitch: 45,
    })

    mapInstanceRef.current = map

    let animationId: number
    let rotating = true

    function rotateCamera(timestamp: number) {
      if (!rotating) return
      map.rotateTo((timestamp / 167) % 360, { duration: 0 })
      animationId = requestAnimationFrame(rotateCamera)
    }

    function stopRotation() {
      rotating = false
      if (animationId) cancelAnimationFrame(animationId)
    }

    map.on("mousedown", stopRotation)
    map.on("touchstart", stopRotation)
    map.on("wheel", stopRotation)

    map.on("load", async () => {
      rotateCamera(0)

      // Remove symbol layers, recolor roads
      const layers = map.getStyle().layers
      for (let i = layers.length - 1; i >= 0; i--) {
        if (layers[i].type === "symbol") map.removeLayer(layers[i].id)
      }
      for (const layer of map.getStyle().layers) {
        if (layer.type === "line" && (layer.id.startsWith("road_") || layer.id.startsWith("tunnel_") || layer.id.startsWith("bridge_"))) {
          map.setPaintProperty(layer.id, "line-color", "#f5edce")
        }
      }

      // Register icon atlas
      for (const [level, color] of Object.entries(RISK_COLORS)) {
        const icon = canvasToMapImage(generateArrowIcon(color, 48, false))
        if (!map.hasImage(`bus-${level}`)) {
          map.addImage(`bus-${level}`, icon, { pixelRatio: 2 })
        }
        const iconWorst = canvasToMapImage(generateArrowIcon(color, 64, true))
        if (!map.hasImage(`bus-${level}-worst`)) {
          map.addImage(`bus-${level}-worst`, iconWorst, { pixelRatio: 2 })
        }
      }

      // Add GeoJSON source + symbol layer
      map.addSource("vehicles", {
        type: "geojson",
        data: { type: "FeatureCollection", features: [] },
      })

      map.addLayer({
        id: "vehicles-layer",
        type: "symbol",
        source: "vehicles",
        layout: {
          "icon-image": [
            "case",
            ["get", "isWorst"],
            ["concat", "bus-", ["get", "riskLevel"], "-worst"],
            ["concat", "bus-", ["get", "riskLevel"]],
          ],
          "icon-rotate": ["get", "bearing"],
          "icon-rotation-alignment": "map",
          "icon-allow-overlap": true,
          "icon-size": ["case", ["get", "isWorst"], 1.3, 0.9],
          "text-field": ["get", "routeId"],
          "text-size": ["case", ["get", "isWorst"], 11, 8],
          "text-allow-overlap": true,
          "text-offset": [0, 0],
        },
        paint: {
          "text-color": "#ffffff",
          "text-halo-color": ["get", "iconColor"],
          "text-halo-width": 1.5,
        },
      })

      // Click popup
      map.on("click", "vehicles-layer", (e: any) => {
        const props = e.features?.[0]?.properties
        if (!props) return
        const color = RISK_COLORS[props.riskLevel] || RISK_COLORS.green
        new maplibregl.Popup({ offset: 25 })
          .setLngLat(e.lngLat)
          .setHTML(
            `<strong>${props.isWorst ? "&#9888; " : ""}Bus ${props.vehicleId}</strong><br/>` +
            `Route ${props.routeId} &rarr; ${props.destination}<br/>` +
            `Next: ${props.nextStopName}<br/>` +
            `Risk: <span style="color:${color};font-weight:bold">${props.riskLevel?.toUpperCase()}</span> (${props.riskScore})`
          )
          .addTo(map)
      })
      map.on("mouseenter", "vehicles-layer", () => { map.getCanvas().style.cursor = "pointer" })
      map.on("mouseleave", "vehicles-layer", () => { map.getCanvas().style.cursor = "" })

      // Fetch worst routes from delay endpoint, fallback to hardcoded
      let initialRoutes: RankedRoute[] = []
      try {
        const res = await fetch(`${BACKEND}/api/delays/routes/average?days=30&limit=5`)
        const data = await res.json()
        if (data.routes?.length > 0) {
          initialRoutes = data.routes.map((r: any) => ({
            routeId: r.routeId,
            avgDelaySeconds: r.avgDelaySeconds || 0,
          }))
        }
      } catch {}

      if (initialRoutes.length === 0) {
        initialRoutes = FALLBACK_WORST_ROUTES.map((id) => ({
          routeId: id,
          avgDelaySeconds: 0,
        }))
      }

      const initialIds = new Set(initialRoutes.map((r) => r.routeId))
      setWorstRoutes(initialRoutes)
      setActiveRouteIds(initialIds)
      activeRouteIdsRef.current = initialIds

      // Initial vehicle fetch
      await refreshVehicles([...initialIds], { force: true })

      // Polling
      const pollInterval = setInterval(async () => {
        const ids = [...activeRouteIdsRef.current]
        if (ids.length === 0) return
        await refreshVehicles(ids)
      }, POLL_INTERVAL)

      ;(map as any)._pollInterval = pollInterval

      const scheduleViewportRefresh = () => {
        if (moveRefreshTimeoutRef.current) {
          window.clearTimeout(moveRefreshTimeoutRef.current)
        }

        moveRefreshTimeoutRef.current = window.setTimeout(() => {
          if (map.getZoom() <= 14) return
          const ids = [...activeRouteIdsRef.current]
          if (ids.length > 0) {
            void refreshVehicles(ids)
          }
        }, 300)
      }

      map.on("moveend", scheduleViewportRefresh)
      map.on("zoomend", scheduleViewportRefresh)
      ;(map as any)._scheduleViewportRefresh = scheduleViewportRefresh
    })

    return () => {
      stopRotation()
      if (moveRefreshTimeoutRef.current) {
        window.clearTimeout(moveRefreshTimeoutRef.current)
      }
      if ((map as any)._pollInterval) clearInterval((map as any)._pollInterval)
      if ((map as any)._scheduleViewportRefresh) {
        map.off("moveend", (map as any)._scheduleViewportRefresh)
        map.off("zoomend", (map as any)._scheduleViewportRefresh)
      }
      map.remove()
      mapInstanceRef.current = null
    }
  }, [scriptLoaded, fetchVehicles, refreshVehicles, updateMapData])

  // Re-fetch when activeRouteIds change
  useEffect(() => {
    const map = mapInstanceRef.current
    if (!map || !map.loaded()) return

    if (activeRouteIds.size === 0) {
      const source = map.getSource("vehicles")
      if (source) {
        source.setData({ type: "FeatureCollection", features: [] })
      }
      setVisibleBuses([])
      setFailedRouteIds([])
      setSidebarMessage(null)
      return
    }

    void refreshVehicles([...activeRouteIds], { force: true })
  }, [activeRouteIds, refreshVehicles])

  // Sidebar handlers
  const handleToggleRoute = useCallback((routeId: string, enabled: boolean) => {
    setActiveRouteIds((prev) => {
      if (worstRoutes.some((route) => route.routeId === routeId)) {
        return prev
      }
      const next = new Set(prev)
      if (enabled) next.add(routeId)
      else next.delete(routeId)
      return next
    })
  }, [worstRoutes])

  const handleAddRoute = useCallback((routeId: string) => {
    const normalizedId = routeId.trim().toUpperCase()
    if (!normalizedId) return

    setSidebarMessage(null)
    setManualRouteIds((prev) => new Set(prev).add(normalizedId))
    setActiveRouteIds((prev) => new Set(prev).add(normalizedId))
  }, [])

  const handleRemoveRoute = useCallback((routeId: string) => {
    setManualRouteIds((prev) => {
      const next = new Set(prev)
      next.delete(routeId)
      return next
    })
    setActiveRouteIds((prev) => {
      const isWorst = worstRoutes.some((r) => r.routeId === routeId)
      if (isWorst) return prev
      const next = new Set(prev)
      next.delete(routeId)
      return next
    })
  }, [worstRoutes])

  const handleBusClick = useCallback((vehicleId: string, coords: [number, number]) => {
    const map = mapInstanceRef.current
    if (!map) return
    map.flyTo({ center: coords, zoom: 15, pitch: 50, duration: 1200 })
    // Open popup for the bus
    const maplibregl = (window as any).maplibregl
    const bus = visibleBuses.find((b) => b.vehicleId === vehicleId)
    if (bus) {
      setTimeout(() => {
        const color = RISK_COLORS[bus.riskLevel] || RISK_COLORS.green
        new maplibregl.Popup({ offset: 25 })
          .setLngLat(coords)
          .setHTML(
            `<strong>Bus ${bus.vehicleId}</strong><br/>` +
            `Route ${bus.routeId} &rarr; ${bus.destination}<br/>` +
            `Risk: <span style="color:${color};font-weight:bold">${bus.riskLevel.toUpperCase()}</span> (${bus.riskScore})`
          )
          .addTo(map)
      }, 1300)
    }
  }, [visibleBuses])

  return (
    <>
      <Script
        src="https://unpkg.com/maplibre-gl@5.24.0/dist/maplibre-gl.js"
        strategy="afterInteractive"
        onLoad={() => setScriptLoaded(true)}
      />
      <link
        rel="stylesheet"
        href="https://unpkg.com/maplibre-gl@5.24.0/dist/maplibre-gl.css"
      />

      <main className="min-h-screen overflow-hidden bg-white">
        <div className="fixed inset-0 pointer-events-none overflow-hidden">
          <div className="absolute inset-0 bg-[radial-gradient(circle_at_12%_18%,rgba(251,113,133,0.22),transparent_24%),radial-gradient(circle_at_82%_16%,rgba(251,191,36,0.2),transparent_22%),radial-gradient(circle_at_20%_78%,rgba(34,197,94,0.18),transparent_24%),radial-gradient(circle_at_78%_76%,rgba(59,130,246,0.2),transparent_26%),radial-gradient(circle_at_50%_48%,rgba(168,85,247,0.16),transparent_28%),linear-gradient(135deg,rgba(255,255,255,0.96)_0%,rgba(255,244,248,0.94)_18%,rgba(255,248,236,0.93)_36%,rgba(242,255,248,0.93)_56%,rgba(240,247,255,0.94)_76%,rgba(249,244,255,0.95)_100%)]" />
          <div className="absolute inset-0 opacity-[0.03] bg-noise" />
        </div>

        <section className="relative z-10 h-screen p-3">
          <Card className="glass-bg w-full h-full rounded-[2rem] border-0 bg-transparent py-0 shadow-[var(--glass-shadow-lg)] overflow-hidden relative">
            <CardContent className="p-0 h-full relative">
              <div ref={mapRef} className="w-full h-full rounded-[2rem]" />
              <BusSidebar
                worstRoutes={worstRoutes}
                activeRouteIds={activeRouteIds}
                manualRouteIds={manualRouteIds}
                onToggleRoute={handleToggleRoute}
                onAddRoute={handleAddRoute}
                onRemoveRoute={handleRemoveRoute}
                visibleBuses={visibleBuses}
                failedRouteIds={failedRouteIds}
                isLoading={isLoadingVehicles}
                statusMessage={sidebarMessage}
                onBusClick={handleBusClick}
              />
            </CardContent>
          </Card>
        </section>
      </main>
    </>
  )
}
