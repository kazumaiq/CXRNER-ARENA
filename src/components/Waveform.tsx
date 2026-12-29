import { useRef, type PointerEvent } from "react";
import { triggerHaptic } from "../lib/telegram";

export function Waveform({
  peaks,
  progress,
  side,
  onSeek,
}: {
  peaks: number[];
  progress: number;
  side: "A" | "B";
  onSeek?: (ratio: number) => void;
}) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);

  const safePeaks =
    peaks.length > 0
      ? peaks
      : Array.from(
          { length: 52 },
          (_, i) => 0.2 + 0.56 * Math.abs(Math.sin(i * 0.42 + 0.3) * Math.cos(i * 0.14))
        );
  const activeColor = side === "B" ? "var(--ice)" : "var(--glow)";
  const activeBright = side === "B" ? "#D6F8FF" : "#EBD9FF";

  const seekAtClientX = (clientX: number) => {
    if (!onSeek || !trackRef.current) return;
    const rect = trackRef.current.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    onSeek(ratio);
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!onSeek) return;
    draggingRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    triggerHaptic("selection");
    seekAtClientX(e.clientX);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    seekAtClientX(e.clientX);
  };

  const handlePointerUp = () => {
    draggingRef.current = false;
  };

  const playheadPct = Math.max(0, Math.min(100, progress * 100));

  return (
    <div
      ref={trackRef}
      role="slider"
      aria-label={`Позиция фрагмента ${side}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(playheadPct)}
      tabIndex={0}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      style={{
        position: "relative",
        display: "flex",
        alignItems: "center",
        gap: 2.5,
        height: 48,
        padding: "0 2px",
        cursor: onSeek ? "pointer" : "default",
        touchAction: "none",
        userSelect: "none",
      }}
    >
      {safePeaks.map((p, idx) => {
        const barRatio = idx / Math.max(1, safePeaks.length - 1);
        const isActive = barRatio <= progress;
        const h = Math.max(16, Math.min(100, Math.round(p * 100)));
        return (
          <span
            key={idx}
            style={{
              flex: 1,
              height: `${h}%`,
              borderRadius: 99,
              background: isActive
                ? `linear-gradient(180deg, ${activeBright} 0%, ${activeColor} 100%)`
                : "rgba(248, 247, 252, 0.16)",
              opacity: isActive ? 1 : 0.72,
              transition: "background 100ms ease",
            }}
          />
        );
      })}

      {/* Luminous chrome playhead cursor */}
      <span
        aria-hidden="true"
        style={{
          position: "absolute",
          top: 2,
          bottom: 2,
          left: `${playheadPct}%`,
          width: 2.5,
          borderRadius: 99,
          background: "#FFFFFF",
          boxShadow: `0 0 10px ${activeColor}, 0 0 3px #FFFFFF`,
          transform: "translateX(-50%)",
          pointerEvents: "none",
        }}
      />
    </div>
  );
}
