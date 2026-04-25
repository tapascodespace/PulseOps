"use client";

import type { ReactNode } from "react";
import { useEffect, useState } from "react";
import type { DecisionResponse } from "@/lib/api";
import type { RiskLevel } from "@/lib/colors";
import { riskColors } from "@/lib/colors";

type Props = {
  decision: DecisionResponse | null;
  selectedRoute: string;
  routeLoading: boolean;
  routeError: string | null;
  stopCount: number;
  vehicleCount: number;
};

function getRiskLevel(decision: DecisionResponse | null): RiskLevel {
  const risk = decision?.prediction.risk_level;
  return risk === "green" || risk === "amber" || risk === "red" ? risk : "amber";
}

export function HudOverlay({
  decision,
  selectedRoute,
  routeLoading,
  routeError,
  stopCount,
  vehicleCount,
}: Props) {
  const [clock, setClock] = useState("");
  const riskLevel = getRiskLevel(decision);

  useEffect(() => {
    function tick() {
      const now = new Date();
      setClock(
        now.toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          timeZone: "UTC",
        })
      );
    }

    tick();
    const timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }, []);

  return (
    <>
      <div className="pointer-events-none absolute left-0 right-0 top-0 z-30">
        <div className="mx-6 mt-5 flex items-start justify-between gap-4">
          <MapCard>
            <div className="flex items-center gap-3">
              <div
                className="h-2.5 w-2.5 rounded-full"
                style={{
                  backgroundColor: routeError
                    ? riskColors.red.primary
                    : routeLoading
                      ? riskColors.amber.primary
                      : riskColors.green.primary,
                  boxShadow: routeError
                    ? `0 0 12px ${riskColors.red.glow}`
                    : routeLoading
                      ? `0 0 12px ${riskColors.amber.glow}`
                      : `0 0 12px ${riskColors.green.glow}`,
                }}
              />
              <div>
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--text-tertiary)]">
                  Route Operations
                </p>
                <p className="text-[18px] font-semibold text-[var(--text-primary)]">
                  Route {selectedRoute}
                </p>
              </div>
            </div>
            <p className="mt-3 text-[12px] text-[var(--text-secondary)]">
              {routeError
                ? `Route geometry unavailable: ${routeError}`
                : routeLoading
                  ? "Loading route geometry, stop locations, and stop order..."
                  : `${stopCount} stops and ${vehicleCount} live vehicles aligned to the route.`}
            </p>
          </MapCard>

          <MapCard>
            <div className="flex items-center justify-between gap-6">
              <Metric label="Time" value={`${clock} UTC`} />
              <Metric label="Stops" value={String(stopCount)} />
              <Metric label="Buses" value={String(vehicleCount)} />
              <Metric
                label="Risk"
                value={decision ? String(decision.prediction.risk_score) : "—"}
                accent={riskColors[riskLevel].text}
              />
            </div>
          </MapCard>
        </div>
      </div>

      {decision && (
        <div className="pointer-events-none absolute bottom-5 left-6 z-30">
          <MapCard className="max-w-[340px]">
            <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-[var(--text-tertiary)]">
              Monitored Vehicle
            </p>
            <div className="mt-2 flex items-baseline gap-2">
              <span
                className="h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: riskColors[riskLevel].primary }}
              />
              <span className="text-[18px] font-semibold text-[var(--text-primary)]">
                {decision.vehicle.label}
              </span>
              <span className="text-[12px] font-mono text-[var(--text-tertiary)]">
                {decision.vehicle.vehicle_id}
              </span>
            </div>
            <p className="mt-2 text-[12px] text-[var(--text-secondary)]">
              {decision.route_context.congestion_segment}
            </p>
            <div className="mt-4 flex flex-wrap gap-4">
              <Metric
                label="Delay"
                value={`${decision.vehicle.current_delay_min}m`}
              />
              <Metric
                label="Headway"
                value={`${decision.vehicle.actual_headway_min}/${decision.vehicle.planned_headway_min}m`}
              />
              <Metric
                label="Confidence"
                value={decision.prediction.confidence}
                accent={riskColors[riskLevel].text}
              />
            </div>
          </MapCard>
        </div>
      )}
    </>
  );
}

function MapCard({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-[18px] border border-[rgba(212,165,116,0.16)] bg-[rgba(15,19,24,0.74)] px-5 py-4 shadow-[0_20px_60px_rgba(0,0,0,0.35)] backdrop-blur-[18px] ${className}`}
    >
      {children}
    </div>
  );
}

function Metric({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent?: string;
}) {
  return (
    <div className="flex flex-col gap-1">
      <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--text-tertiary)]">
        {label}
      </span>
      <span
        className="text-[13px] font-mono text-[var(--text-primary)]"
        style={accent ? { color: accent } : undefined}
      >
        {value}
      </span>
    </div>
  );
}
