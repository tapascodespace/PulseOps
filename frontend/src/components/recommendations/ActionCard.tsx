"use client";

import { motion } from "framer-motion";
import { TextDecipher } from "@/components/shared/TextDecipher";
import { ConfidenceBadge } from "@/components/shared/ConfidenceBadge";
import type { Recommendation } from "@/lib/api";

type ActionCardProps = {
  recommendation: Recommendation;
  rank: number;
  delay?: number;
};

const actionTypeLabels: Record<string, { label: string; color: string }> = {
  hold_following_bus: { label: "Hold Bus", color: "var(--accent-cyan)" },
  short_turn: { label: "Short Turn", color: "var(--risk-amber)" },
  reallocate_spare: { label: "Deploy Spare", color: "var(--risk-green)" },
  adjust_driver_relief: { label: "Adjust Relief", color: "var(--accent-blue)" },
  notify_passengers: { label: "Notify Pax", color: "var(--text-tertiary)" },
};

export function ActionCard({ recommendation, rank, delay = 0 }: ActionCardProps) {
  const actionMeta = actionTypeLabels[recommendation.action_type] || {
    label: recommendation.action_type,
    color: "var(--text-tertiary)",
  };

  return (
    <motion.div
      initial={{ opacity: 0, x: -30 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{
        duration: 0.4,
        delay,
        ease: [0.16, 1, 0.3, 1],
      }}
      className="relative glass glass-lift backdrop-blur-[16px] rounded-[16px] overflow-hidden group hover:border-[var(--accent-cyan-dim)]"
    >
      <div
        className="absolute left-0 top-0 bottom-0 w-1"
        style={{ backgroundColor: actionMeta.color }}
      />

      <div className="p-4 pl-5">
        <div className="flex items-start justify-between mb-3">
          <div className="flex items-center gap-3">
            <span className="w-6 h-6 flex items-center justify-center text-[11px] font-bold font-mono glass-inner rounded-[6px] text-[var(--text-secondary)]">
              {rank}
            </span>
            <div>
              <span
                className="text-[10px] font-semibold uppercase tracking-[0.05em]"
                style={{ color: actionMeta.color }}
              >
                {actionMeta.label}
              </span>
              <h3 className="text-[15px] font-semibold text-[var(--text-primary)] mt-0.5">
                <TextDecipher text={recommendation.title} duration={400} />
              </h3>
            </div>
          </div>
          <ConfidenceBadge confidence={recommendation.confidence} />
        </div>

        <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed mb-4">
          {recommendation.description}
        </p>

        <div className="grid grid-cols-3 gap-3 pt-3 border-t border-[var(--glass-border)]">
          <ImpactMetric
            label="Wait Saved"
            value={`${recommendation.projected_impact.wait_minutes_saved} min`}
          />
          <ImpactMetric
            label="Bunching Avoided"
            value={`${recommendation.projected_impact.bunching_events_avoided}`}
          />
          <ImpactMetric
            label="Delay Reduction"
            value={`${recommendation.projected_impact.delay_reduction_min} min`}
          />
        </div>
      </div>

      <div className="absolute bottom-0 left-0 right-0 h-px bg-gradient-to-r from-transparent via-[var(--accent-cyan-dim)] to-transparent opacity-0 group-hover:opacity-100 transition-opacity" />
    </motion.div>
  );
}

function ImpactMetric({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--text-tertiary)]">
        {label}
      </p>
      <p className="text-sm font-bold font-mono text-[var(--text-primary)] mt-0.5">
        {value}
      </p>
    </div>
  );
}
