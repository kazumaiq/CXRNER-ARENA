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
  const safePeaks = peaks.length > 0 ? peaks : Array.from({ length: 48 }, (_, i) => 0.22 + 0.52 * Math.abs(Math.sin(i * 0.43)));
  const activeColor = side === "B" ? "#6ADFFF" : "#923DFF";

  return (
    <div
      role="slider"
      aria-label={`Позиция фрагмента ${side}`}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress * 100)}
      tabIndex={0}
      onClick={(e) => {
        if (!onSeek) return;
        const rect = e.currentTarget.getBoundingClientRect();
        const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
        onSeek(ratio);
      }}
      style={{
        display: "flex",
        alignItems: "center",
        gap: 2.5,
        height: 44,
        padding: "0 2px",
        cursor: onSeek ? "pointer" : "default",
      }}
    >
      {safePeaks.map((p, idx) => {
        const barRatio = idx / Math.max(1, safePeaks.length - 1);
        const isActive = barRatio <= progress;
        const h = Math.max(14, Math.min(100, Math.round(p * 100)));
        return (
          <span
            key={idx}
            style={{
              flex: 1,
              height: `${h}%`,
              borderRadius: 99,
              background: isActive ? activeColor : "rgba(248, 247, 252, 0.16)",
              opacity: isActive ? 1 : 0.72,
              transition: "background 120ms ease",
            }}
          />
        );
      })}
    </div>
  );
}
