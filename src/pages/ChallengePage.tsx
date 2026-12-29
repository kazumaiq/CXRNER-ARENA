import { motion } from "motion/react";
import { useEffect } from "react";
import { Link } from "react-router-dom";
import { AppShell } from "../components/AppShell";
import { IconSpark, IconUpload } from "../components/Icons";
import { useApp } from "../lib/appContext";
import { MOTION_EASE } from "../lib/motion";
import { formatBishkek } from "../lib/time";

export function ChallengePage() {
  const { events, setAmbientMode } = useApp();
  const ch = events.find((e) => e.mode === "producer_challenge");

  useEffect(() => {
    setAmbientMode("a");
    return () => setAmbientMode("neutral");
  }, [setAmbientMode]);

  return (
    <AppShell title="Producer Challenge" showBack>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <motion.section
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.44, ease: MOTION_EASE }}
          className="liquid-glass liquid-glass--a"
          style={{
            borderRadius: 28,
            overflow: "hidden",
            position: "relative",
            minHeight: 330,
            padding: 20,
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          <img
            src="/art/hero-challenge.webp"
            alt=""
            aria-hidden="true"
            style={{
              position: "absolute",
              inset: 0,
              width: "100%",
              height: "100%",
              objectFit: "cover",
              objectPosition: "72% 16%",
              opacity: 0.94,
              pointerEvents: "none",
            }}
          />
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              inset: 0,
              background: "linear-gradient(180deg, rgba(4,3,8,0.12) 0%, rgba(4,3,8,0.48) 46%, rgba(4,3,8,0.95) 96%)",
              pointerEvents: "none",
            }}
          />

          <div style={{ position: "relative", zIndex: 2 }}>
            <span className="pill pill--a">
              <IconSpark size={13} />
              Челлендж недели
            </span>
          </div>

          <div style={{ position: "relative", zIndex: 2, display: "flex", flexDirection: "column", gap: 12 }}>
            <h1 className="chrome-text" style={{ margin: 0, fontSize: 28, fontWeight: 800, letterSpacing: "-0.03em", lineHeight: 1.08 }}>
              {ch?.theme || "Собери трек из 3 звуков ночного города"}
            </h1>
            <p style={{ margin: 0, fontSize: 13.5, color: "var(--text-secondary)", lineHeight: 1.4 }}>
              {ch?.rules || "Один трек до 60 сек. Прослушивание вслепую и выбор победителя недели."}
            </p>
            <Link to="/submit" className="btn-milky" style={{ width: "100%", marginTop: 4 }}>
              <IconUpload size={16} />
              Отправить трек в челлендж
            </Link>
          </div>
        </motion.section>

        <section className="liquid-glass" style={{ borderRadius: 22, padding: 16, display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="row-between" style={{ fontSize: 13.5 }}>
            <span style={{ color: "var(--text-secondary)" }}>Срок подачи</span>
            <span style={{ fontWeight: 800 }}>
              {ch?.submissionsDeadlineAt ? `${formatBishkek(ch.submissionsDeadlineAt)} (Бишкек)` : "Уточняется"}
            </span>
          </div>
          <div className="editorial-divider" style={{ margin: 0 }} />
          <div className="row-between" style={{ fontSize: 13.5 }}>
            <span style={{ color: "var(--text-secondary)" }}>Приз</span>
            <span style={{ fontWeight: 800, color: "var(--gold)" }}>{ch?.prize || "Уточняется организатором"}</span>
          </div>
          <div className="editorial-divider" style={{ margin: 0 }} />
          <div className="row-between" style={{ fontSize: 13.5 }}>
            <span style={{ color: "var(--text-secondary)" }}>Формат</span>
            <span style={{ fontWeight: 700 }}>1 трек · слепой отбор</span>
          </div>
        </section>
      </div>
    </AppShell>
  );
}
