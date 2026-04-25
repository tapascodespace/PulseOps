"use client";

import { useEffect, useState } from "react";

const CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789!@#$%^&*";

type TextDecipherProps = {
  text: string;
  duration?: number;
  className?: string;
};

export function TextDecipher({
  text,
  duration = 300,
  className = "",
}: TextDecipherProps) {
  const [displayed, setDisplayed] = useState(text);

  useEffect(() => {
    const len = text.length;
    const startTime = performance.now();
    let raf: number;

    function tick(now: number) {
      const elapsed = now - startTime;
      const progress = Math.min(elapsed / duration, 1);
      const resolved = Math.floor(progress * len);

      const chars = text.split("").map((char, i) => {
        if (i < resolved) return char;
        if (char === " ") return " ";
        return CHARS[Math.floor(Math.random() * CHARS.length)];
      });
      setDisplayed(chars.join(""));

      if (progress < 1) raf = requestAnimationFrame(tick);
    }

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [text, duration]);

  return <span className={className}>{displayed}</span>;
}
