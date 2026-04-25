"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { usePulseOpsStore } from "@/stores/pulseops-store";
import { StatusLed } from "@/components/shared/StatusLed";
import { Activity } from "lucide-react";

const navItems = [
  { label: "Live Operations", href: "/" },
  { label: "Prediction", href: "/prediction" },
  { label: "Recommendations", href: "/recommendations" },
  { label: "KPI Dashboard", href: "/dashboard" },
];

export function TopBar() {
  const pathname = usePathname();
  const [time, setTime] = useState("");
  const selectedRoute = usePulseOpsStore((s) => s.selectedRoute);
  const decisionLoading = usePulseOpsStore((s) => s.decisionLoading);
  const decisionError = usePulseOpsStore((s) => s.decisionError);
  const routeVehiclesLoading = usePulseOpsStore((s) => s.routeVehiclesLoading);
  const routeVehiclesError = usePulseOpsStore((s) => s.routeVehiclesError);

  useEffect(() => {
    function tick() {
      setTime(
        new Date().toLocaleTimeString("en-GB", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
          timeZone: "UTC",
        })
      );
    }
    tick();
    const interval = setInterval(tick, 1000);
    return () => clearInterval(interval);
  }, []);

  return (
    <header className="h-12 flex items-center justify-between px-4 glass-strong backdrop-blur-[24px] border-b border-[var(--glass-border)] shrink-0 z-50 rounded-t-[20px]">
      <div className="flex items-center gap-6">
        <div className="flex items-center gap-2">
          <Activity size={18} className="text-[var(--accent-cyan)]" />
          <span className="text-base font-bold text-[var(--text-primary)] tracking-tight">
            PULSE<span className="text-[var(--accent-cyan)]">OPS</span>
          </span>
          <span className="text-[10px] font-semibold text-[var(--text-tertiary)] uppercase tracking-[0.05em] ml-1">
            AI
          </span>
        </div>

        <nav className="flex items-center gap-1">
          {navItems.map((item) => {
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`px-3 py-1.5 text-[13px] font-medium transition-all duration-300 relative rounded-[8px] ${
                  active
                    ? "text-[var(--text-primary)] bg-[rgba(63,166,218,0.12)] nav-glow-active border border-[rgba(63,166,218,0.2)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[rgba(255,255,255,0.06)] border border-transparent"
                }`}
              >
                {item.label}
                {active && (
                  <span className="absolute bottom-0 left-3 right-3 h-0.5 bg-[var(--accent-cyan)]" />
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="flex items-center gap-4">
        <div className="flex items-center gap-3">
          <StatusLed
            status={
              routeVehiclesError
                ? "down"
                : routeVehiclesLoading
                  ? "degraded"
                  : "healthy"
            }
            label="Data Feed"
          />
          <StatusLed
            status={
              decisionError ? "down" : decisionLoading ? "degraded" : "healthy"
            }
            label="AI Engine"
          />
          <StatusLed status="healthy" label="Map Tiles" />
          <StatusLed
            status={
              decisionError ? "down" : decisionLoading ? "degraded" : "healthy"
            }
            label={`Route ${selectedRoute}`}
          />
        </div>
        <span className="font-mono text-[13px] text-[var(--text-secondary)]">
          {time} UTC
        </span>
        <span className="flex items-center gap-1.5 px-2 py-0.5 bg-[rgba(63,166,218,0.12)] text-[var(--accent-cyan)] text-[10px] font-semibold uppercase tracking-[0.05em] rounded-[6px] border border-[rgba(63,166,218,0.2)]">
          <span className="w-1.5 h-1.5 rounded-full bg-[var(--accent-cyan)] animate-led-pulse" />
          LIVE
        </span>
      </div>
    </header>
  );
}
