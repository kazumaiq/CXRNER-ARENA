import { useEffect, useRef } from "react";
import { useApp } from "../lib/appContext";
import { useAudioEngine } from "../lib/audioEngine";

export function AudioVisualizer({ side, playing, height = 72 }: {
  side: "A" | "B"; playing: boolean; height?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const { getFrequencyData } = useAudioEngine();
  const { theme, reducedMotion, graphicsQuality } = useApp();

  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const low = graphicsQuality === "low";
    const animate = playing && !reducedMotion && !matchMedia("(prefers-reduced-motion: reduce)").matches;
    const bins = new Uint8Array(low ? 40 : 64);
    const wave = new Uint8Array(512);
    const levels = new Float32Array(bins.length);
    const baseline = new Float32Array(bins.length);
    const peaks = new Float32Array(bins.length);
    const css = getComputedStyle(canvas);
    const token = (key: string) => css.getPropertyValue("--" + key).trim();
    const color = token(side === "A" ? "orb" : "ice");
    const accent = token(side === "A" ? "glow" : "ice");
    let raf = 0, last = 0, width = 0;
    let fill: CanvasGradient, halo: CanvasGradient;
    const draw = (now: number) => {
      if (animate) raf = requestAnimationFrame(draw);
      if (animate && now - last < (low ? 32 : 15)) return;
      const dt = Math.min(65, now - last || 17);
      last = now;
      const live = animate && getFrequencyData(bins, wave);
      ctx.clearRect(0, 0, width, height);
      const mid = height * .54;
      const step = width / bins.length;
      const bass = live ? Math.max(...bins.subarray(0, 6)) / 255 : 0;
      ctx.globalAlpha = .1 + bass * .27;
      ctx.fillStyle = halo;
      ctx.fillRect(0, 0, width, height);
      ctx.globalAlpha = 1;
      for (let i = 0; i < bins.length; i++) {
        const energy = live ? bins[i]! / 255 : 0;
        // A slow local baseline accentuates real transients without amplifying silence.
        const average = baseline[i]! + (energy - baseline[i]!) * (1 - Math.exp(-dt / 400));
        baseline[i] = average;
        const target = Math.min(1,energy ** 1.5 + Math.max(0,energy-average) * 1.25);
        const prev = levels[i]!;
        const level = live ? prev + (target - prev) * (1 - Math.exp(-dt / (target > prev ? 15 : 96))) : 0;
        levels[i] = level;
        const peak = peaks[i] = Math.max(level, peaks[i]! - dt * .00145);
        const x = step * (i + .5);
        const amp = animate ? level : (.08 + .17 * Math.abs(Math.sin(i * .38) * Math.sin(i * .17)));
        const size = 1.3 + amp * (mid - 6);
        ctx.fillStyle = fill;
        ctx.beginPath();
        ctx.roundRect(x - step * .32, mid - size, step * .64, size * 1.83, 2);
        ctx.fill();
        if (peak > .08) {
          ctx.fillStyle = color;
          ctx.fillRect(x - step * .34, mid - peak * (mid - 6) - 5, step * .68, 1.5);
        }
      }
      if (live && !low) {
        ctx.strokeStyle = "#ffffffcd";
        ctx.shadowBlur = 5;
        ctx.shadowColor = color;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (let i = 0; i < wave.length; i += 2) {
          ctx.lineTo(width * i / (wave.length - 2), mid + (wave[i]! - 128) * height / 462);
        }
        ctx.stroke();
        ctx.shadowBlur = 0;
      }
    };
    const resize = () => {
      cancelAnimationFrame(raf);
      const dpr = Math.min(low ? 1 : 2, devicePixelRatio || 1);
      width = canvas.clientWidth || 320;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      halo = ctx.createRadialGradient(width/2,height/2,0,width/2,height/2,width/2);
      halo.addColorStop(0, accent);
      halo.addColorStop(1,"transparent");
      fill = ctx.createLinearGradient(0, 0, 0, height);
      fill.addColorStop(0, "transparent");
      fill.addColorStop(.26, accent);
      fill.addColorStop(.46, color);
      fill.addColorStop(.54, "#fff");
      fill.addColorStop(.66, color);
      fill.addColorStop(1, "transparent");
      last = 0;
      draw(performance.now());
    };
    const observer = new ResizeObserver(resize);
    observer.observe(canvas);
    return () => { observer.disconnect(); cancelAnimationFrame(raf); };
  }, [side, playing, height, theme, getFrequencyData, reducedMotion, graphicsQuality]);

  return <canvas ref={canvasRef} className="spectrum" style={{width:"100%",height,display:"block"}} aria-hidden="true"/>;
}
