"use client";

import { usePulseOpsStore } from "@/stores/pulseops-store";
import { RiskScoreCard } from "@/components/prediction/RiskScoreCard";
import { FactorList } from "@/components/prediction/FactorList";
import { PanelFrame } from "@/components/shared/PanelFrame";
import { StatusLed } from "@/components/shared/StatusLed";
import { AlertTriangle, Info } from "lucide-react";

export default function PredictionPage() {
  const decision = usePulseOpsStore((s) => s.decision);
  const decisionLoading = usePulseOpsStore((s) => s.decisionLoading);
  const decisionError = usePulseOpsStore((s) => s.decisionError);
  const selectedRoute = usePulseOpsStore((s) => s.selectedRoute);

  if (decisionLoading && !decision) {
    return (
      <div className="flex items-center justify-center h-full text-[var(--text-tertiary)] text-sm">
        Loading prediction data...
      </div>
    );
  }

  if (decisionError && !decision) {
    return (
      <div className="flex items-center justify-center h-full px-6 text-center text-[var(--risk-red-text)] text-sm">
        Unable to load live prediction data for Route {selectedRoute}: {decisionError}
      </div>
    );
  }

  if (!decision) {
    return null;
  }

  const { prediction, route_context, vehicle } = decision;

  return (
    <div className="p-6 space-y-6 max-w-[1200px] mx-auto">
      <div className="flex items-center justify-between glass backdrop-blur-[16px] rounded-[16px] px-5 py-3"
        style={{ boxShadow: "0 4px 20px rgba(0,0,0,0.25), 0 0 16px var(--glass-glow)" }}
      >
        <h1 className="text-lg font-semibold text-[var(--text-primary)]">
          Prediction Panel
        </h1>
        <div className="flex items-center gap-3">
          <StatusLed
            status={prediction.risk_level === "red" ? "degraded" : "healthy"}
            label="Model"
          />
          <span className="text-[10px] font-semibold text-[var(--text-tertiary)] uppercase tracking-[0.05em]">
            Route {prediction.route}
          </span>
        </div>
      </div>

      <RiskScoreCard prediction={prediction} />

      <div className="grid grid-cols-2 gap-4">
        <div className="space-y-4">
          <FactorList factors={prediction.factors} />
        </div>

        <div className="space-y-4">
          <PanelFrame title="Route Context" icon={<Info size={14} />}>
            <div className="space-y-3">
              <ContextRow
                label="Congestion Segment"
                value={route_context.congestion_segment}
              />
              <ContextRow
                label="Congestion Delay"
                value={`${route_context.congestion_delay_min} min`}
                mono
              />
              <ContextRow
                label="Weather"
                value={route_context.weather_condition}
              />
              <ContextRow
                label="Incident Active"
                value={route_context.incident_active ? "YES" : "No"}
                highlight={route_context.incident_active}
              />
              {route_context.incident_active && (
                <ContextRow
                  label="Incident"
                  value={route_context.incident_description ?? "Active incident"}
                />
              )}
            </div>
          </PanelFrame>

          <PanelFrame title="Vehicle Details" icon={<AlertTriangle size={14} />}>
            <div className="space-y-3">
              <ContextRow label="Vehicle ID" value={vehicle.vehicle_id} mono />
              <ContextRow label="Route" value={vehicle.route} />
              <ContextRow
                label="Current Delay"
                value={`${vehicle.current_delay_min} min`}
                mono
              />
              <ContextRow
                label="Headway"
                value={`${vehicle.actual_headway_min} / ${vehicle.planned_headway_min} min`}
                mono
              />
              <ContextRow
                label="Recovery Margin"
                value={`${vehicle.recovery_margin_min} min`}
                mono
              />
              <ContextRow
                label="Driver Relief Risk"
                value={vehicle.driver_relief_risk ? "YES" : "No"}
                highlight={vehicle.driver_relief_risk}
              />
              <ContextRow
                label="Dwell Spike"
                value={vehicle.dwell_spike ? "YES" : "No"}
                highlight={vehicle.dwell_spike}
              />
            </div>
          </PanelFrame>
        </div>
      </div>
    </div>
  );
}

function ContextRow({
  label,
  value,
  mono,
  highlight,
}: {
  label: string;
  value: string;
  mono?: boolean;
  highlight?: boolean;
}) {
  return (
    <div className="flex items-center justify-between py-2 px-2 border-b border-[var(--glass-inner-border)] last:border-b-0 hover:bg-[rgba(255,255,255,0.03)] transition-colors rounded-[6px]">
      <span className="text-[11px] text-[var(--text-tertiary)] uppercase tracking-[0.05em] font-semibold">
        {label}
      </span>
      <span
        className={`text-[13px] ${
          mono ? "font-mono" : ""
        } ${
          highlight
            ? "text-[var(--risk-red-text)] font-semibold"
            : "text-[var(--text-primary)]"
        }`}
      >
        {value}
      </span>
    </div>
  );
}
