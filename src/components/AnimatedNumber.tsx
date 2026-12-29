import { useEffect, useRef, useState } from "react";
import { useApp } from "../lib/appContext";

export function AnimatedNumber({
  value,
  durationMs = 620,
  suffix = "",
  className = "",
}: {
  value: number;
  durationMs?: number;
  suffix?: string;
  className?: string;
}) {
  const { reducedMotion } = useApp();
  const [display, setDisplay] = useState(value);
  const fromRef = useRef(value);

  useEffect(() => {
    if (reducedMotion || durationMs <= 0) {
      fromRef.current = value;
      setDisplay(value);
      return;
    }
    const start = performance.now();
    const from = fromRef.current;
    const delta = value - from;
    if (delta === 0) return;

    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / durationMs);
      // Ease-out expo
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t);
      const next = Math.round(from + delta * eased);
      setDisplay(next);
      if (t < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        fromRef.current = value;
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, durationMs, reducedMotion]);

  return (
    <span className={`tabular ${className}`}>
      {display.toLocaleString("ru-RU")}
      {suffix}
    </span>
  );
}
