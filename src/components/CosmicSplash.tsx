import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState } from "react";

/**
 * Brief branded cosmic splash screen shown once per session (~650ms).
 * Pointer-events disabled during exit so the app stays immediately responsive.
 */
export function CosmicSplash() {
  const [visible, setVisible] = useState(() => {
    try {
      return sessionStorage.getItem("cxrner_splash_v3") !== "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!visible) return;
    const t = window.setTimeout(() => {
      try {
        sessionStorage.setItem("cxrner_splash_v3", "1");
      } catch {
        // noop
      }
      setVisible(false);
    }, 680);
    return () => window.clearTimeout(t);
  }, [visible]);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="cosmic-splash"
          initial={{ opacity: 1 }}
          exit={{ opacity: 0, scale: 1.04 }}
          transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 120,
            pointerEvents: "none",
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            justifyContent: "center",
            gap: 18,
            background:
              "radial-gradient(60% 45% at 50% 42%, rgba(146, 61, 255, 0.32) 0%, rgba(106, 223, 255, 0.14) 38%, rgba(4, 3, 10, 0.98) 76%)",
          }}
        >
          <motion.div
            initial={{ scale: 0.82, rotate: -22, opacity: 0 }}
            animate={{ scale: 1, rotate: 0, opacity: 1 }}
            transition={{ type: "spring", stiffness: 260, damping: 22 }}
            style={{
              position: "relative",
              width: 96,
              height: 96,
              borderRadius: "50%",
              padding: 3,
              background: "conic-gradient(from 0deg, #923DFF, #FFFFFF, #6ADFFF, #923DFF)",
              boxShadow: "0 0 60px rgba(146, 61, 255, 0.55), 0 0 32px rgba(106, 223, 255, 0.35)",
            }}
          >
            <img
              src="/art/cxrner-emblem.webp"
              alt="CXRNER ARENA"
              style={{
                width: "100%",
                height: "100%",
                borderRadius: "50%",
                objectFit: "cover",
                display: "block",
              }}
            />
          </motion.div>

          <motion.div
            initial={{ y: 12, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            transition={{ delay: 0.08, duration: 0.35 }}
            style={{ textAlign: "center" }}
          >
            <div
              className="chrome-text"
              style={{ fontSize: 28, fontWeight: 900, letterSpacing: "0.08em", lineHeight: 1 }}
            >
              CXRNER
            </div>
            <div
              style={{
                fontSize: 11,
                fontWeight: 800,
                letterSpacing: "0.34em",
                color: "var(--accent-b)",
                marginTop: 6,
              }}
            >
              ARENA · SEASONS
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
