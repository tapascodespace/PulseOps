"use client";

import { motion } from "framer-motion";
import type { Factor } from "@/lib/api";

type FactorListProps = {
  factors: Factor[];
};

const severityColor = {
  low: "var(--risk-green)",
  medium: "var(--risk-amber)",
  high: "var(--risk-red)",
};

export function FactorList({ factors }: FactorListProps) {
  const sorted = [...factors].sort(
    (a, b) => Math.abs(b.impact_min) - Math.abs(a.impact_min)
  );

  return (
    <div className="space-y-2">
      <p className="text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--text-tertiary)]">
        Contributing Factors
      </p>
      {sorted.map((factor, i) => (
        <motion.div
          key={factor.code}
          initial={{ opacity: 0, x: -20 }}
          animate={{ opacity: 1, x: 0 }}
          transition={{
            duration: 0.3,
            delay: 0.1 * i,
            ease: [0.16, 1, 0.3, 1],
          }}
          className="flex items-center gap-3 py-2 px-3 glass-inner backdrop-blur-[12px] rounded-[10px]"
        >
          <div
            className="w-1 h-8 shrink-0"
            style={{ backgroundColor: severityColor[factor.severity] }}
          />
          <div className="flex-1">
            <p className="text-[13px] font-medium text-[var(--text-primary)]">
              {factor.label}
            </p>
            <p className="text-[11px] text-[var(--text-tertiary)] font-mono">
              {factor.code}
            </p>
          </div>
          <div className="text-right">
            <p
              className="text-base font-bold font-mono"
              style={{ color: severityColor[factor.severity] }}
            >
              +{factor.impact_min} min
            </p>
            <p className="text-[10px] uppercase tracking-[0.05em]" style={{ color: severityColor[factor.severity] }}>
              {factor.severity}
            </p>
          </div>
        </motion.div>
      ))}
    </div>
  );
}
