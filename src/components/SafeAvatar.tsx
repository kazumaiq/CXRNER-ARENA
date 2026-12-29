import { useState } from "react";

export function SafeAvatar({
  src,
  alt,
  size = 40,
  radius = "50%",
  fontSize,
  background = "linear-gradient(145deg, rgba(146,61,255,0.28), rgba(14,10,24,0.96))",
}: {
  src?: string | null;
  alt: string;
  size?: number | string;
  radius?: string | number;
  fontSize?: number;
  background?: string;
}) {
  const [failed, setFailed] = useState(false);
  const showImg = Boolean(src) && !failed;
  const letter = (alt || "C").trim().slice(0, 1).toUpperCase();
  const computedFontSize = fontSize ?? (typeof size === "number" ? Math.max(12, Math.round(size * 0.36)) : 16);

  return (
    <span
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: showImg ? "#0B0814" : background,
        display: "grid",
        placeItems: "center",
        fontSize: computedFontSize,
        fontWeight: 800,
        color: "var(--text-primary)",
        overflow: "hidden",
        flexShrink: 0,
      }}
    >
      {showImg ? (
        <img
          src={src!}
          alt={alt}
          onError={() => setFailed(true)}
          style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }}
        />
      ) : (
        letter
      )}
    </span>
  );
}
