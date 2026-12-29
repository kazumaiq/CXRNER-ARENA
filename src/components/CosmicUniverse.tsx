import { useEffect, useRef } from "react";
import type { GraphicsQuality } from "../../shared/types";
import { useApp } from "../lib/appContext";

interface Star {
  x: number;
  y: number;
  z: number; // parallax depth 0.15..1.0
  r: number;
  phase: number;
  speed: number;
  tint: string;
}

interface Dust {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  hue: "a" | "b" | "w";
}

interface Meteor {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
}

function seededRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(1664525, s) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/**
 * Persistent full-viewport animated cosmic universe canvas.
 * Mounted once outside <Routes> so page transitions never restart or flicker the backdrop.
 */
export function CosmicUniverse() {
  const { ambientMode, reducedMotion, graphicsQuality, autoLowerQuality } = useApp();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ambientRef = useRef(ambientMode);
  const qualityRef = useRef<GraphicsQuality>(graphicsQuality);
  const reducedRef = useRef(reducedMotion);

  ambientRef.current = ambientMode;
  qualityRef.current = graphicsQuality;
  reducedRef.current = reducedMotion;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) return;

    const nebulaCanvas = document.createElement("canvas");
    const nCtx = nebulaCanvas.getContext("2d");

    let w = 0;
    let h = 0;
    let dpr = 1;
    let stars: Star[] = [];
    let dust: Dust[] = [];
    let meteor: Meteor | null = null;
    let scrollY = window.scrollY || 0;
    let smoothScroll = scrollY;
    let rafId = 0;
    let lastTime = performance.now();
    let fpsFrames = 0;
    let fpsAccMs = 0;
    let lowFpsHits = 0;

    const rng = seededRandom(202701);

    const buildNebulaCache = () => {
      if (!nCtx || w === 0 || h === 0) return;
      const scale = 0.5;
      nebulaCanvas.width = Math.max(1, Math.floor(w * scale));
      nebulaCanvas.height = Math.max(1, Math.floor(h * scale));
      const nw = nebulaCanvas.width;
      const nh = nebulaCanvas.height;

      const bg = nCtx.createLinearGradient(0, 0, nw * 0.4, nh);
      bg.addColorStop(0, "#070411");
      bg.addColorStop(0.5, "#04030A");
      bg.addColorStop(1, "#020207");
      nCtx.fillStyle = bg;
      nCtx.fillRect(0, 0, nw, nh);

      const blobs: Array<{ x: number; y: number; r: number; c0: string; c1: string }> = [
        { x: nw * 0.18, y: nh * 0.16, r: nw * 0.72, c0: "rgba(146, 61, 255, 0.28)", c1: "rgba(68, 22, 130, 0)" },
        { x: nw * 0.88, y: nh * 0.28, r: nw * 0.62, c0: "rgba(64, 188, 255, 0.20)", c1: "rgba(14, 48, 92, 0)" },
        { x: nw * 0.48, y: nh * 0.62, r: nw * 0.68, c0: "rgba(98, 44, 210, 0.16)", c1: "rgba(24, 10, 56, 0)" },
        { x: nw * 0.12, y: nh * 0.88, r: nw * 0.55, c0: "rgba(106, 223, 255, 0.14)", c1: "rgba(10, 20, 48, 0)" },
      ];
      for (const b of blobs) {
        const g = nCtx.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
        g.addColorStop(0, b.c0);
        g.addColorStop(1, b.c1);
        nCtx.fillStyle = g;
        nCtx.fillRect(0, 0, nw, nh);
      }
    };

    const initParticles = () => {
      const q = qualityRef.current;
      const starCount = q === "low" ? 42 : q === "medium" ? 88 : 148;
      const dustCount = q === "low" ? 0 : q === "medium" ? 14 : 26;
      const tints = ["#FFFFFF", "#E2D6FF", "#BFEFFF", "#FFDDF2"];

      stars = Array.from({ length: starCount }, () => ({
        x: rng() * w,
        y: rng() * h,
        z: 0.18 + rng() * 0.82,
        r: 0.55 + rng() * 1.45,
        phase: rng() * Math.PI * 2,
        speed: 0.4 + rng() * 1.6,
        tint: tints[Math.floor(rng() * tints.length)]!,
      }));

      dust = Array.from({ length: dustCount }, () => ({
        x: rng() * w,
        y: rng() * h,
        vx: (rng() - 0.5) * 9,
        vy: -5 - rng() * 11,
        r: 0.9 + rng() * 2.1,
        alpha: 0.14 + rng() * 0.28,
        hue: rng() > 0.55 ? "b" : rng() > 0.2 ? "a" : "w",
      }));
    };

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, qualityRef.current === "high" ? 2 : 1.25);
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      buildNebulaCache();
      initParticles();
    };

    const onScroll = () => {
      scrollY = window.scrollY || 0;
    };

    const drawStatic = () => {
      if (nebulaCanvas.width > 0) {
        ctx.drawImage(nebulaCanvas, 0, 0, w, h);
      } else {
        ctx.fillStyle = "#04030A";
        ctx.fillRect(0, 0, w, h);
      }
      for (const s of stars) {
        ctx.globalAlpha = 0.28 + s.z * 0.42;
        ctx.fillStyle = s.tint;
        ctx.beginPath();
        ctx.arc(s.x, s.y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };

    const drawFrame = (now: number) => {
      if (document.hidden) {
        lastTime = now;
        rafId = requestAnimationFrame(drawFrame);
        return;
      }

      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      const frameMs = now - lastTime;
      lastTime = now;

      // Rolling FPS monitor — gracefully step down if device sustains < 42 fps
      if (qualityRef.current === "high" && !reducedRef.current && frameMs < 200) {
        fpsFrames++;
        fpsAccMs += frameMs;
        if (fpsAccMs >= 2500) {
          const avgFps = (fpsFrames * 1000) / fpsAccMs;
          fpsFrames = 0;
          fpsAccMs = 0;
          if (avgFps < 40) {
            lowFpsHits++;
            if (lowFpsHits >= 2) {
              autoLowerQuality();
            }
          } else {
            lowFpsHits = 0;
          }
        }
      }

      if (reducedRef.current || qualityRef.current === "low") {
        drawStatic();
        return;
      }

      smoothScroll += (scrollY - smoothScroll) * Math.min(1, dt * 7);

      // Base cached nebula
      ctx.drawImage(nebulaCanvas, 0, 0, w, h);

      // Dynamic ambient energy wash tuned to current game state
      const mode = ambientRef.current;
      const t = now * 0.00025;
      const gx = mode === "a" ? w * 0.22 : mode === "b" ? w * 0.78 : w * (0.5 + Math.sin(t) * 0.14);
      const gy = mode === "throne" ? h * 0.18 : h * (0.22 + Math.cos(t * 0.9) * 0.06);
      const color =
        mode === "a"
          ? "rgba(146, 61, 255, 0.24)"
          : mode === "b"
            ? "rgba(106, 223, 255, 0.21)"
            : mode === "reveal"
              ? "rgba(248, 247, 252, 0.16)"
              : mode === "throne"
                ? "rgba(245, 206, 117, 0.18)"
                : "rgba(146, 61, 255, 0.14)";
      const wash = ctx.createRadialGradient(gx, gy, 0, gx, gy, Math.max(w, h) * 0.62);
      wash.addColorStop(0, color);
      wash.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = wash;
      ctx.fillRect(0, 0, w, h);

      // 3-layer parallax starfield
      const tSec = now * 0.001;
      for (const s of stars) {
        const py = (s.y - smoothScroll * s.z * 0.18) % h;
        const wrapY = py < 0 ? py + h : py;
        const twinkle = 0.55 + 0.45 * Math.sin(tSec * s.speed + s.phase);
        ctx.globalAlpha = Math.min(1, (0.2 + s.z * 0.6) * twinkle);
        ctx.fillStyle = s.tint;
        ctx.beginPath();
        ctx.arc(s.x, wrapY, s.r * (0.85 + 0.25 * twinkle), 0, Math.PI * 2);
        ctx.fill();
      }

      // Slowly rising cosmic stardust
      for (const d of dust) {
        d.x += d.vx * dt;
        d.y += d.vy * dt;
        if (d.y < -10) {
          d.y = h + 10;
          d.x = Math.random() * w;
        }
        if (d.x < -10) d.x = w + 10;
        if (d.x > w + 10) d.x = -10;
        ctx.globalAlpha = d.alpha * (0.65 + 0.35 * Math.sin(tSec * 1.4 + d.x * 0.02));
        ctx.fillStyle = d.hue === "b" ? "#7CE8FF" : d.hue === "a" ? "#C59BFF" : "#F8F7FC";
        ctx.beginPath();
        ctx.arc(d.x, d.y, d.r, 0, Math.PI * 2);
        ctx.fill();
      }

      // Rare delicate shooting star in high quality
      if (qualityRef.current === "high") {
        if (!meteor && Math.random() < dt * 0.16) {
          meteor = {
            x: Math.random() * w * 0.75,
            y: Math.random() * h * 0.32,
            vx: 380 + Math.random() * 140,
            vy: 150 + Math.random() * 80,
            life: 0,
            maxLife: 0.65,
          };
        }
        if (meteor) {
          meteor.life += dt;
          meteor.x += meteor.vx * dt;
          meteor.y += meteor.vy * dt;
          const p = 1 - meteor.life / meteor.maxLife;
          if (p <= 0) {
            meteor = null;
          } else {
            ctx.globalAlpha = p * 0.6;
            const mg = ctx.createLinearGradient(
              meteor.x,
              meteor.y,
              meteor.x - meteor.vx * 0.16,
              meteor.y - meteor.vy * 0.16
            );
            mg.addColorStop(0, "#FFFFFF");
            mg.addColorStop(0.4, "rgba(106, 223, 255, 0.7)");
            mg.addColorStop(1, "rgba(146, 61, 255, 0)");
            ctx.strokeStyle = mg;
            ctx.lineWidth = 1.6;
            ctx.beginPath();
            ctx.moveTo(meteor.x, meteor.y);
            ctx.lineTo(meteor.x - meteor.vx * 0.16, meteor.y - meteor.vy * 0.16);
            ctx.stroke();
          }
        }
      }

      ctx.globalAlpha = 1;
      rafId = requestAnimationFrame(drawFrame);
    };

    resize();
    window.addEventListener("resize", resize);
    window.addEventListener("scroll", onScroll, { passive: true });
    if (reducedRef.current || qualityRef.current === "low") {
      drawStatic();
    } else {
      rafId = requestAnimationFrame(drawFrame);
    }

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("resize", resize);
      window.removeEventListener("scroll", onScroll);
    };
  }, [graphicsQuality, reducedMotion, autoLowerQuality]);

  return (
    <canvas
      ref={canvasRef}
      id="cxrner-cosmic-universe"
      aria-hidden="true"
      style={{
        position: "fixed",
        inset: 0,
        width: "100vw",
        height: "100vh",
        zIndex: 0,
        pointerEvents: "none",
        display: "block",
      }}
    />
  );
}
