export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <span className="mark-sheen" style={{ gap: 9 }}>
      <svg width="26" height="26" viewBox="0 0 32 32" fill="none" aria-hidden="true">
        <defs>
          <linearGradient id="bm-ring" x1="0" y1="0" x2="32" y2="32" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#923DFF" />
            <stop offset="50%" stopColor="#F8F7FC" />
            <stop offset="100%" stopColor="#6ADFFF" />
          </linearGradient>
        </defs>
        <path d="M16 3A13 13 0 0 0 16 29V21A5 5 0 0 1 16 11V3Z" fill="#923DFF" />
        <path d="M16 3A13 13 0 0 1 16 29V21A5 5 0 0 0 16 11V3Z" fill="#6ADFFF" opacity="0.92" />
        <rect x="15.1" y="1.5" width="1.8" height="29" rx="0.9" fill="#F8F7FC" />
        <circle cx="16" cy="16" r="12.5" stroke="url(#bm-ring)" strokeWidth="0.9" opacity="0.7" />
        <circle cx="16" cy="16" r="3" fill="#08060E" stroke="#F8F7FC" strokeWidth="1" />
      </svg>
      {!compact && (
        <span style={{ display: "flex", flexDirection: "column", lineHeight: 1 }}>
          <span style={{ fontSize: 13, fontWeight: 800, letterSpacing: "0.14em", color: "var(--text-primary)" }}>
            CXRNER
          </span>
          <span style={{ fontSize: 8.5, fontWeight: 600, letterSpacing: "0.26em", color: "var(--text-secondary)", marginTop: 2 }}>
            ARENA
          </span>
        </span>
      )}
    </span>
  );
}
