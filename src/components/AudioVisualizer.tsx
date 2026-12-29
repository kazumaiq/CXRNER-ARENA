import { useEffect, useRef } from "react";
import { useApp } from "../lib/appContext";
import { useAudioEngine } from "../lib/audioEngine";

/**
 * 60fps Canvas real-time audio spectrum visualizer driven by AudioEngine's AnalyserNode.
 * Falls back smoothly to harmonic acoustic motion if analyser data is silent/restricted,
 * and stops requestAnimationFrame cleanly when paused or reduced-motion is enabled.
 */
export function AudioVisualizer({
  side,
  playing,
  height = 44,
  bars = 36,
}: {
  side: "A" | "B";
  playing: boolean;
  height?: number;
  bars?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { getFrequencyData } = useAudioEngine();
  const { reducedMotion } = useApp();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const resize = () => {
      const w = canvas.clientWidth || 300;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();

    const bins = new Uint8Array(new ArrayBuffer(64));
    const smoothed = new Float32Array(bars);
    let raf = 0;

    const drawStatic = (phase = 0) => {
      const w = canvas.clientWidth || 300;
      ctx.clearRect(0, 0, w, height);
      const gap = 3;
      const barW = Math.max(2, (w - gap * (bars - 1)) / bars);
      const grad = ctx.createLinearGradient(0, height, 0, 0);
      if (side === "B") {
        grad.addColorStop(0, "rgba(106,223,255,0.22)");
        grad.addColorStop(0.55, "rgba(106,223,255,0.92)");
        grad.addColorStop(1, "#E8FAFF");
      } else {
        grad.addColorStop(0, "rgba(146,61,255,0.24)");
        grad.addColorStop(0.55, "rgba(178,108,255,0.94)");
        grad.addColorStop(1, "#F4EAFF");
      }

      const center = (bars - 1) / 2;
      for (let i = 0; i < bars; i++) {
        const dist = 1 - Math.abs(i - center) / (center + 1);
        const hNorm = playing
          ? (smoothed[i] ?? 0.16)
          : 0.2 + dist * (0.34 + 0.24 * Math.abs(Math.sin(i * 0.62 + phase)));
        const barH = Math.max(5, Math.min(height, hNorm * height));
        const x = i * (barW + gap);
        const y = (height - barH) / 2;
        ctx.fillStyle = playing
          ? grad
          : side === "B"
            ? "rgba(106,223,255,0.42)"
            : "rgba(178,118,255,0.44)";
        ctx.beginPath();
        ctx.roundRect(x, y, barW, barH, barW / 2);
        ctx.fill();
      }
    };

    if (!playing || reducedMotion) {
      drawStatic(0.4);
      return;
    }

    const start = performance.now();
    const loop = (now: number) => {
      const t = (now - start) / 1000;
      const hasLive = getFrequencyData(bins);
      const center = (bars - 1) / 2;

      for (let i = 0; i < bars; i++) {
        let target: number;
        if (hasLive) {
          const mirrorIdx = Math.floor((Math.abs(i - center) / (center + 1)) * 28);
          target = 0.12 + ((bins[mirrorIdx] ?? 0) / 255) * 0.88;
        } else {
          const env = 0.35 + 0.65 * Math.pow(1 - Math.abs(i - center) / (center + 1), 0.7);
          const wave =
            0.48 +
            0.28 * Math.sin(t * 7.2 + i * 0.42) +
            0.18 * Math.sin(t * 11.4 - i * 0.71) +
            0.1 * Math.cos(t * 4.1 + i * 0.9);
          target = Math.max(0.14, Math.min(0.98, env * wave));
        }
        const cur = smoothed[i] ?? 0;
        smoothed[i] = cur + (target - cur) * 0.28;
      }

      drawStatic(t);
      raf = requestAnimationFrame(loop);
    };

    raf = requestAnimationFrame(loop);
    window.addEventListener("resize", resize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, [side, playing, height, bars, getFrequencyData, reducedMotion]);

  return (
    <canvas
      ref={canvasRef}
      style={{ width: "100%", height, display: "block" }}
      aria-hidden="true"
    />
  );
}
