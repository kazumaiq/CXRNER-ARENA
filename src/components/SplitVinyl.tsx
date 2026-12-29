import { motion } from "motion/react";
import { useId } from "react";
import { MOTION_EASE, SPRING_VINYL } from "../lib/motion";

export interface SplitVinylProps {
  size?: number;
  activeSide?: "A" | "B" | null;
  playing?: boolean;
  revealed?: boolean;
  winnerSide?: "A" | "B" | "TIE" | null;
  coverA?: string | null;
  coverB?: string | null;
  labelA?: string;
  labelB?: string;
  interactive?: boolean;
  onSelectSide?: (side: "A" | "B") => void;
}

/**
 * Signature CXRNER ARENA motif: split vinyl record with Ultraviolet A & Ice Cyan B halves,
 * concentric micro-grooves, chrome rim highlight, silver center needle,
 * GPU-friendly rotation, and 1.55s split-reveal sequence.
 */
export function SplitVinyl({
  size = 248,
  activeSide = "A",
  playing = false,
  revealed = false,
  winnerSide = null,
  coverA = null,
  coverB = null,
  labelA = "A",
  labelB = "B",
  interactive = false,
  onSelectSide,
}: SplitVinylProps) {
  const uid = useId().replace(/:/g, "");
  const clipA = `clip-a-${uid}`;
  const clipB = `clip-b-${uid}`;
  const gradRimA = `rim-a-${uid}`;
  const gradRimB = `rim-b-${uid}`;
  const gradVinylA = `va-${uid}`;
  const gradVinylB = `vb-${uid}`;
  const gradSheen = `sh-${uid}`;
  const gradNeedle = `nd-${uid}`;

  const needleRotate = activeSide === "A" ? -11 : activeSide === "B" ? 11 : 0;
  const splitOffset = revealed ? 66 : 0;
  const spinClass = playing && !revealed ? "vinyl-spinning" : "vinyl-paused";

  const winnerCover =
    winnerSide === "A" ? coverA : winnerSide === "B" ? coverB : null;

  return (
    <div
      style={{
        position: "relative",
        width: size,
        height: size,
        flexShrink: 0,
        userSelect: "none",
      }}
      aria-label="Расколотая пластинка A/B"
    >
      {/* Revealed inner artwork centered in front of parted vinyl halves */}
      {revealed && (
        <motion.div
          initial={{ opacity: 0, scale: 0.72 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.65, delay: 0.32, ease: MOTION_EASE }}
          style={{
            position: "absolute",
            inset: "13%",
            borderRadius: "24%",
            overflow: "hidden",
            border: "1.5px solid rgba(248,247,252,0.48)",
            boxShadow:
              winnerSide === "B"
                ? "0 22px 54px rgba(106,223,255,0.38)"
                : "0 22px 54px rgba(146,61,255,0.42)",
            background: "#120D1C",
            zIndex: 5,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          {winnerCover ? (
            <img
              src={winnerCover}
              alt="Обложка победителя"
              style={{ width: "100%", height: "100%", objectFit: "cover" }}
            />
          ) : (
            <div style={{ display: "flex", width: "100%", height: "100%" }}>
              {coverA && (
                <img
                  src={coverA}
                  alt={labelA}
                  style={{ width: "50%", height: "100%", objectFit: "cover" }}
                />
              )}
              {coverB && (
                <img
                  src={coverB}
                  alt={labelB}
                  style={{ width: "50%", height: "100%", objectFit: "cover" }}
                />
              )}
              {!coverA && !coverB && (
                <span style={{ margin: "auto", fontSize: 18, fontWeight: 800, color: "var(--text-primary)" }}>
                  {winnerSide === "TIE" ? "НИЧЬЯ" : winnerSide || "CX"}
                </span>
              )}
            </div>
          )}
        </motion.div>
      )}

      {/* Vinyl halves SVG */}
      <svg
        viewBox="0 0 320 320"
        width={size}
        height={size}
        fill="none"
        style={{ position: "relative", zIndex: 3, overflow: "visible" }}
      >
        <defs>
          <clipPath id={clipA}>
            <rect x="0" y="0" width="157" height="320" />
          </clipPath>
          <clipPath id={clipB}>
            <rect x="163" y="0" width="157" height="320" />
          </clipPath>
          <radialGradient id={gradVinylA} cx="35%" cy="32%" r="72%">
            <stop offset="0%" stopColor="#2F1B52" />
            <stop offset="52%" stopColor="#140C24" />
            <stop offset="86%" stopColor="#090611" />
            <stop offset="100%" stopColor="#28144B" />
          </radialGradient>
          <radialGradient id={gradVinylB} cx="65%" cy="32%" r="72%">
            <stop offset="0%" stopColor="#14394E" />
            <stop offset="52%" stopColor="#0C1B28" />
            <stop offset="86%" stopColor="#060D14" />
            <stop offset="100%" stopColor="#13384C" />
          </radialGradient>
          <linearGradient id={gradRimA} x1="24" y1="28" x2="160" y2="296" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F8F7FC" stopOpacity="0.9" />
            <stop offset="32%" stopColor="#923DFF" stopOpacity="0.95" />
            <stop offset="72%" stopColor="#923DFF" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#DFCBFF" stopOpacity="0.72" />
          </linearGradient>
          <linearGradient id={gradRimB} x1="296" y1="28" x2="160" y2="296" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#F8F7FC" stopOpacity="0.9" />
            <stop offset="32%" stopColor="#6ADFFF" stopOpacity="0.95" />
            <stop offset="72%" stopColor="#6ADFFF" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#CCF3FF" stopOpacity="0.72" />
          </linearGradient>
          <linearGradient id={gradSheen} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.34" />
            <stop offset="45%" stopColor="#FFFFFF" stopOpacity="0.04" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={gradNeedle} x1="0" y1="12" x2="0" y2="308" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="22%" stopColor="#F8F7FC" stopOpacity="0.96" />
            <stop offset="50%" stopColor={activeSide === "B" ? "#9AEBFF" : "#D4B3FF"} stopOpacity="1" />
            <stop offset="78%" stopColor="#F8F7FC" stopOpacity="0.96" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Side A (Ultraviolet left half) */}
        <motion.g
          animate={{
            x: -splitOffset,
            opacity: revealed && winnerSide === "B" ? 0.34 : activeSide === "B" ? 0.62 : 1,
          }}
          transition={revealed ? { duration: 0.72, delay: 0.16, ease: MOTION_EASE } : SPRING_VINYL}
          clipPath={`url(#${clipA})`}
          style={{ cursor: interactive ? "pointer" : "default" }}
          onClick={() => interactive && onSelectSide?.("A")}
        >
          <g className={spinClass} style={{ transformOrigin: "160px 160px" }}>
            <circle cx="160" cy="160" r="142" fill={`url(#${gradVinylA})`} stroke={`url(#${gradRimA})`} strokeWidth="2" />
            {[130, 118, 106, 94, 82, 70].map((r, i) => (
              <circle
                key={r}
                cx="160"
                cy="160"
                r={r}
                stroke={i % 2 === 0 ? "#923DFF" : "#F8F7FC"}
                strokeOpacity={i % 2 === 0 ? 0.24 : 0.08}
                strokeWidth="0.9"
              />
            ))}
            {/* Moving groove light arc */}
            <path
              d="M36 132 A128 128 0 0 1 158 32 L158 106 A54 54 0 0 0 108 148 Z"
              fill={`url(#${gradSheen})`}
            />
            <circle cx="160" cy="160" r="48" fill="#923DFF" />
            <circle cx="160" cy="160" r="42" stroke="#F8F7FC" strokeOpacity="0.34" strokeWidth="1" />
          </g>
          <text
            x="128"
            y="168"
            fill="#F8F7FC"
            fontFamily="Manrope, system-ui, sans-serif"
            fontSize="22"
            fontWeight="800"
            textAnchor="middle"
          >
            A
          </text>
          <circle cx="160" cy="160" r="10" fill="#08060E" stroke="#F8F7FC" strokeOpacity="0.8" strokeWidth="1.5" />
        </motion.g>

        {/* Side B (Ice Cyan right half) */}
        <motion.g
          animate={{
            x: splitOffset,
            opacity: revealed && winnerSide === "A" ? 0.34 : activeSide === "A" ? 0.62 : 1,
          }}
          transition={revealed ? { duration: 0.72, delay: 0.16, ease: MOTION_EASE } : SPRING_VINYL}
          clipPath={`url(#${clipB})`}
          style={{ cursor: interactive ? "pointer" : "default" }}
          onClick={() => interactive && onSelectSide?.("B")}
        >
          <g className={spinClass} style={{ transformOrigin: "160px 160px" }}>
            <circle cx="160" cy="160" r="142" fill={`url(#${gradVinylB})`} stroke={`url(#${gradRimB})`} strokeWidth="2" />
            {[130, 118, 106, 94, 82, 70].map((r, i) => (
              <circle
                key={r}
                cx="160"
                cy="160"
                r={r}
                stroke={i % 2 === 0 ? "#6ADFFF" : "#F8F7FC"}
                strokeOpacity={i % 2 === 0 ? 0.24 : 0.08}
                strokeWidth="0.9"
              />
            ))}
            <path
              d="M284 132 A128 128 0 0 0 162 32 L162 106 A54 54 0 0 1 212 148 Z"
              fill={`url(#${gradSheen})`}
            />
            <circle cx="160" cy="160" r="48" fill="#6ADFFF" />
            <circle cx="160" cy="160" r="42" stroke="#08060E" strokeOpacity="0.28" strokeWidth="1" />
          </g>
          <text
            x="192"
            y="168"
            fill="#08060E"
            fontFamily="Manrope, system-ui, sans-serif"
            fontSize="22"
            fontWeight="800"
            textAnchor="middle"
          >
            B
          </text>
          <circle cx="160" cy="160" r="10" fill="#08060E" stroke="#F8F7FC" strokeOpacity="0.8" strokeWidth="1.5" />
        </motion.g>

        {/* Silver center needle — pivots on A ↔ B switch, narrows/fades on reveal */}
        <motion.g
          animate={{
            rotate: revealed ? 0 : needleRotate,
            opacity: revealed ? 0.28 : 1,
            scaleY: revealed ? 1.12 : 1,
          }}
          transition={SPRING_VINYL}
          style={{ transformOrigin: "160px 160px" }}
        >
          <rect x="158.6" y="10" width="2.8" height="300" rx="1.4" fill={`url(#${gradNeedle})`} />
          <circle cx="160" cy="160" r="4.5" fill="#F8F7FC" />
          <polygon points="155,14 165,14 160,26" fill="#F8F7FC" />
        </motion.g>
      </svg>
    </div>
  );
}
