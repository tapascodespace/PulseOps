"use client";

import { useEffect, useRef, useState } from "react";

type OdometerProps = {
  value: number;
  decimals?: number;
  suffix?: string;
  className?: string;
};

function DigitColumn({ digit }: { digit: number }) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (ref.current) {
      ref.current.style.transform = `translateY(-${digit * 10}%)`;
    }
  }, [digit]);

  return (
    <span className="odometer-digit">
      <div
        ref={ref}
        className="odometer-digit-inner"
        style={{ display: "flex", flexDirection: "column" }}
      >
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => (
          <span key={n} style={{ height: "1em", lineHeight: "1" }}>
            {n}
          </span>
        ))}
      </div>
    </span>
  );
}

export function Odometer({
  value,
  decimals = 0,
  suffix = "",
  className = "",
}: OdometerProps) {
  const [displayed, setDisplayed] = useState(0);

  useEffect(() => {
    const duration = 800;
    const start = displayed;
    const diff = value - start;
    if (diff === 0) return;

    const startTime = performance.now();
    let raf: number;

    function tick(now: number) {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const current = start + diff * eased;
      setDisplayed(current);
      if (progress < 1) raf = requestAnimationFrame(tick);
    }

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  const formatted = decimals > 0 ? displayed.toFixed(decimals) : Math.round(displayed).toString();
  const digits = formatted.split("");

  return (
    <span className={`font-mono inline-flex items-baseline ${className}`}>
      {digits.map((char, i) =>
        char === "." ? (
          <span key={`dot-${i}`}>.</span>
        ) : (
          <DigitColumn key={`d-${i}`} digit={parseInt(char, 10)} />
        )
      )}
      {suffix && (
        <span className="text-[var(--text-secondary)] ml-0.5">{suffix}</span>
      )}
    </span>
  );
}
