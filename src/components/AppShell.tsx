import { motion } from "motion/react";
import { useEffect, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useApp } from "../lib/appContext";
import { useAudioEngine } from "../lib/audioEngine";
import { SPRING_PILL } from "../lib/motion";
import { bindTelegramBackButton, triggerHaptic } from "../lib/telegram";
import { BrandMark } from "./BrandMark";
import { SafeAvatar } from "./SafeAvatar";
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

  // Hide floating bottom nav dock when virtual mobile keyboard opens
  useEffect(() => {
    const isTextInput = (el: EventTarget | null) => {
      if (!(el instanceof HTMLElement)) return false;
      const tag = el.tagName.toLowerCase();
      return tag === "input" || tag === "textarea" || tag === "select";
    };
    const onFocusIn = (e: FocusEvent) => {
      if (isTextInput(e.target) && (e.target as HTMLInputElement).type !== "checkbox" && (e.target as HTMLInputElement).type !== "range") {
        document.body.classList.add("keyboard-open");
      }
    };
    const onFocusOut = () => {
      window.setTimeout(() => {
        if (!isTextInput(document.activeElement)) {
          document.body.classList.remove("keyboard-open");
        }
      }, 120);
    };
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    return () => {
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      document.body.classList.remove("keyboard-open");
    };
  }, []);

  const progressPct = user?.rank ? Math.round(user.rank.progress * 100) : 0;
  const ringDeg = Math.round((progressPct / 100) * 360);

  return (
    <>
      {/* Single directional atmospheric light source */}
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
                onClick={() => {
                  triggerHaptic("light");
                  navigate(-1);
                }}
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 99,
                  background: "rgba(248,247,252,0.08)",
                  border: "1px solid rgba(255,255,255,0.14)",
                  display: "grid",
                  placeItems: "center",
                  color: "var(--text-primary)",
                }}
              >
                <IconBack size={18} />
              </button>
            ) : null}
            {title ? (
              <span style={{ fontSize: 16.5, fontWeight: 800, letterSpacing: "-0.02em" }}>{title}</span>
            ) : (
              <Link to="/" aria-label="CXRNER ARENA главная">
                <BrandMark />
              </Link>
            )}
          </div>

          <div className="row" style={{ gap: 8 }}>
            {anyLive && (
              <span className="pill pill--live" title="Активный эфир">
                <span className="live-dot" />
                <span>В эфире{livePresence > 0 ? ` · ${livePresence}` : ""}</span>
              </span>
            )}
            {user && !title && (
              <Link
                to="/drop"
                className="pill pill--chrome tabular"
                style={{ height: 28, padding: "0 10px", fontSize: 11.5 }}
                aria-label="CX Coins"
              >
                {user.coins} CX
              </Link>
            )}
            <Link
              to="/profile"
              aria-label="Профиль"
              style={{
                width: 38,
                height: 38,
                borderRadius: "50%",
                padding: 2,
                background: `conic-gradient(#6ADFFF 0deg, #923DFF ${Math.max(48, ringDeg)}deg, rgba(248,247,252,0.14) ${Math.max(48, ringDeg)}deg 360deg)`,
                display: "grid",
                placeItems: "center",
                boxShadow: "0 4px 16px rgba(146,61,255,0.22)",
              }}
            >
              <SafeAvatar src={user?.avatarUrl} alt={user?.displayName || "C"} size="100%" fontSize={12.5} background="#110C1A" />
            </Link>
          </div>
        </header>

        <main className="app-main">{children}</main>

        {!hideNav && (
          <div className="bottom-dock">
            {showMiniPlayer && audio.track && (
              <div className="mini-player liquid-glass">
                <span
                  style={{
                    width: 30,
                    height: 30,
                    borderRadius: 99,
                    background: audio.activeSide === "B" ? "var(--accent-b)" : "var(--accent-a)",
                    color: audio.activeSide === "B" ? "#06040B" : "#FFFFFF",
                    display: "grid",
                    placeItems: "center",
                    fontSize: 12,
                    fontWeight: 800,
                    flexShrink: 0,
                    boxShadow:
                      audio.activeSide === "B"
                        ? "0 0 14px rgba(106,223,255,0.5)"
                        : "0 0 14px rgba(146,61,255,0.5)",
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
                  onClick={() => {
                    triggerHaptic("light");
                    audio.togglePlay();
                  }}
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 99,
                    background: "var(--cta-bg)",
                    color: "var(--cta-text)",
                    display: "grid",
                    placeItems: "center",
                  }}
                >
                  {audio.playing ? <IconPause size={16} /> : <IconPlay size={16} />}
                </button>
              </div>
            )}

            <nav className="nav-bar" aria-label="Основная навигация">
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
                    onClick={() => triggerHaptic("selection")}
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
