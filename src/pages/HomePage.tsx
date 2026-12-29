import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AppShell } from "../components/AppShell";
import {
  IconBracket,
  IconBroadcast,
  IconChevronRight,
  IconCrown,
  IconGift,
  IconPlay,
  IconSpark,
  IconUpload,
} from "../components/Icons";
import { SplitVinyl } from "../components/SplitVinyl";
import { useApp } from "../lib/appContext";
import { MOTION_EASE, SPRING_PILL } from "../lib/motion";
import { formatBishkek } from "../lib/time";

type FilterKey = "now" | "soon" | "results";

const FILTERS: ReadonlyArray<{ key: FilterKey; label: string }> = [
  { key: "now", label: "Сейчас" },
  { key: "soon", label: "Скоро" },
  { key: "results", label: "Итоги" },
];

export function HomePage() {
  const { events, eventsLoading, setAmbientMode, user } = useApp();
  const [filter, setFilter] = useState<FilterKey>("now");
  const navigate = useNavigate();

  useEffect(() => {
    setAmbientMode("neutral");
  }, [setAmbientMode]);

  const tournament = useMemo(
    () => events.find((e) => e.mode === "tournament") ?? events[0] ?? null,
    [events]
  );

  const filteredEvents = useMemo(() => {
    if (filter === "now") {
      return events.filter((e) => e.status === "live" || e.status === "submissions_open");
    }
    if (filter === "soon") {
      return events.filter((e) => e.status === "upcoming" || e.status === "submissions_open");
    }
    return events.filter((e) => e.revealedMatches > 0 || e.status === "ended");
  }, [events, filter]);

  const isHost = user?.role === "host" || user?.role === "admin";
  const heroIsLive = tournament?.status === "live" && Boolean(tournament.activeMatchId);
  const heroPairText = tournament?.activePairLabel || "Пара 02 из 04";

  const quickActions = [
    {
      label: "Сетка",
      to: tournament ? `/bracket/${tournament.id}` : "/battles",
      icon: IconBracket,
      grad: "linear-gradient(145deg, rgba(146,61,255,0.45), rgba(23,17,34,0.92))",
      ring: "rgba(146,61,255,0.55)",
    },
    {
      label: "Трон",
      to: "/king",
      icon: IconCrown,
      grad: "linear-gradient(145deg, rgba(106,223,255,0.34), rgba(23,17,34,0.92))",
      ring: "rgba(106,223,255,0.5)",
    },
    {
      label: "Челлендж",
      to: "/challenge",
      icon: IconSpark,
      grad: "linear-gradient(145deg, rgba(186,104,255,0.38), rgba(23,17,34,0.92))",
      ring: "rgba(186,104,255,0.5)",
    },
    {
      label: "Заявки",
      to: "/submit",
      icon: IconUpload,
      grad: "linear-gradient(145deg, rgba(106,223,255,0.28), rgba(146,61,255,0.22))",
      ring: "rgba(248,247,252,0.28)",
    },
    {
      label: "Призы",
      to: "/drop",
      icon: IconGift,
      grad: "linear-gradient(145deg, rgba(146,61,255,0.36), rgba(106,223,255,0.2))",
      ring: "rgba(146,61,255,0.45)",
    },
  ];

  return (
    <AppShell isLive={heroIsLive}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {/* Compact horizontal filter tabs with shared sliding pill */}
        <div className="row" style={{ gap: 8, paddingTop: 2 }}>
          <div
            role="tablist"
            aria-label="Фильтр событий"
            style={{
              display: "inline-flex",
              padding: 4,
              borderRadius: 999,
              background: "rgba(23, 17, 34, 0.84)",
              border: "1px solid rgba(248,247,252,0.08)",
              gap: 2,
            }}
          >
            {FILTERS.map((f) => {
              const active = filter === f.key;
              return (
                <button
                  key={f.key}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => setFilter(f.key)}
                  style={{
                    position: "relative",
                    minHeight: 36,
                    padding: "0 16px",
                    borderRadius: 999,
                    fontSize: 13,
                    fontWeight: 700,
                    color: active ? "#FFFFFF" : "var(--text-secondary)",
                    zIndex: 1,
                    transition: "color 180ms ease",
                  }}
                >
                  {active && (
                    <motion.span
                      layoutId="home-filter-pill"
                      transition={SPRING_PILL}
                      style={{
                        position: "absolute",
                        inset: 0,
                        borderRadius: 999,
                        background: "linear-gradient(135deg, #923DFF, #6B2CE8)",
                        boxShadow: "0 6px 18px rgba(146,61,255,0.4)",
                        zIndex: -1,
                      }}
                    />
                  )}
                  {f.label}
                </button>
              );
            })}
          </div>

          {isHost && (
            <Link
              to="/host"
              className="pill pill--warn"
              style={{ marginLeft: "auto", minHeight: 36, padding: "0 12px" }}
            >
              <IconBroadcast size={14} />
              <span>Пульт</span>
            </Link>
          )}
        </div>

        {/* Wide Hero Banner (~204px) with right-bleeding Split Vinyl */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.42, ease: MOTION_EASE }}
          onClick={() =>
            navigate(
              heroIsLive && tournament?.activeMatchId
                ? `/match/${tournament.activeMatchId}`
                : "/submit"
            )
          }
          className="glass-panel"
          style={{
            position: "relative",
            height: 204,
            borderRadius: "var(--r-banner)",
            overflow: "hidden",
            cursor: "pointer",
            background:
              "radial-gradient(110% 130% at 86% 46%, rgba(146,61,255,0.42) 0%, rgba(106,223,255,0.16) 44%, rgba(18,12,28,0.96) 78%)",
            borderColor: "rgba(248,247,252,0.12)",
            borderTopColor: "rgba(248,247,252,0.34)",
            padding: "20px 18px",
            display: "flex",
            flexDirection: "column",
            justifyContent: "space-between",
          }}
        >
          {/* Bleeding Split Vinyl art on the right */}
          <div
            style={{
              position: "absolute",
              right: -76,
              top: "50%",
              transform: "translateY(-50%)",
              pointerEvents: "none",
              zIndex: 1,
            }}
          >
            <SplitVinyl size={244} activeSide="A" playing={heroIsLive} />
          </div>

          {/* Protective gradient scrim keeping hero typography crisp over vinyl */}
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              inset: 0,
              zIndex: 3,
              pointerEvents: "none",
              background:
                "linear-gradient(90deg, rgba(12,8,20,0.92) 0%, rgba(12,8,20,0.58) 54%, transparent 82%)",
            }}
          />

          <div style={{ position: "relative", zIndex: 4, maxWidth: "62%" }}>
            <span
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: 6,
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                color: heroIsLive ? "#D4B3FF" : "var(--text-secondary)",
              }}
            >
              {heroIsLive ? (
                <>
                  <span className="live-dot" />
                  Слепой раунд
                </>
              ) : (
                "Приём заявок открыт"
              )}
            </span>

            <h1
              style={{
                margin: "6px 0 4px",
                fontSize: 25,
                lineHeight: 1.06,
                fontWeight: 800,
                letterSpacing: "-0.03em",
                color: "var(--text-primary)",
              }}
            >
              {tournament?.title || "DEMO BATTLE / 2027"}
            </h1>

            <p style={{ margin: 0, fontSize: 13, fontWeight: 600, color: "var(--text-secondary)" }}>
              {heroIsLive
                ? heroPairText
                : tournament?.submissionsDeadlineAt
                  ? `Дедлайн ${formatBishkek(tournament.submissionsDeadlineAt)}`
                  : "Бишкек · Asia/Bishkek"}
            </p>
          </div>

          <div style={{ position: "relative", zIndex: 4 }}>
            <button
              type="button"
              className="btn-milky"
              style={{ minHeight: 42, padding: "0 18px", fontSize: 13 }}
              onClick={(e) => {
                e.stopPropagation();
                navigate(
                  heroIsLive && tournament?.activeMatchId
                    ? `/match/${tournament.activeMatchId}`
                    : "/submit"
                );
              }}
            >
              {heroIsLive ? (
                <>
                  <IconPlay size={14} />
                  Слушать пару
                </>
              ) : (
                "Подать заявку"
              )}
            </button>
          </div>
        </motion.section>

        {/* 5 circular quick-action shortcuts */}
        <section
          aria-label="Быстрые переходы"
          style={{
            display: "grid",
            gridTemplateColumns: "repeat(5, 1fr)",
            gap: 8,
            paddingTop: 2,
          }}
        >
          {quickActions.map((qa) => {
            const Icon = qa.icon;
            return (
              <Link
                key={qa.label}
                to={qa.to}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 6,
                  minWidth: 0,
                }}
              >
                <span
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: "50%",
                    background: qa.grad,
                    border: `1px solid ${qa.ring}`,
                    boxShadow: "inset 0 1px 0 rgba(248,247,252,0.28), 0 8px 18px rgba(0,0,0,0.34)",
                    display: "grid",
                    placeItems: "center",
                    color: "var(--text-primary)",
                    transition: "transform 160ms ease",
                  }}
                >
                  <Icon size={22} />
                </span>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: "var(--text-secondary)",
                    textAlign: "center",
                    lineHeight: 1.15,
                    whiteSpace: "nowrap",
                  }}
                >
                  {qa.label}
                </span>
              </Link>
            );
          })}
        </section>

        {/* Live / Upcoming Battles list — visible right on first screen */}
        <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="row-between">
            <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, letterSpacing: "-0.02em" }}>
              {filter === "now"
                ? "В эфире"
                : filter === "soon"
                  ? "Ближайшие баттлы"
                  : "Опубликованные итоги"}
            </h2>
            <Link
              to="/battles"
              className="row"
              style={{ fontSize: 12, fontWeight: 600, color: "var(--text-secondary)", gap: 2 }}
            >
              <span>Все</span>
              <IconChevronRight size={14} />
            </Link>
          </div>

          <AnimatePresence mode="wait">
            <motion.div
              key={filter}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.22, ease: MOTION_EASE }}
              style={{ display: "flex", flexDirection: "column", gap: 10 }}
            >
              {eventsLoading && filteredEvents.length === 0 ? (
                <div
                  className="glass-panel"
                  style={{ borderRadius: 20, padding: 18, color: "var(--text-secondary)", fontSize: 14 }}
                >
                  Загружаем арену...
                </div>
              ) : filteredEvents.length === 0 ? (
                <div
                  className="glass-panel"
                  style={{ borderRadius: 20, padding: 20, textAlign: "center", color: "var(--text-secondary)", fontSize: 14 }}
                >
                  В этой вкладке пока пусто. Загляни позже или переключи фильтр.
                </div>
              ) : (
                filteredEvents.map((ev) => {
                  const target =
                    ev.mode === "king_of_arena"
                      ? "/king"
                      : ev.mode === "producer_challenge"
                        ? "/challenge"
                        : ev.activeMatchId
                          ? `/match/${ev.activeMatchId}`
                          : `/bracket/${ev.id}`;
                  return (
                    <Link
                      key={ev.id}
                      to={target}
                      className="glass-panel"
                      style={{
                        borderRadius: 20,
                        padding: "14px 16px",
                        display: "flex",
                        alignItems: "center",
                        gap: 12,
                        minHeight: 72,
                      }}
                    >
                      <span
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 14,
                          flexShrink: 0,
                          background:
                            ev.mode === "king_of_arena"
                              ? "rgba(106,223,255,0.16)"
                              : "rgba(146,61,255,0.18)",
                          border: "1px solid rgba(248,247,252,0.12)",
                          display: "grid",
                          placeItems: "center",
                          color: ev.mode === "king_of_arena" ? "var(--accent-b)" : "#C99FFF",
                        }}
                      >
                        {ev.mode === "king_of_arena" ? (
                          <IconCrown size={20} />
                        ) : ev.mode === "producer_challenge" ? (
                          <IconSpark size={20} />
                        ) : (
                          <IconBracket size={20} />
                        )}
                      </span>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div className="row" style={{ gap: 6 }}>
                          <span className="truncate" style={{ fontSize: 15, fontWeight: 700 }}>
                            {ev.title}
                          </span>
                          {ev.status === "live" && (
                            <span className="pill pill--live" style={{ height: 20, padding: "0 7px", fontSize: 10 }}>
                              Live
                            </span>
                          )}
                        </div>
                        <div className="truncate" style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 2 }}>
                          {ev.activePairLabel
                            ? `${ev.activePairLabel} · Слушай вслепую`
                            : ev.submissionsDeadlineAt
                              ? `До ${formatBishkek(ev.submissionsDeadlineAt)} (Бишкек)`
                              : ev.subtitle}
                        </div>
                      </div>
                      <IconChevronRight size={18} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
                    </Link>
                  );
                })
              )}
            </motion.div>
          </AnimatePresence>
        </section>
      </div>
    </AppShell>
  );
}
