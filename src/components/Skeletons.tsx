export function BannerSkeleton() {
  return (
    <div
      className="skeleton-shimmer"
      style={{ height: 214, borderRadius: "var(--r-banner)", width: "100%" }}
      aria-hidden="true"
    />
  );
}

export function RowSkeleton({ count = 3 }: { count?: number }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }} aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <div
          key={i}
          className="skeleton-shimmer"
          style={{ height: 72, borderRadius: 20, width: "100%" }}
        />
      ))}
    </div>
  );
}

export function MatchSkeleton() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }} aria-hidden="true">
      <div className="skeleton-shimmer" style={{ height: 84, borderRadius: 22 }} />
      <div className="skeleton-shimmer" style={{ height: 420, borderRadius: 28 }} />
    </div>
  );
}

export function ThroneSkeleton() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }} aria-hidden="true">
      <div className="skeleton-shimmer" style={{ height: 430, borderRadius: 28 }} />
      <div className="skeleton-shimmer" style={{ height: 140, borderRadius: 22 }} />
    </div>
  );
}

export function PodiumSkeleton() {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 12 }} aria-hidden="true">
      <div className="skeleton-shimmer" style={{ height: 220, borderRadius: 26 }} />
      <RowSkeleton count={4} />
    </div>
  );
}
