import { motion } from "motion/react";
import { useEffect } from "react";
import { Link } from "react-router-dom";
import { AppShell } from "../components/AppShell";
import { IconChevronRight, IconCrown, IconSpark, IconUpload } from "../components/Icons";
import { useApp } from "../lib/appContext";
import { MOTION_EASE } from "../lib/motion";
import { formatBishkek } from "../lib/time";

const PERMANENT_MODES = [
  {
    to: "/king",
    title: "King of the Arena",
    desc: "Защищай трон или брось вызов чемпиону",
    img: "/art/hero-king.webp",
    glass: "liquid-glass--b",
    badge: "Трон",
  },
  {
    to: "/challenge",
    title: "Producer Challenge",
    desc: "Еженедельная тема и один трек до 60 сек",
    img: "/art/hero-challenge.webp",
    glass: "liquid-glass--a",
    badge: "Челлендж",
  },
  {
    to: "/drop",
    title: "CXRNER DROP",
    desc: "Внутренние награды за участие за CX Coins",
    img: "/art/hero-drop.webp",
    glass: "liquid-glass--gold",
    badge: "Призы",
  },
];

export function BattlesPage() {
  const { events, setAmbientMode } = useApp();

  useEffect(() => {
    setAmbientMode("neutral");
  }, [setAmbientMode]);

  return (
    <AppShell title="Баттлы и режимы">
      <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
        {/* Active & Scheduled Events */}
        <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="section-head">
            <h2 className="section-title">События арены</h2>
            <span className="pill tabular" style={{ height: 22, fontSize: 10.5 }}>
              {events.length}
            </span>
          </div>

          {events.length === 0 ? (
            <div className="liquid-glass" style={{ borderRadius: 24, padding: "22px 18px", textAlign: "center", display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
              <img src="/art/cxrner-emblem.webp" alt="" width={50} height={50} style={{ borderRadius: 14, border: "1px solid rgba(255,255,255,0.16)" }} />
              <div style={{ fontSize: 16, fontWeight: 800 }}>Новые турниры скоро</div>
              <div style={{ fontSize: 13, color: "var(--text-secondary)", maxWidth: 270 }}>
                Как только ведущий откроет сезон, активные пары и турнирные сетки появятся здесь.
              </div>
              <Link to="/submit" className="btn-milky" style={{ minHeight: 40, fontSize: 13, marginTop: 4 }}>
                <IconUpload size={14} />
                Подать демо заранее
              </Link>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {events.map((ev, i) => {
                const to =
                  ev.mode === "king_of_arena"
                    ? "/king"
                    : ev.mode === "producer_challenge"
                      ? "/challenge"
                      : ev.activeMatchId
                        ? `/match/${ev.activeMatchId}`
                        : `/bracket/${ev.id}`;
                const art =
                  ev.mode === "king_of_arena"
                    ? "/art/hero-king.webp"
                    : ev.mode === "producer_challenge"
                      ? "/art/hero-challenge.webp"
                      : ev.mode === "blind_listening"
                        ? "/art/hero-blind.webp"
                        : "/art/hero-demo-battle.webp";
                return (
                  <motion.div
                    key={ev.id}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ delay: i * 0.05, duration: 0.32, ease: MOTION_EASE }}
                  >
                    <Link
                      to={to}
                      className={`liquid-glass ${ev.mode === "king_of_arena" ? "liquid-glass--b" : "liquid-glass--a"}`}
                      style={{
                        borderRadius: 24,
                        overflow: "hidden",
                        position: "relative",
                        minHeight: 112,
                        padding: "16px 16px",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: 12,
                      }}
                    >
                      <img
                        src={art}
                        alt=""
                        aria-hidden="true"
                        style={{
                          position: "absolute",
                          inset: 0,
                          width: "100%",
                          height: "100%",
                          objectFit: "cover",
                          objectPosition: "80% center",
                          opacity: 0.56,
                          pointerEvents: "none",
                        }}
                      />
                      <div className="hero-slide-scrim" aria-hidden="true" />
                      <div style={{ position: "relative", zIndex: 2, minWidth: 0, maxWidth: "78%" }}>
                        <div className="row" style={{ gap: 6, marginBottom: 4 }}>
                          {ev.status === "live" && (
                            <span className="pill pill--live" style={{ height: 20, fontSize: 10 }}>
                              <span className="live-dot" />
                              Live
                            </span>
                          )}
                          {ev.activePairLabel && (
                            <span className="pill pill--chrome" style={{ height: 20, fontSize: 10 }}>
                              {ev.activePairLabel}
                            </span>
                          )}
                        </div>
                        <div className="truncate" style={{ fontSize: 18, fontWeight: 800, letterSpacing: "-0.02em" }}>
                          {ev.title}
                        </div>
                        <div className="truncate" style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
                          {ev.theme || ev.subtitle}
                        </div>
                        {ev.submissionsDeadlineAt && (
                          <div style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 4 }}>
                            До {formatBishkek(ev.submissionsDeadlineAt)} (Бишкек)
                          </div>
                        )}
                      </div>
                      <IconChevronRight size={20} style={{ position: "relative", zIndex: 2, color: "#FFFFFF", flexShrink: 0 }} />
                    </Link>
                  </motion.div>
                );
              })}
            </div>
          )}
        </section>

        {/* Permanent Arena Modes */}
        <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <h2 className="section-title">Режимы арены</h2>
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {PERMANENT_MODES.map((m) => (
              <Link
                key={m.to}
                to={m.to}
                className={`liquid-glass ${m.glass}`}
                style={{
                  borderRadius: 22,
                  overflow: "hidden",
                  position: "relative",
                  minHeight: 96,
                  padding: "14px 16px",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <img
                  src={m.img}
                  alt=""
                  aria-hidden="true"
                  style={{
                    position: "absolute",
                    inset: 0,
                    width: "100%",
                    height: "100%",
                    objectFit: "cover",
                    objectPosition: "82% center",
                    opacity: 0.48,
                    pointerEvents: "none",
                  }}
                />
                <div className="hero-slide-scrim" aria-hidden="true" />
                <div style={{ position: "relative", zIndex: 2, maxWidth: "78%" }}>
                  <span className="pill" style={{ height: 20, fontSize: 9.5, marginBottom: 4 }}>
                    {m.badge === "Трон" ? <IconCrown size={11} /> : <IconSpark size={11} />}
                    {m.badge}
                  </span>
                  <div style={{ fontSize: 16.5, fontWeight: 800 }}>{m.title}</div>
                  <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>{m.desc}</div>
                </div>
                <IconChevronRight size={18} style={{ position: "relative", zIndex: 2, color: "var(--text-secondary)" }} />
              </Link>
            ))}
          </div>
        </section>
      </div>
    </AppShell>
  );
}
