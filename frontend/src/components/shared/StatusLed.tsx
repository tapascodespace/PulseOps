"use client";

type StatusLedProps = {
  status: "healthy" | "degraded" | "down";
  label: string;
};

const statusConfig = {
  healthy: { color: "#32A467", shadow: "0 0 6px rgba(50,164,103,0.6)" },
  degraded: { color: "#EC9A3C", shadow: "0 0 6px rgba(236,154,60,0.6)" },
  down: { color: "#E76A6E", shadow: "0 0 6px rgba(231,106,110,0.6)" },
};

export function StatusLed({ status, label }: StatusLedProps) {
  const cfg = statusConfig[status];
  return (
    <div className="flex items-center gap-1.5">
      <div
        className={`w-1.5 h-1.5 rounded-full ${status === "healthy" ? "animate-led-pulse" : ""}`}
        style={{ backgroundColor: cfg.color, boxShadow: cfg.shadow }}
      />
      <span className="text-[10px] font-semibold uppercase tracking-[0.05em] text-[var(--text-tertiary)]">
        {label}
      </span>
    </div>
  );
}
