"use client";

import { usePulseOpsStore } from "@/stores/pulseops-store";
import { KpiCard } from "@/components/dashboard/KpiCard";
import { MiniSparkline } from "@/components/dashboard/MiniSparkline";
import { PanelFrame } from "@/components/shared/PanelFrame";
import { StatusLed } from "@/components/shared/StatusLed";
import {
  ShieldCheck,
  Clock,
  TrendingUp,
  Users,
  AlertTriangle,
  Activity,
} from "lucide-react";

const sparkData = {
  delays: [4, 8, 12, 7, 3, 5, 2, 6, 14, 9, 5, 3],
  onTime: [88, 89, 91, 90, 93, 92, 94, 93, 95, 94, 96, 95],
  bunching: [6, 5, 7, 4, 3, 5, 2, 4, 6, 3, 2, 1],
  wait: [120, 140, 110, 95, 130, 100, 85, 115, 90, 80, 105, 72],
};

export default function DashboardPage() {
  const decision = usePulseOpsStore((s) => s.decision);
  const decisionLoading = usePulseOpsStore((s) => s.decisionLoading);
  const decisionError = usePulseOpsStore((s) => s.decisionError);
  const selectedRoute = usePulseOpsStore((s) => s.selectedRoute);
  const kpis = decision?.kpis;

  if (decisionLoading && !decision) {
    return (
      <div className="flex items-center justify-center h-full text-[var(--text-tertiary)] text-sm">
        Loading KPI dashboard...
      </div>
    );
  }

  if (decisionError && !decision) {
    return (
      <div className="flex items-center justify-center h-full px-6 text-center text-[var(--risk-red-text)] text-sm">
        Unable to load live KPI data for Route {selectedRoute}: {decisionError}
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6 max-w-[1440px] mx-auto">
      <div className="flex items-center justify-between glass backdrop-blur-[16px] rounded-[16px] px-5 py-3"
        style={{ boxShadow: "0 4px 20px rgba(0,0,0,0.25), 0 0 16px var(--glass-glow)" }}
      >
        <h1 className="text-lg font-semibold text-[var(--text-primary)]">
          KPI Dashboard
        </h1>
        <div className="flex items-center gap-3">
          <StatusLed status="healthy" label="Real-time" />
          <span className="text-[10px] font-semibold text-[var(--text-tertiary)] uppercase tracking-[0.05em]">
            Route {decision?.vehicle.route ?? selectedRoute}
          </span>
        </div>
      </div>

      <div className="grid grid-cols-4 gap-4">
        <KpiCard
          label="Delays Prevented"
          value={kpis?.delays_prevented ?? 14}
          icon={<ShieldCheck size={18} />}
          delay={0}
          trend="up"
        />
        <KpiCard
          label="Wait Minutes Saved"
          value={kpis?.passenger_wait_minutes_saved ?? 72}
          suffix=" min"
          icon={<Clock size={18} />}
          delay={0.1}
          trend="up"
        />
        <KpiCard
          label="Bunching Events Avoided"
          value={kpis?.bunching_events_avoided ?? 5}
          icon={<AlertTriangle size={18} />}
          delay={0.2}
          trend="up"
        />
        <KpiCard
          label="On-Time Departure"
          value={kpis?.on_time_departure_pct ?? 95.2}
          suffix="%"
          decimals={1}
          icon={<TrendingUp size={18} />}
          delay={0.3}
          trend="up"
        />
      </div>

      <div className="grid grid-cols-2 gap-4">
        <PanelFrame title="Delays Prevented — Trend" icon={<Activity size={14} />}>
          <div className="flex items-center justify-between">
            <MiniSparkline
              data={sparkData.delays}
              width={400}
              height={80}
              color="var(--risk-green)"
            />
            <div className="text-right">
              <p className="text-2xl font-bold font-mono text-[var(--text-primary)]">
                {kpis?.delays_prevented ?? 14}
              </p>
              <p className="text-[11px] text-[var(--text-tertiary)]">
                in last 4 hours
              </p>
            </div>
          </div>
        </PanelFrame>

        <PanelFrame title="On-Time Performance" icon={<TrendingUp size={14} />}>
          <div className="flex items-center justify-between">
            <MiniSparkline
              data={sparkData.onTime}
              width={400}
              height={80}
              color="var(--accent-cyan)"
            />
            <div className="text-right">
              <p className="text-2xl font-bold font-mono text-[var(--text-primary)]">
                {kpis?.on_time_departure_pct ?? 95.2}
                <span className="text-sm text-[var(--text-tertiary)]">%</span>
              </p>
              <p className="text-[11px] text-[var(--text-tertiary)]">
                baseline:{" "}
                <span className="font-mono">
                  {kpis?.baseline_on_time_departure_pct ?? 82.1}%
                </span>
              </p>
            </div>
          </div>
        </PanelFrame>

        <PanelFrame title="Bunching Events" icon={<Users size={14} />}>
          <div className="flex items-center justify-between">
            <MiniSparkline
              data={sparkData.bunching}
              width={400}
              height={80}
              color="var(--risk-amber)"
            />
            <div className="text-right">
              <p className="text-2xl font-bold font-mono text-[var(--text-primary)]">
                {kpis?.bunching_events_avoided ?? 5}
              </p>
              <p className="text-[11px] text-[var(--text-tertiary)]">
                avoided today
              </p>
            </div>
          </div>
        </PanelFrame>

        <PanelFrame
          title="Passenger Wait Reduction"
          icon={<Clock size={14} />}
        >
          <div className="flex items-center justify-between">
            <MiniSparkline
              data={sparkData.wait}
              width={400}
              height={80}
              color="var(--accent-blue)"
            />
            <div className="text-right">
              <p className="text-2xl font-bold font-mono text-[var(--text-primary)]">
                {kpis?.passenger_wait_minutes_saved ?? 72}
                <span className="text-sm text-[var(--text-tertiary)]"> min</span>
              </p>
              <p className="text-[11px] text-[var(--text-tertiary)]">
                saved today
              </p>
            </div>
          </div>
        </PanelFrame>
      </div>
    </div>
  );
}
