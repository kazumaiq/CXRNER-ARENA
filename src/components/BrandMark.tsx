export function BrandMark({ compact = false, size = 48 }: { compact?: boolean; size?: number }) {
  return (
    <span className="arena-brand">
      <img className="arena-crown" src="/art/crown-original.webp" alt={compact ? "CXRNER ARENA" : ""} width={size} height={size} />
      {!compact && <span>CXRNER<br />ARENA</span>}
    </span>
  );
}
