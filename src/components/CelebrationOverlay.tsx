import { AnimatePresence, motion } from "motion/react";
import { useEffect } from "react";
import { IconCrown, IconSpark, IconTrophy } from "./Icons";

export type CelebrationPayload = {
  kind: "victory" | "defeat" | "rank_up" | "reward";
  title: string;
  subtitle?: string;
  badge?: string;
} | null;

export function CelebrationOverlay({
  payload,
  onDone,
}: {
  payload: CelebrationPayload;
  onDone: () => void;
}) {
  useEffect(() => {
    if (!payload) return;
    const t = window.setTimeout(onDone, 2200);
    return () => window.clearTimeout(t);
  }, [payload, onDone]);

  const palette =
    payload?.kind === "victory"
      ? { ring: "#F5CE75", glow: "rgba(245, 206, 117, 0.45)", Icon: IconTrophy }
      : payload?.kind === "rank_up"
        ? { ring: "#C18AFF", glow: "rgba(146, 61, 255, 0.55)", Icon: IconCrown }
        : payload?.kind === "defeat"
          ? { ring: "#6ADFFF", glow: "rgba(106, 223, 255, 0.35)", Icon: IconSpark }
          : { ring: "#5AF0B5", glow: "rgba(90, 240, 181, 0.42)", Icon: IconSpark };

  return (
    <AnimatePresence>
      {payload && (
        <motion.div
          key={`${payload.kind}-${payload.title}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.28 }}
          onClick={onDone}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 110,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 20,
            background: "rgba(3, 2, 9, 0.52)",
            backdropFilter: "blur(10px)",
          }}
        >
          <motion.div
            initial={{ scale: 0.72, y: 24, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.9, y: -12, opacity: 0 }}
            transition={{ type: "spring", stiffness: 300, damping: 22 }}
            className="cosmic-card-chamfer"
            style={{
              width: "100%",
              maxWidth: 320,
              padding: "28px 22px",
              textAlign: "center",
              borderColor: palette.ring,
              boxShadow: `0 0 68px ${palette.glow}, inset 0 1px 0 rgba(255,255,255,0.45)`,
            }}
          >
            <motion.div
              initial={{ rotate: -25, scale: 0.6 }}
              animate={{ rotate: 0, scale: 1 }}
              transition={{ type: "spring", stiffness: 260, damping: 16 }}
              style={{
                width: 68,
                height: 68,
                margin: "0 auto 14px",
                borderRadius: "50%",
                display: "grid",
                placeItems: "center",
                background: `radial-gradient(circle, ${palette.glow} 0%, rgba(12,8,24,0.9) 74%)`,
                border: `1.5px solid ${palette.ring}`,
                color: palette.ring,
              }}
            >
              <palette.Icon size={30} />
            </motion.div>

            {payload.badge && (
              <div
                style={{
                  display: "inline-block",
                  fontSize: 10.5,
                  fontWeight: 900,
                  letterSpacing: "0.18em",
                  textTransform: "uppercase",
                  color: palette.ring,
                  marginBottom: 8,
                }}
              >
                {payload.badge}
              </div>
            )}

            <div className="chrome-text" style={{ fontSize: 24, fontWeight: 900, lineHeight: 1.1 }}>
              {payload.title}
            </div>
            {payload.subtitle && (
              <div style={{ fontSize: 13.5, color: "var(--text-secondary)", marginTop: 8 }}>
                {payload.subtitle}
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
