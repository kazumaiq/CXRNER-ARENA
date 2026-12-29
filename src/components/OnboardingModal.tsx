import { AnimatePresence, motion } from "motion/react";
import { useState } from "react";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { triggerHaptic } from "../lib/telegram";
import { IconCrown, IconFlame, IconSwords } from "./Icons";

const STEPS = [
  {
    Icon: IconSwords,
    badge: "ШАГ 01 · ДУЭЛИ 24/7",
    title: "Загрузи трек и найди соперника",
    text: "Выбери Quick Battle, Ranked MMR или Слепую дуэль. Сервер сам подберёт равного соперника и запустит голосование без ожидания админа.",
    accent: "#923DFF",
  },
  {
    Icon: IconFlame,
    badge: "ШАГ 02 · ГОЛОСОВАНИЕ И ПОСТЕРЫ",
    title: "Голосуй и делись постером",
    text: "Слушай обе стороны, ставь реакции и голосуй. В один тап генерируй постер 1:1 или сторис 9:16 с QR-кодом и зови свою аудиторию в Telegram.",
    accent: "#6ADFFF",
  },
  {
    Icon: IconCrown,
    badge: "ШАГ 03 · СЕЗОНЫ И DROP",
    title: "Поднимай MMR, ранг и забирай CXRNER DROP",
    text: "Победы дают MMR и серии, активность — XP и CX Coins. Выполняй задания, открывай рамки, титулы, баннеры и штурмуй трон Короля Арены.",
    accent: "#F5CE75",
  },
] as const;

export function OnboardingModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user, setUser } = useApp();
  const [step, setStep] = useState(0);
  const current = STEPS[step]!;

  const finish = async () => {
    triggerHaptic("success");
    try {
      localStorage.setItem("cxrner_onboarding_done", "1");
    } catch {
      // noop
    }
    if (user && !user.onboardingDone) {
      try {
        await apiFetch("/api/onboarding/complete", { method: "POST" });
        setUser({ ...user, onboardingDone: true });
      } catch {
        // non-fatal
      }
    }
    setStep(0);
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          key="onboarding-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="cosmic-sheet-backdrop"
        >
          <motion.div
            initial={{ y: 40, scale: 0.96, opacity: 0 }}
            animate={{ y: 0, scale: 1, opacity: 1 }}
            exit={{ y: 30, scale: 0.96, opacity: 0 }}
            transition={{ type: "spring", stiffness: 280, damping: 24 }}
            className="cosmic-sheet"
            style={{ textAlign: "center", paddingTop: 26, paddingBottom: 22 }}
          >
            <div style={{ display: "flex", justifyContent: "center", gap: 6, marginBottom: 20 }}>
              {STEPS.map((_, idx) => (
                <span
                  key={idx}
                  style={{
                    width: idx === step ? 28 : 8,
                    height: 6,
                    borderRadius: 99,
                    background: idx === step ? current.accent : "rgba(255,255,255,0.18)",
                    transition: "all 260ms ease",
                  }}
                />
              ))}
            </div>

            <motion.div
              key={step}
              initial={{ x: 18, opacity: 0 }}
              animate={{ x: 0, opacity: 1 }}
              transition={{ duration: 0.24 }}
            >
              <div
                style={{
                  width: 72,
                  height: 72,
                  margin: "0 auto 16px",
                  borderRadius: 24,
                  display: "grid",
                  placeItems: "center",
                  color: current.accent,
                  background: `radial-gradient(circle, ${current.accent}33 0%, rgba(12,8,24,0.8) 76%)`,
                  border: `1px solid ${current.accent}88`,
                  boxShadow: `0 0 36px ${current.accent}44`,
                }}
              >
                <current.Icon size={32} />
              </div>

              <div
                style={{
                  fontSize: 10.5,
                  fontWeight: 900,
                  letterSpacing: "0.16em",
                  color: current.accent,
                  marginBottom: 8,
                }}
              >
                {current.badge}
              </div>

              <h2 className="chrome-text" style={{ margin: 0, fontSize: 23, fontWeight: 900, lineHeight: 1.15 }}>
                {current.title}
              </h2>
              <p style={{ margin: "12px auto 22px", fontSize: 14, color: "var(--text-secondary)", maxWidth: 340, lineHeight: 1.5 }}>
                {current.text}
              </p>
            </motion.div>

            <div className="row" style={{ gap: 10 }}>
              <button type="button" className="btn-ghost" onClick={finish} style={{ flex: 1 }}>
                Пропустить
              </button>
              <button
                type="button"
                className="cosmic-btn-radar"
                style={{ flex: 1.5, minHeight: 46, fontSize: 14 }}
                onClick={() => {
                  triggerHaptic("light");
                  if (step < STEPS.length - 1) setStep((s) => s + 1);
                  else void finish();
                }}
              >
                {step < STEPS.length - 1 ? "Дальше" : "На арену!"}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
