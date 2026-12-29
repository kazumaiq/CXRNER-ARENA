import { motion } from "motion/react";
import { useEffect, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useApp } from "../lib/appContext";
import { useAudioEngine } from "../lib/audioEngine";
import { SPRING_PILL } from "../lib/motion";
import { bindTelegramBackButton } from "../lib/telegram";
import { BrandMark } from "./BrandMark";
import {
  IconArena,
  IconBack,
  IconBattles,
  IconPause,
  IconPlay,
  IconProfile,
  IconRanking,
} from "./Icons";

const NAV_ITEMS = [
  { to: "/", label: "Арена", icon: IconArena },
  { to: "/battles", label: "Баттлы", icon: IconBattles },
  { to: "/ranking", label: "Рейтинг", icon: IconRanking },
  { to: "/profile", label: "Профиль", icon: IconProfile },
] as const;

export function AppShell({
  children,
  title,
  showBack = false,
  wide = false,
  hideNav = false,
  livePresence = 0,
  isLive = false,
}: {
  children: ReactNode;
  title?: string;
  showBack?: boolean;
  wide?: boolean;
  hideNav?: boolean;
  livePresence?: number;
  isLive?: boolean;
}) {
  const { user, ambientMode, events } = useApp();
  const audio = useAudioEngine();
  const location = useLocation();
  const navigate = useNavigate();

  const onMatchPage = location.pathname.startsWith("/match/");
  const showMiniPlayer = Boolean(audio.track) && !onMatchPage && !hideNav;

  const anyLive = isLive || events.some((e) => e.status === "live");

  useEffect(() => {
    if (!showBack) {
      return bindTelegramBackButton(false, () => {});
    }
    return bindTelegramBackButton(true, () => navigate(-1));
  }, [showBack, navigate]);

  const progressPct = user?.rank ? Math.round(user.rank.progress * 100) : 0;
  const ringDeg = Math.round((progressPct / 100) * 360);

  return (
    <>
      {/* Single directional light source */}
      <div className="ambient-backdrop" aria-hidden="true">
        <div className={`ambient-orb ambient-orb--${ambientMode}`} />
      </div>

      <div className={`app-shell ${wide ? "app-shell--wide" : ""}`}>
        <header className="app-header">
          <div className="row" style={{ gap: 10 }}>
            {showBack ? (
              <button
                type="button"
                aria-label="Назад"
                onClick={() => navigate(-1)}
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 99,
                  background: "rgba(248,247,252,0.08)",
                  display: "grid",
                  placeItems: "center",
                  color: "var(--text-primary)",
                }}
              >
                <IconBack size={18} />
              </button>
            ) : null}
            {title ? (
              <span style={{ fontSize: 16, fontWeight: 700, letterSpacing: "-0.01em" }}>{title}</span>
            ) : (
              <Link to="/" aria-label="CXRNER ARENA главная">
                <BrandMark />
              </Link>
            )}
          </div>

          <div className="row" style={{ gap: 10 }}>
            {anyLive && (
              <span className="pill pill--live" title="Активный эфир">
                <span className="live-dot" />
                <span>В эфире{livePresence > 0 ? ` · ${livePresence}` : ""}</span>
              </span>
            )}
            <Link
              to="/profile"
              aria-label="Профиль"
              style={{
                width: 38,
                height: 38,
                borderRadius: "50%",
                padding: 2,
                background: `conic-gradient(#6ADFFF 0deg, #923DFF ${Math.max(40, ringDeg)}deg, rgba(248,247,252,0.14) ${Math.max(40, ringDeg)}deg 360deg)`,
                display: "grid",
                placeItems: "center",
              }}
            >
              <span
                style={{
                  width: "100%",
                  height: "100%",
                  borderRadius: "50%",
                  background: "#161022",
                  display: "grid",
                  placeItems: "center",
                  fontSize: 12,
                  fontWeight: 800,
                  color: "var(--text-primary)",
                  overflow: "hidden",
                }}
              >
                {user?.avatarUrl ? (
                  <img
                    src={user.avatarUrl}
                    alt={user.displayName}
                    style={{ width: "100%", height: "100%", objectFit: "cover" }}
                  />
                ) : (
                  (user?.displayName || "CX").slice(0, 1).toUpperCase()
                )}
              </span>
            </Link>
          </div>
        </header>

        <main className="app-main">{children}</main>

        {!hideNav && (
          <div className="bottom-dock">
            {showMiniPlayer && audio.track && (
              <div className="mini-player glass-panel">
                <span
                  style={{
                    width: 28,
                    height: 28,
                    borderRadius: 99,
                    background: audio.activeSide === "B" ? "var(--accent-b)" : "var(--accent-a)",
                    color: audio.activeSide === "B" ? "#08060E" : "#FFFFFF",
                    display: "grid",
                    placeItems: "center",
                    fontSize: 12,
                    fontWeight: 800,
                    flexShrink: 0,
                  }}
                >
                  {audio.activeSide}
                </span>
                <button
                  type="button"
                  onClick={() => navigate(`/match/${audio.track!.matchId}`)}
                  style={{ flex: 1, textAlign: "left", minWidth: 0 }}
                >
                  <div className="truncate" style={{ fontSize: 13, fontWeight: 700 }}>
                    {audio.track.pairLabel}
                  </div>
                  <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                    Сторона {audio.activeSide} · Вернуться в плеер
                  </div>
                </button>
                <button
                  type="button"
                  aria-label={audio.playing ? "Пауза" : "Играть"}
                  onClick={() => audio.togglePlay()}
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 99,
                    background: "rgba(248,247,252,0.12)",
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  {audio.playing ? <IconPause size={16} /> : <IconPlay size={16} />}
                </button>
              </div>
            )}

            <nav className="nav-bar glass-panel" aria-label="Основная навигация">
              {NAV_ITEMS.map((item) => {
                const active =
                  item.to === "/"
                    ? location.pathname === "/"
                    : location.pathname.startsWith(item.to);
                const Icon = item.icon;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    className={`nav-item ${active ? "nav-item--active" : ""}`}
                  >
                    {active && (
                      <motion.span
                        layoutId="nav-active-pill"
                        className="nav-active-pill"
                        transition={SPRING_PILL}
                      />
                    )}
                    <Icon size={20} />
                    <span>{item.label}</span>
                  </Link>
                );
              })}
            </nav>
          </div>
        )}
      </div>
    </>
  );
}
