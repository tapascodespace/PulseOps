"use client";

import { motion } from "framer-motion";
import { Odometer } from "@/components/shared/Odometer";
import type { ReactNode } from "react";

type KpiCardProps = {
  label: string;
  value: number;
  suffix?: string;
  decimals?: number;
  icon: ReactNode;
  delay?: number;
  trend?: "up" | "down" | "flat";
};

export function KpiCard({
  label,
  value,
  suffix = "",
  decimals = 0,
  icon,
  delay = 0,
  trend,
}: KpiCardProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay, ease: [0.16, 1, 0.3, 1] }}
      className="glass glass-lift backdrop-blur-[16px] rounded-[16px] p-5 flex flex-col gap-3"
    >
      <div className="flex items-center justify-between">
        <span className="text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--text-tertiary)]">
          {label}
        </span>
        <span className="text-[var(--text-muted)]">{icon}</span>
      </div>
      <div className="text-3xl font-bold text-[var(--text-primary)]">
        <Odometer value={value} decimals={decimals} suffix={suffix} />
      </div>
      {trend && (
        <span
          className={`text-[11px] font-mono ${
            trend === "up"
              ? "text-[var(--risk-green-text)]"
              : trend === "down"
                ? "text-[var(--risk-red-text)]"
                : "text-[var(--text-tertiary)]"
          }`}
        >
          {trend === "up" ? "▲" : trend === "down" ? "▼" : "—"} vs baseline
        </span>
      )}
    </motion.div>
  );
}
