"use client";

import { motion } from "framer-motion";
import { Odometer } from "@/components/shared/Odometer";
import { RiskBadge } from "@/components/shared/RiskBadge";
import { ConfidenceBadge } from "@/components/shared/ConfidenceBadge";
import { riskColors, type RiskLevel } from "@/lib/colors";
import type { Prediction } from "@/lib/api";

type RiskScoreCardProps = {
  prediction: Prediction;
};

export function RiskScoreCard({ prediction }: RiskScoreCardProps) {
  const level = prediction.risk_level as RiskLevel;
  const colors = riskColors[level];

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
      className="relative glass backdrop-blur-[16px] rounded-[16px] p-0 overflow-hidden"
    >
      {/* SVG border draw effect */}
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none"
        style={{ zIndex: 1 }}
      >
        <rect
          x="0.5"
          y="0.5"
          width="calc(100% - 1px)"
          height="calc(100% - 1px)"
          fill="none"
          stroke={colors.primary}
          strokeWidth="1"
          strokeDasharray="1200"
          strokeDashoffset="1200"
          rx="16"
          ry="16"
          style={{
            animation: "border-draw 1.2s ease-out forwards",
          }}
        />
      </svg>

      <div className="p-6 relative z-10" style={{ boxShadow: `inset 0 0 60px ${colors.glow}` }}>
        <div className="flex items-center justify-between mb-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--text-tertiary)] mb-1">
              Risk Assessment
            </p>
            <h3 className="text-base font-semibold text-[var(--text-primary)]">
              {prediction.vehicle_id} — Route {prediction.route}
            </h3>
          </div>
          <div className="flex items-center gap-2">
            <RiskBadge level={level} />
            <ConfidenceBadge confidence={prediction.confidence} />
          </div>
        </div>

        <div className="flex items-end gap-6">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--text-tertiary)] mb-2">
              Risk Score
            </p>
            <div className="text-5xl font-bold" style={{ color: colors.text }}>
              <Odometer value={prediction.risk_score} />
              <span className="text-xl text-[var(--text-tertiary)]">/100</span>
            </div>
          </div>

          <div className="flex-1">
            <div className="h-3 bg-[rgba(47,52,60,0.5)] relative overflow-hidden rounded-full border border-[var(--glass-inner-border)]">
              <motion.div
                initial={{ width: 0 }}
                animate={{ width: `${prediction.risk_score}%` }}
                transition={{ duration: 1.2, ease: [0.16, 1, 0.3, 1] }}
                className="h-full rounded-full"
                style={{
                  background: `linear-gradient(90deg, ${colors.primary}, ${colors.text})`,
                }}
              />
            </div>
            <div className="flex justify-between mt-1.5">
              <span className="text-[10px] text-[var(--risk-green)]">LOW</span>
              <span className="text-[10px] text-[var(--risk-amber)]">MED</span>
              <span className="text-[10px] text-[var(--risk-red)]">HIGH</span>
            </div>
          </div>

          <div className="text-right">
            <p className="text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--text-tertiary)] mb-2">
              Predicted Delay
            </p>
            <div className="text-3xl font-bold font-mono" style={{ color: colors.text }}>
              <Odometer value={prediction.predicted_next_trip_delay_min} decimals={1} />
              <span className="text-sm text-[var(--text-tertiary)]"> min</span>
            </div>
          </div>
        </div>
      </div>
    </motion.div>
  );
}
