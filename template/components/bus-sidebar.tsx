"use client"

import { useState } from "react"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { ScrollArea } from "@/components/ui/scroll-area"
import { cn } from "@/lib/utils"

export type RankedRoute = {
  routeId: string
  avgDelaySeconds: number
  liveCount?: number
}

export type VisibleBus = {
  vehicleId: string
  routeId: string
  riskScore: number
  riskLevel: string
  destination: string
  lat: number
  lon: number
}

type BusSidebarProps = {
  worstRoutes: RankedRoute[]
  activeRouteIds: Set<string>
  manualRouteIds: Set<string>
  failedRouteIds: string[]
  isLoading: boolean
  statusMessage: string | null
  onToggleRoute: (routeId: string, enabled: boolean) => void
  onAddRoute: (routeId: string) => void
  onRemoveRoute: (routeId: string) => void
  visibleBuses: VisibleBus[]
  onBusClick: (vehicleId: string, coords: [number, number]) => void
}

const RISK_COLORS: Record<string, string> = {
  green: "bg-emerald-500/20 text-emerald-700 border-emerald-500/30",
  amber: "bg-amber-500/20 text-amber-700 border-amber-500/30",
  red: "bg-red-500/20 text-red-700 border-red-500/30",
}

export function BusSidebar({
  worstRoutes,
  activeRouteIds,
  manualRouteIds,
  failedRouteIds,
  isLoading,
  statusMessage,
  onToggleRoute,
  onAddRoute,
  onRemoveRoute,
  visibleBuses,
  onBusClick,
}: BusSidebarProps) {
  const [routeInput, setRouteInput] = useState("")

  const handleAddRoute = () => {
    const id = routeInput.trim()
    if (id && /^[A-Za-z0-9_-]+$/.test(id)) {
      onAddRoute(id)
      setRouteInput("")
    }
  }

  const sortedBuses = [...visibleBuses].sort((a, b) => b.riskScore - a.riskScore)
  const worstBus = sortedBuses[0] ?? null

  return (
    <div className="absolute top-4 left-4 bottom-4 w-[22rem] z-20 flex flex-col gap-3 pointer-events-none">
      {/* Worst Routes */}
      <Card className="glass-frosted rounded-2xl border-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.94),rgba(255,250,244,0.9))] shadow-[0_24px_70px_rgba(15,23,42,0.26)] backdrop-blur-2xl pointer-events-auto">
        <CardHeader className="px-4 pb-1 pt-4">
          <CardTitle className="text-xs font-semibold uppercase tracking-widest text-[#5f5b6b]/70">
            Worst Routes
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-3 pt-0">
          <div className="space-y-1.5">
            {worstRoutes.map((route) => {
              return (
                <div
                  key={route.routeId}
                  className="flex items-center justify-between w-full px-3 py-2 rounded-xl text-left bg-white/65 ring-1 ring-black/5"
                >
                  <div className="flex items-center gap-2.5">
                    <Checkbox checked disabled className="border-black/10 bg-white/70 data-[state=checked]:bg-[#171717] data-[state=checked]:border-[#171717]" />
                    <Badge variant="outline" className="text-xs font-bold px-2 py-0.5 rounded-lg border-black/10">
                      {route.routeId}
                    </Badge>
                    <span className="text-xs text-[#4b4b58]">
                      {route.avgDelaySeconds > 0
                        ? `${Math.round(route.avgDelaySeconds)}s avg delay`
                        : "monitoring"}
                    </span>
                  </div>
                  {route.liveCount !== undefined && (
                    <div className="flex items-center gap-2">
                      <Badge variant="outline" className="rounded-full border-black/10 bg-white/45 px-2 py-0 text-[10px] uppercase tracking-[0.18em] text-[#5f5b6b]">
                        Pinned
                      </Badge>
                      <span className="text-[10px] text-[#5f5b6b]/60 tabular-nums">
                        {route.liveCount} buses
                      </span>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </CardContent>
      </Card>

      {/* Add Route */}
      <Card className="glass-frosted rounded-2xl border-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.95),rgba(255,248,240,0.92))] shadow-[0_24px_70px_rgba(15,23,42,0.26)] backdrop-blur-2xl pointer-events-auto">
        <CardHeader className="px-4 pb-1 pt-4">
          <CardTitle className="text-xs font-semibold uppercase tracking-widest text-[#5f5b6b]/70">
            Add Route
          </CardTitle>
        </CardHeader>
        <CardContent className="px-4 pb-3 pt-0">
          <div className="flex gap-2">
            <Input
              value={routeInput}
              onChange={(e) => setRouteInput(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && handleAddRoute()}
              placeholder="e.g. 73, 149..."
              className="h-8 text-xs rounded-lg bg-white/85 border-black/10 placeholder:text-[#5f5b6b]/50"
            />
            <Button
              onClick={handleAddRoute}
              variant="ghost"
              size="sm"
              className="h-8 px-3 text-xs rounded-lg bg-[#171717] text-white hover:bg-[#2a2a2a]"
            >
              Add
            </Button>
          </div>
          <p className="mt-2 text-[11px] leading-relaxed text-[#5f5b6b]/65">
            Added routes stay live until you remove them. Historic worst performers remain pinned on the map.
          </p>
          {manualRouteIds.size > 0 && (
            <div className="flex flex-wrap gap-1.5 mt-2">
              {[...manualRouteIds].map((id) => (
                <div key={id} className="flex items-center gap-1 rounded-lg border border-black/10 bg-white/70 px-2 py-1 shadow-sm">
                  <Checkbox
                    checked={activeRouteIds.has(id)}
                    onCheckedChange={(checked) => onToggleRoute(id, checked === true)}
                    className="border-black/10 bg-white/70 data-[state=checked]:bg-[#171717] data-[state=checked]:border-[#171717]"
                  />
                  <Badge
                    variant="outline"
                    className={cn(
                      "text-xs px-2 py-0.5 rounded-lg border-black/10",
                      activeRouteIds.has(id) ? "bg-white/25" : "opacity-50"
                    )}
                  >
                    {id}
                  </Badge>
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    className="h-5 px-1.5 text-[10px] rounded-md hover:bg-red-500/10 hover:text-red-700"
                    onClick={() => onRemoveRoute(id)}
                  >
                    Remove
                  </Button>
                </div>
              ))}
            </div>
          )}
          {statusMessage && (
            <p className={cn(
              "mt-2 text-[11px] leading-relaxed",
              failedRouteIds.length > 0 ? "text-red-700/80" : "text-[#5f5b6b]/70"
            )}>
              {statusMessage}
            </p>
          )}
        </CardContent>
      </Card>

      {/* Live Bus Ranking */}
      <Card className="glass-frosted rounded-2xl border-0 bg-[linear-gradient(180deg,rgba(255,255,255,0.96),rgba(252,248,242,0.92))] shadow-[0_28px_80px_rgba(15,23,42,0.28)] backdrop-blur-2xl pointer-events-auto flex-1 min-h-0 flex flex-col">
        <CardHeader className="px-4 pb-1 pt-4 shrink-0">
          <CardTitle className="text-xs font-semibold uppercase tracking-widest text-[#5f5b6b]/70">
            Live Buses
            <span className="ml-2 text-[10px] font-normal tabular-nums">
              ({visibleBuses.length})
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="px-2 pb-2 pt-0 flex-1 min-h-0">
          <div className="scroll-fade relative h-full">
            <ScrollArea className="seamless-scrollbar h-full">
              <div className="space-y-1 px-2">
                {sortedBuses.map((bus) => (
                  <button
                    key={`${bus.routeId}-${bus.vehicleId}`}
                    type="button"
                    onClick={() => onBusClick(bus.vehicleId, [bus.lon, bus.lat])}
                    className={cn(
                      "flex items-start gap-2 w-full px-2.5 py-1.5 rounded-lg text-left transition-all duration-200 bg-white/58 hover:bg-white/88",
                      bus.vehicleId === worstBus?.vehicleId && "bg-red-500/8 ring-1 ring-red-500/20"
                    )}
                  >
                    <Badge variant="outline" className="text-[10px] font-bold px-1.5 py-0 rounded border-black/10 shrink-0">
                      {bus.routeId}
                    </Badge>
                    <div className="min-w-0 flex-1">
                      <span className="block truncate text-[11px] text-[#171717]">
                        {bus.vehicleId}
                      </span>
                      <span className="block truncate text-[10px] text-[#5f5b6b]/70">
                        {bus.destination || "Destination unavailable"}
                      </span>
                    </div>
                    <Badge
                      variant="outline"
                      className={cn("text-[10px] px-1.5 py-0 rounded", RISK_COLORS[bus.riskLevel] || RISK_COLORS.green)}
                    >
                      {bus.riskScore}
                    </Badge>
                  </button>
                ))}
                {sortedBuses.length === 0 && (
                  <p className="text-xs text-[#5f5b6b]/50 text-center py-4">
                    {isLoading ? "Loading buses..." : "No active buses to display"}
                  </p>
                )}
              </div>
            </ScrollArea>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
