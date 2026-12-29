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
 * Upgraded CXRNER ARENA signature motif: photorealistic split vinyl record
 * with Ultraviolet A & Ice Cyan B caustic halos, fine micro-grooves,
 * liquid-chrome outer rim, pivoting metallic needle, and 1.55s split-reveal sequence.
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
  const gradSheenA = `sha-${uid}`;
  const gradSheenB = `shb-${uid}`;
  const gradLabelA = `la-${uid}`;
  const gradLabelB = `lb-${uid}`;
  const gradNeedle = `nd-${uid}`;

  const needleRotate = activeSide === "A" ? -10 : activeSide === "B" ? 10 : 0;
  const splitOffset = revealed ? 70 : 0;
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
      {/* Ambient caustic back-glow locked to active side */}
      <div
        aria-hidden="true"
        style={{
          position: "absolute",
          inset: "6%",
          borderRadius: "50%",
          background:
            revealed
              ? winnerSide === "B"
                ? "radial-gradient(circle, rgba(106,223,255,0.42) 0%, rgba(106,223,255,0.08) 54%, transparent 74%)"
                : "radial-gradient(circle, rgba(146,61,255,0.48) 0%, rgba(146,61,255,0.1) 54%, transparent 74%)"
              : activeSide === "B"
                ? "radial-gradient(circle at 65% 50%, rgba(106,223,255,0.34) 0%, rgba(146,61,255,0.08) 52%, transparent 74%)"
                : "radial-gradient(circle at 35% 50%, rgba(146,61,255,0.38) 0%, rgba(106,223,255,0.08) 52%, transparent 74%)",
          filter: "blur(18px)",
          transition: "background 420ms var(--ease-glass)",
          pointerEvents: "none",
          zIndex: 1,
        }}
      />

      {/* Revealed inner artwork centered in front of parted vinyl halves */}
      {revealed && (
        <motion.div
          initial={{ opacity: 0, scale: 0.68, rotateY: 24 }}
          animate={{ opacity: 1, scale: 1, rotateY: 0 }}
          transition={{ duration: 0.72, delay: 0.28, ease: MOTION_EASE }}
          style={{
            position: "absolute",
            inset: "11%",
            borderRadius: "24%",
            overflow: "hidden",
            border: "2px solid rgba(255,255,255,0.62)",
            boxShadow:
              winnerSide === "B"
                ? "0 26px 64px rgba(106,223,255,0.44), inset 0 1px 0 rgba(255,255,255,0.45)"
                : "0 26px 64px rgba(146,61,255,0.48), inset 0 1px 0 rgba(255,255,255,0.45)",
            background: "#0B0814",
            zIndex: 6,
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
                <span
                  className="chrome-text"
                  style={{ margin: "auto", fontSize: 22, fontWeight: 800 }}
                >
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
            <rect x="0" y="0" width="157.5" height="320" />
          </clipPath>
          <clipPath id={clipB}>
            <rect x="162.5" y="0" width="157.5" height="320" />
          </clipPath>
          <radialGradient id={gradVinylA} cx="32%" cy="28%" r="76%">
            <stop offset="0%" stopColor="#3B1E6E" />
            <stop offset="36%" stopColor="#160B29" />
            <stop offset="72%" stopColor="#07040E" />
            <stop offset="92%" stopColor="#26114D" />
            <stop offset="100%" stopColor="#461F86" />
          </radialGradient>
          <radialGradient id={gradVinylB} cx="68%" cy="28%" r="76%">
            <stop offset="0%" stopColor="#164B63" />
            <stop offset="36%" stopColor="#0B1E2B" />
            <stop offset="72%" stopColor="#040A10" />
            <stop offset="92%" stopColor="#10384C" />
            <stop offset="100%" stopColor="#1F6A88" />
          </radialGradient>
          <linearGradient id={gradRimA} x1="20" y1="24" x2="160" y2="300" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.96" />
            <stop offset="28%" stopColor="#B87BFF" stopOpacity="0.96" />
            <stop offset="68%" stopColor="#923DFF" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#EFE4FF" stopOpacity="0.82" />
          </linearGradient>
          <linearGradient id={gradRimB} x1="300" y1="24" x2="160" y2="300" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.96" />
            <stop offset="28%" stopColor="#7DE6FF" stopOpacity="0.96" />
            <stop offset="68%" stopColor="#6ADFFF" stopOpacity="0.28" />
            <stop offset="100%" stopColor="#DCF8FF" stopOpacity="0.82" />
          </linearGradient>
          <linearGradient id={gradLabelA} x1="112" y1="112" x2="160" y2="208" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#C18AFF" />
            <stop offset="55%" stopColor="#923DFF" />
            <stop offset="100%" stopColor="#5D1EC2" />
          </linearGradient>
          <linearGradient id={gradLabelB} x1="208" y1="112" x2="160" y2="208" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#B5F2FF" />
            <stop offset="55%" stopColor="#6ADFFF" />
            <stop offset="100%" stopColor="#1B8DB4" />
          </linearGradient>
          <linearGradient id={gradSheenA} x1="20" y1="20" x2="160" y2="160" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.44" />
            <stop offset="48%" stopColor="#D7B7FF" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={gradSheenB} x1="300" y1="20" x2="160" y2="160" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.44" />
            <stop offset="48%" stopColor="#9CEEFF" stopOpacity="0.08" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={gradNeedle} x1="0" y1="6" x2="0" y2="314" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="18%" stopColor="#FFFFFF" stopOpacity="0.98" />
            <stop offset="50%" stopColor={activeSide === "B" ? "#A6F0FF" : "#DFC2FF"} stopOpacity="1" />
            <stop offset="82%" stopColor="#FFFFFF" stopOpacity="0.98" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
        </defs>

        {/* Side A (Ultraviolet left half) */}
        <motion.g
          animate={{
            x: -splitOffset,
            opacity: revealed && winnerSide === "B" ? 0.3 : activeSide === "B" ? 0.56 : 1,
          }}
          transition={revealed ? { duration: 0.72, delay: 0.14, ease: MOTION_EASE } : SPRING_VINYL}
          clipPath={`url(#${clipA})`}
          style={{ cursor: interactive ? "pointer" : "default" }}
          onClick={() => interactive && onSelectSide?.("A")}
        >
          <g className={spinClass} style={{ transformOrigin: "160px 160px" }}>
            <circle cx="160" cy="160" r="144" fill={`url(#${gradVinylA})`} stroke={`url(#${gradRimA})`} strokeWidth="2.4" />
            {[135, 127, 119, 111, 103, 95, 87, 79, 71, 63].map((r, i) => (
              <circle
                key={r}
                cx="160"
                cy="160"
                r={r}
                stroke={i % 3 === 0 ? "#C18AFF" : i % 2 === 0 ? "#923DFF" : "#FFFFFF"}
                strokeOpacity={i % 3 === 0 ? 0.28 : i % 2 === 0 ? 0.18 : 0.08}
                strokeWidth={i % 3 === 0 ? "1" : "0.7"}
              />
            ))}
            <path d="M28 128 A134 134 0 0 1 158 26 L158 106 A54 54 0 0 0 108 148 Z" fill={`url(#${gradSheenA})`} />
            <path d="M292 192 A134 134 0 0 1 162 294 L162 214 A54 54 0 0 0 212 172 Z" fill={`url(#${gradSheenA})`} opacity="0.5" />
            <circle cx="160" cy="160" r="49" fill={`url(#${gradLabelA})`} />
            <circle cx="160" cy="160" r="43" stroke="#FFFFFF" strokeOpacity="0.4" strokeWidth="1" />
          </g>
          <text
            x="128"
            y="168"
            fill="#FFFFFF"
            fontFamily="Manrope, system-ui, sans-serif"
            fontSize="22"
            fontWeight="800"
            textAnchor="middle"
          >
            A
          </text>
          <circle cx="160" cy="160" r="10.5" fill="#06040B" stroke="#FFFFFF" strokeOpacity="0.9" strokeWidth="1.8" />
        </motion.g>

        {/* Side B (Ice Cyan right half) */}
        <motion.g
          animate={{
            x: splitOffset,
            opacity: revealed && winnerSide === "A" ? 0.3 : activeSide === "A" ? 0.56 : 1,
          }}
          transition={revealed ? { duration: 0.72, delay: 0.14, ease: MOTION_EASE } : SPRING_VINYL}
          clipPath={`url(#${clipB})`}
          style={{ cursor: interactive ? "pointer" : "default" }}
          onClick={() => interactive && onSelectSide?.("B")}
        >
          <g className={spinClass} style={{ transformOrigin: "160px 160px" }}>
            <circle cx="160" cy="160" r="144" fill={`url(#${gradVinylB})`} stroke={`url(#${gradRimB})`} strokeWidth="2.4" />
            {[135, 127, 119, 111, 103, 95, 87, 79, 71, 63].map((r, i) => (
              <circle
                key={r}
                cx="160"
                cy="160"
                r={r}
                stroke={i % 3 === 0 ? "#B2F0FF" : i % 2 === 0 ? "#6ADFFF" : "#FFFFFF"}
                strokeOpacity={i % 3 === 0 ? 0.28 : i % 2 === 0 ? 0.18 : 0.08}
                strokeWidth={i % 3 === 0 ? "1" : "0.7"}
              />
            ))}
            <path d="M292 128 A134 134 0 0 0 162 26 L162 106 A54 54 0 0 1 212 148 Z" fill={`url(#${gradSheenB})`} />
            <path d="M28 192 A134 134 0 0 0 158 294 L158 214 A54 54 0 0 1 108 172 Z" fill={`url(#${gradSheenB})`} opacity="0.5" />
            <circle cx="160" cy="160" r="49" fill={`url(#${gradLabelB})`} />
            <circle cx="160" cy="160" r="43" stroke="#06040B" strokeOpacity="0.28" strokeWidth="1" />
          </g>
          <text
            x="192"
            y="168"
            fill="#06040B"
            fontFamily="Manrope, system-ui, sans-serif"
            fontSize="22"
            fontWeight="800"
            textAnchor="middle"
          >
            B
          </text>
          <circle cx="160" cy="160" r="10.5" fill="#06040B" stroke="#FFFFFF" strokeOpacity="0.9" strokeWidth="1.8" />
        </motion.g>

        {/* Liquid chrome center needle — pivots smoothly on A ↔ B switch */}
        <motion.g
          animate={{
            rotate: revealed ? 0 : needleRotate,
            opacity: revealed ? 0.2 : 1,
            scaleY: revealed ? 1.16 : 1,
          }}
          transition={SPRING_VINYL}
          style={{ transformOrigin: "160px 160px" }}
        >
          <rect x="158.3" y="6" width="3.4" height="308" rx="1.7" fill={`url(#${gradNeedle})`} />
          <circle cx="160" cy="160" r="5" fill="#FFFFFF" />
          <polygon points="154,12 166,12 160,25" fill="#FFFFFF" />
        </motion.g>
      </svg>
    </div>
  );
}
