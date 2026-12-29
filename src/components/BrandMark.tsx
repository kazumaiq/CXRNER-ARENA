export function BrandMark({ compact = false, size = 30 }: { compact?: boolean; size?: number }) {
  return (
    <span className="mark-sheen" style={{ gap: 9 }}>
      <span
        style={{
          width: size,
          height: size,
          borderRadius: 10,
          overflow: "hidden",
          display: "grid",
          placeItems: "center",
          background: "#040308",
          border: "1px solid rgba(255,255,255,0.22)",
          boxShadow: "inset 0 1px 0 rgba(255,255,255,0.28), 0 6px 18px rgba(146,61,255,0.24)",
          flexShrink: 0,
        }}
      >
        <img
          src="/art/cxrner-emblem.webp"
          alt="CXRNER"
          width={size}
          height={size}
          style={{
            width: "100%",
            height: "100%",
            objectFit: "cover",
            transform: "scale(1.12)",
          }}
        />
      </span>
      {!compact && (
        <span style={{ display: "flex", flexDirection: "column", lineHeight: 1 }}>
          <span
            className="chrome-text"
            style={{
              fontSize: 13.5,
              fontWeight: 800,
              letterSpacing: "0.14em",
            }}
          >
            CXRNER
          </span>
          <span
            style={{
              fontSize: 8.5,
              fontWeight: 700,
              letterSpacing: "0.28em",
              color: "var(--text-secondary)",
              marginTop: 2.5,
            }}
          >
            ARENA
          </span>
        </span>
      )}
    </span>
  );
}
