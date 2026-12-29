import { AnimatePresence, motion } from "motion/react";
import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useApp } from "../lib/appContext";
import { useAudioEngine } from "../lib/audioEngine";
import { SPRING_PILL } from "../lib/motion";
import { bindTelegramBackButton, triggerHaptic } from "../lib/telegram";
import { BrandMark } from "./BrandMark";
import { SafeAvatar } from "./SafeAvatar";
import {
  IconCrown,
  IconBack,
  IconSwords,
  IconBell,
  IconClose,
  IconPause,
  IconPlay,
  IconProfile,
  IconUsers,
} from "./Icons";

const NAV_ITEMS = [
  { to: "/", label: "Арена", icon: IconCrown },
  { to: "/battles", label: "Баттлы", icon: IconSwords },
  { to: "/community", label: "Сообщество", icon: IconUsers },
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
  const { user, events, notifications, unreadCount, markNotificationsRead } = useApp();
  const audio = useAudioEngine();
  const location = useLocation();
  const navigate = useNavigate();
  const [notifOpen, setNotifOpen] = useState(false);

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

  const frameClass = user?.equippedFrame && user.equippedFrame !== "default" ? `rank-frame rank-frame--${user.equippedFrame}` : "";
  const progressPct = user?.rank ? Math.round(user.rank.progress * 100) : 0;
  const ringDeg = Math.round((progressPct / 100) * 360);

  return (
    <div className={`app-shell ${wide ? "app-shell--wide" : ""}`}>
      <header className="app-header">
        <div className="row" style={{ gap: 10, minWidth: 0 }}>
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
                flexShrink: 0,
              }}
            >
              <IconBack size={18} />
            </button>
          ) : null}
          {title ? (
            <span className="truncate" style={{ fontSize: 16.5, fontWeight: 800, letterSpacing: "-0.02em" }}>
              {title}
            </span>
          ) : (
            <Link to="/" aria-label="CXRNER ARENA главная">
              <BrandMark />
            </Link>
          )}
        </div>

        <div className="row" style={{ gap: 8, flexShrink: 0 }}>
          {anyLive && title && (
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
          {user && (
            <button
              type="button"
              aria-label="Уведомления"
              onClick={() => {
                triggerHaptic("light");
                setNotifOpen((v) => !v);
                if (!notifOpen && unreadCount > 0) {
                  void markNotificationsRead();
                }
              }}
              style={{
                position: "relative",
                width: 38,
                height: 38,
                borderRadius: "50%",
                background: "rgba(248,247,252,0.08)",
                border: "1px solid rgba(255,255,255,0.14)",
                display: "grid",
                placeItems: "center",
                color: "var(--text-primary)",
              }}
            >
              <IconBell size={18} />
              {unreadCount > 0 && (
                <span
                  style={{
                    position: "absolute",
                    top: -2,
                    right: -2,
                    minWidth: 16,
                    height: 16,
                    borderRadius: 99,
                    background: "var(--live)",
                    color: "#FFFFFF",
                    fontSize: 10,
                    fontWeight: 900,
                    display: "grid",
                    placeItems: "center",
                    padding: "0 4px",
                  }}
                >
                  {unreadCount > 9 ? "9+" : unreadCount}
                </span>
              )}
            </button>
          )}
          <Link
            to="/profile"
            aria-label="Профиль"
            className={frameClass}
            style={{
              width: 38,
              height: 38,
              borderRadius: "50%",
              padding: frameClass ? 2.5 : 2,
              background: frameClass
                ? undefined
                : `conic-gradient(#6ADFFF 0deg, #923DFF ${Math.max(48, ringDeg)}deg, rgba(248,247,252,0.14) ${Math.max(48, ringDeg)}deg 360deg)`,
              display: "grid",
              placeItems: "center",
              boxShadow: "0 4px 16px rgba(146,61,255,0.22)",
            }}
          >
            <SafeAvatar src={user?.avatarUrl} alt={user?.displayName || "C"} size="100%" fontSize={12.5} background="#110C1A" />
          </Link>
        </div>
      </header>

      {/* Slide-down Liquid Glass Notifications Drawer */}
      <AnimatePresence>
        {notifOpen && (
          <motion.div
            key="notif-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="cosmic-sheet-backdrop"
            onClick={() => setNotifOpen(false)}
          >
            <motion.div
              initial={{ y: -24, opacity: 0, scale: 0.96 }}
              animate={{ y: 0, opacity: 1, scale: 1 }}
              exit={{ y: -18, opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.22 }}
              className="cosmic-sheet"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="row-between" style={{ marginBottom: 14 }}>
                <div>
                  <div style={{ fontSize: 16, fontWeight: 900 }}>Уведомления</div>
                  <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>События арены и твои баттлы</div>
                </div>
                <button
                  type="button"
                  onClick={() => setNotifOpen(false)}
                  aria-label="Закрыть"
                  style={{ width: 34, height: 34, borderRadius: 99, background: "rgba(255,255,255,0.08)", display: "grid", placeItems: "center" }}
                >
                  <IconClose size={16} />
                </button>
              </div>

              {notifications.length === 0 ? (
                <div style={{ textAlign: "center", padding: "26px 12px", color: "var(--text-secondary)", fontSize: 13.5 }}>
                  Пока тихо. Когда найдётся соперник или завершится дуэль — уведомление появится здесь и в Telegram-боте.
                </div>
              ) : (
                <div className="col" style={{ gap: 8 }}>
                  {notifications.slice(0, 20).map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        if (n.actionUrl) navigate(n.actionUrl);
                      }}
                      className="liquid-glass"
                      style={{
                        textAlign: "left",
                        padding: "12px 14px",
                        borderRadius: 16,
                        borderColor: n.isRead ? "rgba(255,255,255,0.08)" : "rgba(106,223,255,0.45)",
                      }}
                    >
                      <div className="row-between">
                        <span style={{ fontSize: 13.5, fontWeight: 800 }}>{n.title}</span>
                        {!n.isRead && <span className="live-dot" style={{ background: "var(--accent-b)", boxShadow: "0 0 8px rgba(106,223,255,0.8)" }} />}
                      </div>
                      <div style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 4 }}>{n.body}</div>
                    </button>
                  ))}
                </div>
              )}
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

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
                  : item.to === "/community"
                    ? location.pathname.startsWith("/community") || location.pathname.startsWith("/ranking")
                    : location.pathname.startsWith(item.to);
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  aria-current={active ? "page" : undefined}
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
  );
}
