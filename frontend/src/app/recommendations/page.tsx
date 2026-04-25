"use client";

import { usePulseOpsStore } from "@/stores/pulseops-store";
import { ActionCard } from "@/components/recommendations/ActionCard";
import { StatusLed } from "@/components/shared/StatusLed";
import { Zap } from "lucide-react";

export default function RecommendationsPage() {
  const decision = usePulseOpsStore((s) => s.decision);
  const decisionLoading = usePulseOpsStore((s) => s.decisionLoading);
  const decisionError = usePulseOpsStore((s) => s.decisionError);
  const selectedRoute = usePulseOpsStore((s) => s.selectedRoute);

  if (decisionLoading && !decision) {
    return (
      <div className="flex items-center justify-center h-full text-[var(--text-tertiary)] text-sm">
        Loading recommendations...
      </div>
    );
  }

  if (decisionError && !decision) {
    return (
      <div className="flex items-center justify-center h-full px-6 text-center text-[var(--risk-red-text)] text-sm">
        Unable to load live recommendations for Route {selectedRoute}: {decisionError}
      </div>
    );
  }

  if (!decision) {
    return null;
  }

  return (
    <div className="p-6 space-y-6 max-w-[1200px] mx-auto">
      <div className="flex items-center justify-between glass backdrop-blur-[16px] rounded-[16px] px-5 py-3"
        style={{ boxShadow: "0 4px 20px rgba(0,0,0,0.25), 0 0 16px var(--glass-glow)" }}
      >
        <div className="flex items-center gap-3">
          <Zap size={20} className="text-[var(--accent-cyan)]" />
          <h1 className="text-lg font-semibold text-[var(--text-primary)]">
            Agent Recommendations
          </h1>
          <span className="font-mono text-[13px] text-[var(--text-tertiary)]">
            {decision.recommendations.length} actions
          </span>
        </div>
        <div className="flex items-center gap-3">
          <StatusLed status="healthy" label="Agent" />
          <span className="text-[10px] font-semibold text-[var(--text-tertiary)] uppercase tracking-[0.05em]">
            Vehicle {decision.vehicle.vehicle_id}
          </span>
        </div>
      </div>

      <div className="space-y-3">
        {decision.recommendations.map((rec, i) => (
          <ActionCard
            key={rec.id}
            recommendation={rec}
            rank={i + 1}
            delay={i * 0.12}
          />
        ))}
      </div>
    </div>
  );
}
