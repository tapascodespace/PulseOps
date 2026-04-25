import type { RiskLevel } from "@/lib/colors";
import { riskColors, riskBgClass } from "@/lib/colors";

type RiskBadgeProps = {
  level: RiskLevel;
  className?: string;
};

export function RiskBadge({ level, className = "" }: RiskBadgeProps) {
  const colors = riskColors[level];
  return (
    <span
      className={`inline-flex items-center px-2 py-0.5 text-[10px] font-semibold uppercase tracking-[0.05em] ${riskBgClass(level)} ${className}`}
      style={{ color: colors.text, border: `1px solid ${colors.dim}` }}
    >
      {level}
    </span>
  );
}
