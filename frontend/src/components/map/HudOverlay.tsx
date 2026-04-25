"use client";

import React, { useEffect, useState } from "react";
import {
  VIZ_MODE_ORDER,
  VIZ_MODE_LABELS,
  type VisualizationMode,
} from "@/lib/map-data";
import type { DecisionResponse } from "@/lib/api";
import type { RiskLevel } from "@/lib/colors";
import { riskColors } from "@/lib/colors";

type Props = {
  currentMode: VisualizationMode;
  onModeChange: (mode: VisualizationMode) => void;
  decision: DecisionResponse | null;
  flythroughDone: boolean;
};

export function HudOverlay({ currentMode, onModeChange, decision, flythroughDone }: Props) {
  const [clock, setClock] = useState("");

  useEffect(() => {
    function tick() {
      const d = new Date();
      const h = String(d.getUTCHours()).padStart(2, "0");
      const m = String(d.getUTCMinutes()).padStart(2, "0");
      const s = String(d.getUTCSeconds()).padStart(2, "0");
      setClock(`${h}:${m}:${s} UTC`);
    }
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, []);

  return (
    <>
      {/* ── Subtle corner marks ── */}
      <CornerMark position="top-left" />
      <CornerMark position="top-right" />
      <CornerMark position="bottom-left" />
      <CornerMark position="bottom-right" />

      {/* ── Top bar — minimal ── */}
      <div className="absolute top-0 left-0 right-0 z-30 pointer-events-none">
        <div className="flex items-center justify-between px-8 py-3">
          {/* Left: System identity */}
          <div className="flex items-center gap-4 pointer-events-auto">
            <div className="flex items-center gap-2">
              <span className="w-[5px] h-[5px] rounded-full bg-[var(--accent-gold)] animate-led-pulse" />
              <span className="text-[10px] font-mono uppercase tracking-[0.2em] text-[var(--accent-gold)]">
                PULSEOPS
              </span>
            </div>
            <span className="text-[10px] font-mono text-[var(--text-muted)] tracking-[0.1em]">
              {clock}
            </span>
          </div>

          {/* Center: Current mode label */}
          <div className="flex items-center gap-2">
            <span className="w-6 h-px bg-[var(--accent-gold-dim)]" />
            <span className="text-[10px] font-mono font-medium tracking-[0.25em] text-[var(--accent-gold)]">
              {VIZ_MODE_LABELS[currentMode]}
            </span>
            <span className="w-6 h-px bg-[var(--accent-gold-dim)]" />
          </div>

          {/* Right: Status */}
          <div className="flex items-center gap-4">
            {decision && (
              <>
                <span className="text-[9px] font-mono tracking-[0.15em] text-[var(--text-muted)]">
                  LIVE
                </span>
                <span
                  className="text-[10px] font-mono font-medium tracking-[0.1em]"
                  style={{ color: riskColors[decision.prediction.risk_level as RiskLevel].primary }}
                >
                  RISK {decision.prediction.risk_score}/100
                </span>
              </>
            )}
          </div>
        </div>
        {/* Top edge line */}
        <div className="h-px mx-8" style={{ background: "linear-gradient(90deg, transparent, var(--accent-gold-dim), transparent)", opacity: 0.4 }} />
      </div>

      {/* ── Mode selector (right side) ── */}
      {flythroughDone && (
        <div className="absolute right-6 top-1/2 -translate-y-1/2 z-30 flex flex-col gap-0.5">
          {VIZ_MODE_ORDER.map((mode) => {
            const active = currentMode === mode;
            return (
              <button
                key={mode}
                onClick={() => onModeChange(mode)}
                className="group flex items-center gap-3 px-3 py-1.5 transition-all duration-500"
                style={{
                  borderLeft: active ? "1px solid var(--accent-gold)" : "1px solid transparent",
                }}
              >
                <span
                  className="w-[4px] h-[4px] rounded-full transition-all duration-500"
                  style={{
                    backgroundColor: active ? "var(--accent-gold)" : "var(--surface-4)",
                    boxShadow: active ? "0 0 6px var(--accent-gold-glow)" : "none",
                  }}
                />
                <span
                  className="text-[8px] font-mono uppercase tracking-[0.15em] transition-colors duration-500"
                  style={{
                    color: active ? "var(--accent-gold)" : "var(--text-muted)",
                  }}
                >
                  {VIZ_MODE_LABELS[mode]}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* ── Bottom info cards — separated glass cards like video reference ── */}
      {flythroughDone && decision && (
        <div className="absolute bottom-0 left-0 right-0 z-30 pointer-events-none">
          <div className="flex items-stretch justify-center gap-3 mx-6 mb-3">
            <HudGlassCard>
              <InfoTag label="BUS" value={decision.vehicle.label} />
              <InfoTag label="ROUTE" value={decision.vehicle.route} />
            </HudGlassCard>
            <HudGlassCard>
              <InfoTag label="DELAY" value={`${decision.vehicle.current_delay_min}M`} />
              <InfoTag label="HEADWAY" value={`${decision.vehicle.actual_headway_min}/${decision.vehicle.planned_headway_min}M`} />
            </HudGlassCard>
            <HudGlassCard>
              <InfoTag label="WEATHER" value={decision.route_context.weather_condition.toUpperCase()} />
              <InfoTag label="CONGESTION" value={`+${decision.route_context.congestion_delay_min}M`} />
              {decision.route_context.incident_active && (
                <InfoTag label="INCIDENT" value="ACTIVE" highlight />
              )}
            </HudGlassCard>
          </div>
        </div>
      )}

      {/* ── Route callout box (appears on map after flythrough) ── */}
      {flythroughDone && decision && (
        <div
          className="absolute top-14 left-6 z-30"
          style={{ maxWidth: 280 }}
        >
          {/* Travel time / route info callout — like the reference image */}
          <div
            className="relative p-4"
            style={{
              background: "rgba(17,20,24,0.65)",
              backdropFilter: "blur(16px)",
              WebkitBackdropFilter: "blur(16px)",
              border: "1px solid rgba(212,165,116,0.15)",
              borderRadius: "12px",
              boxShadow: "0 4px 24px rgba(0,0,0,0.4), 0 0 16px rgba(212,165,116,0.06)",
            }}
          >
            <div className="flex items-center gap-2 mb-3">
              {/* Eye icon */}
              <div
                className="w-7 h-7 flex items-center justify-center rounded-full"
                style={{ background: "rgba(212,165,116,0.12)", border: "1px solid rgba(212,165,116,0.25)" }}
              >
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--accent-gold)" strokeWidth="1.5" strokeLinecap="round">
                  <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8S1 12 1 12z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </div>
              <div>
                <span className="text-[8px] font-mono uppercase tracking-[0.2em] text-[var(--text-muted)]">
                  ACTIVE MONITORING
                </span>
              </div>
              <span className="flex-1 h-px bg-[var(--surface-4)]" />
            </div>

            {/* Bus label large */}
            <div className="flex items-baseline gap-2 mb-1">
              <span
                className="w-2 h-2 rounded-full animate-heartbeat"
                style={{
                  backgroundColor: riskColors[decision.prediction.risk_level as RiskLevel].primary,
                }}
              />
              <span className="text-[15px] font-medium tracking-[0.04em] text-[var(--text-primary)]">
                {decision.vehicle.label}
              </span>
              <span className="text-[11px] font-mono text-[var(--text-tertiary)] tracking-[0.08em]">
                Route {decision.vehicle.route}
              </span>
            </div>

            <p className="text-[10px] text-[var(--text-muted)] tracking-[0.05em] mb-3 ml-4">
              {decision.route_context.congestion_segment}
            </p>

            {/* Stats row — like reference image resource bars */}
            <div className="flex items-center gap-4 ml-4">
              <StatBar label="RISK" value={`${decision.prediction.risk_score}`} color={riskColors[decision.prediction.risk_level as RiskLevel].primary} />
              <StatBar label="DELAY" value={`${decision.prediction.predicted_next_trip_delay_min}M`} color="var(--accent-gold)" />
              <StatBar label="CONF" value={decision.prediction.confidence.toUpperCase()} color="var(--accent-gold-dim)" />
            </div>
          </div>

          {/* Connector line down (like reference image) */}
          <div className="ml-6 w-px h-4" style={{ background: "linear-gradient(180deg, rgba(212,165,116,0.3), transparent)" }} />
        </div>
      )}

      {/* ── Entrance overlay (during flythrough) ── */}
      {!flythroughDone && (
        <div className="absolute inset-0 z-40 flex items-center justify-center pointer-events-none">
          <div className="text-center">
            <p className="text-[9px] font-mono tracking-[0.4em] text-[var(--accent-gold-dim)] mb-3">
              INITIALIZING
            </p>
            <p className="text-[28px] font-light tracking-[0.12em] text-[var(--text-primary)]" style={{ fontFamily: "var(--font-sans)" }}>
              THE NETWORK AWAKENS
            </p>
            <p className="text-[9px] font-mono text-[var(--text-muted)] mt-3 tracking-[0.25em]">
              MAPPING OPERATIONS INTELLIGENCE
            </p>
            {/* Warm glow behind text */}
            <div
              className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[400px] h-[100px] -z-10"
              style={{ background: "radial-gradient(ellipse, rgba(212,165,116,0.06) 0%, transparent 70%)" }}
            />
          </div>
        </div>
      )}

      {/* ── Ambient warm particles ── */}
      {flythroughDone && (
        <div className="absolute inset-0 z-10 pointer-events-none overflow-hidden">
          {Array.from({ length: 8 }).map((_, i) => (
            <div
              key={i}
              className="absolute rounded-full"
              style={{
                width: 2 + (i % 3),
                height: 2 + (i % 3),
                left: `${10 + i * 11}%`,
                bottom: `${5 + (i * 7) % 40}%`,
                background: "var(--accent-gold)",
                opacity: 0.15 + (i % 3) * 0.1,
                animation: `warm-particle-drift ${5 + i * 0.8}s ease-in-out infinite`,
                animationDelay: `${i * 0.7}s`,
              }}
            />
          ))}
        </div>
      )}
    </>
  );
}

// ── Sub-components ──

function CornerMark({ position }: { position: "top-left" | "top-right" | "bottom-left" | "bottom-right" }) {
  const posClass = {
    "top-left": "top-2 left-2",
    "top-right": "top-2 right-2",
    "bottom-left": "bottom-2 left-2",
    "bottom-right": "bottom-2 right-2",
  }[position];

  const transform = {
    "top-left": "",
    "top-right": "scale(-1, 1)",
    "bottom-left": "scale(1, -1)",
    "bottom-right": "scale(-1, -1)",
  }[position];

  return (
    <div className={`absolute ${posClass} z-30 pointer-events-none`}>
      <svg width="20" height="20" viewBox="0 0 20 20" style={{ transform, opacity: 0.25 }}>
        <path d="M 0 20 L 0 0 L 20 0" fill="none" stroke="var(--accent-gold)" strokeWidth="1" />
        <circle cx="0" cy="0" r="1.5" fill="var(--accent-gold)" />
      </svg>
    </div>
  );
}

function HudGlassCard({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="flex items-center gap-4 px-5 py-3 rounded-[14px]"
      style={{
        background: "rgba(17,20,24,0.7)",
        backdropFilter: "blur(20px)",
        WebkitBackdropFilter: "blur(20px)",
        border: "1px solid rgba(212,165,116,0.12)",
        boxShadow: "0 4px 24px rgba(0,0,0,0.35), 0 0 16px rgba(212,165,116,0.04)",
      }}
    >
      {children}
    </div>
  );
}

function InfoTag({ label, value, highlight }: { label: string; value: string; highlight?: boolean }) {
  return (
    <div className="flex items-center gap-2">
      <span className="text-[8px] font-mono uppercase tracking-[0.12em] text-[var(--text-muted)]">
        {label}
      </span>
      <span
        className={`text-[11px] font-mono tracking-[0.04em] ${highlight ? "text-[var(--risk-red-text)] font-medium" : "text-[var(--accent-gold-bright)]"}`}
      >
        {value}
      </span>
    </div>
  );
}

function StatBar({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div className="flex flex-col items-start gap-0.5">
      <span className="text-[7px] font-mono uppercase tracking-[0.15em] text-[var(--text-muted)]">{label}</span>
      <div className="flex items-center gap-1.5">
        <span className="w-3 h-px" style={{ backgroundColor: color, opacity: 0.6 }} />
        <span className="text-[13px] font-mono font-medium" style={{ color }}>{value}</span>
      </div>
    </div>
  );
}
