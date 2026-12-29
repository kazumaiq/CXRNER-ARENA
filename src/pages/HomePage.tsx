import { AnimatePresence, motion } from "motion/react";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { AppShell } from "../components/AppShell";
import {
  IconBroadcast,
  IconCheck,
  IconChevronRight,
  IconCrown,
  IconPlay,
  IconShield,
  IconSpark,
  IconTrophy,
  IconUpload,
} from "../components/Icons";
import { SafeAvatar } from "../components/SafeAvatar";
import { BannerSkeleton, RowSkeleton } from "../components/Skeletons";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { MOTION_EASE, SPRING_PILL } from "../lib/motion";
import { triggerHaptic } from "../lib/telegram";
import { formatBishkek } from "../lib/time";

type FilterKey = "now" | "soon" | "results";

interface KingSnapshot {
  eventId: string;
  throne: {
    championName: string;
    championTrack: string;
    coverUrl: string | null;
    defenses: number;
    currentMatchId: string | null;
    sinceAt?: string | null;
  } | null;
}

interface RankArtist {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  wins: number;
  xp: number;
  rank: { current: string; progress: number };
}

interface RecentResult {
  matchId: string;
  eventId: string;
  eventTitle: string;
  roundLabel: string;
  pairNumber: number;
  winnerSide: "A" | "B" | "TIE" | null;
  scoreA: number | null;
  scoreB: number | null;
  artistA: string;
  artistB: string;
  coverA: string | null;
  coverB: string | null;
  publishedAt: string | null;
}

interface ProfileMini {
  voteHistory?: Array<{ match_id: string }>;
}

const FILTERS: ReadonlyArray<{ key: FilterKey; label: string }> = [
  { key: "now", label: "Сейчас" },
  { key: "soon", label: "Скоро" },
  { key: "results", label: "Итоги" },
];

const MODE_MEDALLIONS = [
  { label: "Сетка", img: "/art/medallion-bracket.webp", ring: "rgba(146,61,255,0.68)", key: "bracket" },
  { label: "Трон", img: "/art/medallion-king.webp", ring: "rgba(106,223,255,0.62)", key: "king" },
  { label: "Челлендж", img: "/art/medallion-challenge.webp", ring: "rgba(193,138,255,0.62)", key: "challenge" },
  { label: "Заявки", img: "/art/medallion-submit.webp", ring: "rgba(255,255,255,0.38)", key: "submit" },
  { label: "Призы", img: "/art/medallion-drop.webp", ring: "rgba(245,206,117,0.58)", key: "drop" },
] as const;

export function HomePage() {
  const { events, eventsLoading, setAmbientMode, user } = useApp();
  const [filter, setFilter] = useState<FilterKey>("now");
  const [activeSlide, setActiveSlide] = useState(0);
  const [king, setKing] = useState<KingSnapshot | null>(null);
  const [artists, setArtists] = useState<RankArtist[]>([]);
  const [results, setResults] = useState<RecentResult[]>([]);
  const [hasVoted, setHasVoted] = useState(false);
  const [hasSubmission, setHasSubmission] = useState(false);
  const carouselRef = useRef<HTMLDivElement | null>(null);
  const navigate = useNavigate();

  useEffect(() => {
    setAmbientMode("neutral");
  }, [setAmbientMode]);

  useEffect(() => {
    void apiFetch<KingSnapshot>("/api/king/latest").then(setKing).catch(() => {});
    void apiFetch<{ winTop: RankArtist[] }>("/api/ranking")
      .then((r) => setArtists(r.winTop.slice(0, 8)))
      .catch(() => {});
    void apiFetch<{ results: RecentResult[] }>("/api/results/recent")
      .then((r) => setResults(r.results.slice(0, 5)))
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!user) {
      setHasVoted(false);
      setHasSubmission(false);
      return;
    }
    void apiFetch<ProfileMini>("/api/profile")
      .then((p) => setHasVoted((p.voteHistory?.length ?? 0) > 0))
      .catch(() => {});
    void apiFetch<{ submissions: unknown[] }>("/api/submissions/mine")
      .then((s) => setHasSubmission((s.submissions?.length ?? 0) > 0))
      .catch(() => {});
  }, [user]);

  const tournament = useMemo(
    () => events.find((e) => e.mode === "tournament") ?? events[0] ?? null,
    [events]
  );
  const blindEvent = useMemo(
    () => events.find((e) => e.mode === "blind_listening") ?? null,
    [events]
  );
  const challengeEvent = useMemo(
    () => events.find((e) => e.mode === "producer_challenge") ?? null,
    [events]
  );
  const kingEvent = useMemo(
    () => events.find((e) => e.mode === "king_of_arena") ?? null,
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

  const slides = useMemo(
    () => [
      {
        id: "demo",
        eyebrow: heroIsLive ? "Слепой раунд" : "Главный турнир",
        eyebrowLive: heroIsLive,
        title: tournament?.title || "DEMO BATTLE / 2027",
        subtitle: heroIsLive
          ? tournament?.activePairLabel || "Слушай вслепую"
          : tournament?.submissionsDeadlineAt
            ? `Дедлайн ${formatBishkek(tournament.submissionsDeadlineAt)}`
            : "Четыре этапа · Слепое прослушивание",
        cta: heroIsLive ? "Слушать пару" : "Подать заявку",
        to: heroIsLive && tournament?.activeMatchId ? `/match/${tournament.activeMatchId}` : "/submit",
        img: "/art/hero-demo-battle.webp",
        glass: "liquid-glass--a",
      },
      {
        id: "king",
        eyebrow: king?.throne ? "Действующий чемпион" : "Трон свободен",
        eyebrowLive: Boolean(kingEvent?.status === "live"),
        title: king?.throne ? king.throne.championName : "KING OF THE ARENA",
        subtitle: king?.throne
          ? `Защит трона: ${king.throne.defenses} · ${king.throne.championTrack}`
          : "Стань первым королём арены CXRNER",
        cta: king?.throne?.currentMatchId ? "Слушать защиту" : "Открыть трон",
        to: king?.throne?.currentMatchId ? `/match/${king.throne.currentMatchId}` : "/king",
        img: "/art/hero-king.webp",
        glass: "liquid-glass--b",
      },
      {
        id: "challenge",
        eyebrow: "Челлендж недели",
        eyebrowLive: challengeEvent?.status === "live",
        title: "PRODUCER CHALLENGE",
        subtitle: challengeEvent?.theme || "Один трек до 60 сек · Слепое голосование",
        cta: "Участвовать",
        to: "/challenge",
        img: "/art/hero-challenge.webp",
        glass: "liquid-glass--a",
      },
      {
        id: "blind",
        eyebrow: "Слепая дуэль",
        eyebrowLive: Boolean(blindEvent?.status === "live"),
        title: "BLIND LISTENING",
        subtitle: blindEvent?.activePairLabel || "Два трека. Имена скрыты до финала",
        cta: blindEvent?.activeMatchId ? "Слушать дуэль" : "Все баттлы",
        to: blindEvent?.activeMatchId ? `/match/${blindEvent.activeMatchId}` : "/battles",
        img: "/art/hero-blind.webp",
        glass: "liquid-glass--chrome",
      },
      {
        id: "drop",
        eyebrow: "Внутренние награды",
        eyebrowLive: false,
        title: "CXRNER DROP",
        subtitle: user ? `Твой баланс: ${user.coins} CX Coins` : "Зарабатывай CX Coins за участие",
        cta: "Открыть призы",
        to: "/drop",
        img: "/art/hero-drop.webp",
        glass: "liquid-glass--gold",
      },
    ],
    [heroIsLive, tournament, king, kingEvent, challengeEvent, blindEvent, user]
  );

  const handleCarouselScroll = () => {
    const el = carouselRef.current;
    if (!el || el.clientWidth === 0) return;
    const idx = Math.round(el.scrollLeft / el.clientWidth);
    if (idx !== activeSlide) setActiveSlide(Math.max(0, Math.min(slides.length - 1, idx)));
  };

  const scrollToSlide = (idx: number) => {
    const el = carouselRef.current;
    if (!el) return;
    triggerHaptic("selection");
    el.scrollTo({ left: idx * el.clientWidth, behavior: "smooth" });
    setActiveSlide(idx);
  };

  const medallionRoute = (key: string) => {
    if (key === "bracket") return tournament ? `/bracket/${tournament.id}` : "/battles";
    if (key === "king") return "/king";
    if (key === "challenge") return "/challenge";
    if (key === "submit") return "/submit";
    return "/drop";
  };

  const missions = [
    {
      id: "m_auth",
      title: "Подключить профиль арены",
      reward: "+XP",
      done: Boolean(user),
      to: "/profile",
    },
    {
      id: "m_vote",
      title: "Проголосовать в слепой дуэли",
      reward: "+20 XP",
      done: hasVoted,
      to: tournament?.activeMatchId ? `/match/${tournament.activeMatchId}` : "/battles",
    },
    {
      id: "m_sub",
      title: "Отправить демку на модерацию",
      reward: "+50 XP",
      done: hasSubmission,
      to: "/submit",
    },
    {
      id: "m_drop",
      title: "Проверить витрину CXRNER DROP",
      reward: "CX",
      done: false,
      to: "/drop",
    },
  ];

  const completedMissions = missions.filter((m) => m.done).length;

  return (
    <AppShell isLive={heroIsLive}>
      <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
        {/* Compact Host/Admin shortcut row (only for host/admin) */}
        {isHost && (
          <div className="row-between" style={{ marginBottom: -8, gap: 8, flexWrap: "wrap" }}>
            <span style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase" }}>
              Управление
            </span>
            <div className="row" style={{ gap: 6 }}>
              <Link to="/admin" className="pill pill--a" style={{ height: 30, padding: "0 11px" }}>
                <IconShield size={13} />
                <span>Админ-панель</span>
              </Link>
              <Link to="/host" className="pill pill--warn" style={{ height: 30, padding: "0 11px" }}>
                <IconBroadcast size={13} />
                <span>Пульт эфира</span>
              </Link>
            </div>
          </div>
        )}

        {/* 1. Horizontal Hero Banner Carousel with bespoke 3D renders */}
        <section aria-label="Главные события">
          {eventsLoading && events.length === 0 ? (
            <BannerSkeleton />
          ) : (
            <>
              <div
                ref={carouselRef}
                onScroll={handleCarouselScroll}
                className="hero-carousel no-scrollbar"
              >
                {slides.map((sl, i) => (
                  <motion.article
                    key={sl.id}
                    initial={i === 0 ? { opacity: 0, y: 12 } : false}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.44, ease: MOTION_EASE }}
                    onClick={() => {
                      triggerHaptic("light");
                      navigate(sl.to);
                    }}
                    className={`hero-slide liquid-glass ${sl.glass}`}
                  >
                    <img
                      src={sl.img}
                      alt=""
                      aria-hidden="true"
                      className="hero-slide-img"
                      loading={i === 0 ? "eager" : "lazy"}
                    />
                    <div className="hero-slide-scrim" aria-hidden="true" />

                    <div style={{ position: "relative", zIndex: 2, maxWidth: "66%" }}>
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 6,
                          fontSize: 10.5,
                          fontWeight: 800,
                          letterSpacing: "0.1em",
                          textTransform: "uppercase",
                          color: sl.eyebrowLive ? "#FF94B1" : "var(--text-secondary)",
                        }}
                      >
                        {sl.eyebrowLive && <span className="live-dot" />}
                        {sl.eyebrow}
                      </span>

                      <h1
                        style={{
                          margin: "7px 0 5px",
                          fontSize: 24,
                          lineHeight: 1.05,
                          fontWeight: 800,
                          letterSpacing: "-0.03em",
                        }}
                      >
                        {sl.title}
                      </h1>

                      <p
                        style={{
                          margin: 0,
                          fontSize: 12.5,
                          fontWeight: 600,
                          color: "var(--text-secondary)",
                          lineHeight: 1.32,
                          display: "-webkit-box",
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: "vertical",
                          overflow: "hidden",
                        }}
                      >
                        {sl.subtitle}
                      </p>
                    </div>

                    <div style={{ position: "relative", zIndex: 2, display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                      <button
                        type="button"
                        className="btn-milky"
                        style={{ minHeight: 40, padding: "0 18px", fontSize: 13 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          triggerHaptic("light");
                          navigate(sl.to);
                        }}
                      >
                        {sl.eyebrowLive && <IconPlay size={13} />}
                        {sl.cta}
                      </button>
                      <span
                        className="tabular"
                        style={{
                          fontSize: 10.5,
                          fontWeight: 700,
                          color: "rgba(248,247,252,0.58)",
                          padding: "4px 8px",
                          borderRadius: 99,
                          background: "rgba(4,3,8,0.48)",
                          backdropFilter: "blur(8px)",
                        }}
                      >
                        0{i + 1}/0{slides.length}
                      </span>
                    </div>
                  </motion.article>
                ))}
              </div>

              {/* Carousel pagination dots */}
              <div className="row" style={{ justifyContent: "center", gap: 6, marginTop: 10 }}>
                {slides.map((sl, i) => {
                  const active = i === activeSlide;
                  return (
                    <button
                      key={sl.id}
                      type="button"
                      aria-label={`Баннер ${i + 1}`}
                      onClick={() => scrollToSlide(i)}
                      style={{
                        height: 5,
                        width: active ? 22 : 5,
                        borderRadius: 99,
                        background: active ? "#FFFFFF" : "rgba(248,247,252,0.22)",
                        transition: "width 240ms var(--ease-glass), background 200ms ease",
                      }}
                    />
                  );
                })}
              </div>
            </>
          )}
        </section>

        {/* 2. 5 Circular 3D Art Mode Medallions */}
        <section
          aria-label="Игровые режимы"
          style={{ display: "grid", gridTemplateColumns: "repeat(5, 1fr)", gap: 8 }}
        >
          {MODE_MEDALLIONS.map((m) => (
            <Link
              key={m.key}
              to={medallionRoute(m.key)}
              onClick={() => triggerHaptic("light")}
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
                  width: 58,
                  height: 58,
                  borderRadius: "50%",
                  padding: 2,
                  background: `linear-gradient(145deg, ${m.ring}, rgba(255,255,255,0.12))`,
                  boxShadow: "0 10px 22px rgba(0,0,0,0.48)",
                  display: "grid",
                  placeItems: "center",
                }}
              >
                <img
                  src={m.img}
                  alt=""
                  aria-hidden="true"
                  style={{
                    width: "100%",
                    height: "100%",
                    borderRadius: "50%",
                    objectFit: "cover",
                    background: "#06040B",
                  }}
                />
              </span>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 700,
                  color: "var(--text-secondary)",
                  textAlign: "center",
                  whiteSpace: "nowrap",
                }}
              >
                {m.label}
              </span>
            </Link>
          ))}
        </section>

        {/* 3. Personal Progress HUD */}
        <section className="liquid-glass liquid-glass--chrome" style={{ borderRadius: 22, padding: "14px 16px" }}>
          {user ? (
            <Link to="/profile" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div className="row-between">
                <div className="row" style={{ gap: 10, minWidth: 0 }}>
                  <div className="rank-frame" style={{ width: 42, height: 42, flexShrink: 0 }}>
                    <SafeAvatar src={user.avatarUrl} alt={user.displayName} size="100%" fontSize={14} background="#0B0814" />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div className="truncate" style={{ fontSize: 15, fontWeight: 800 }}>
                      {user.displayName}
                    </div>
                    <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--accent-b)" }}>
                      {user.rank.current} · <AnimatedNumber value={user.wins} suffix=" поб." />
                    </div>
                  </div>
                </div>
                <span className="pill pill--gold">
                  <AnimatedNumber value={user.coins} suffix=" CX" />
                </span>
              </div>

              <div>
                <div className="row-between" style={{ fontSize: 11.5, color: "var(--text-secondary)", marginBottom: 5 }}>
                  <AnimatedNumber value={user.xp} suffix=" XP" />
                  <span className="tabular">
                    {user.rank.next ? `До ${user.rank.next}: ${user.rank.remaining} XP` : "Макс. ранг"}
                  </span>
                </div>
                <div style={{ height: 6, borderRadius: 99, background: "rgba(255,255,255,0.1)", overflow: "hidden" }}>
                  <motion.span
                    initial={{ width: 0 }}
                    animate={{ width: `${Math.max(4, Math.round(user.rank.progress * 100))}%` }}
                    transition={{ duration: 0.7, ease: MOTION_EASE }}
                    style={{
                      display: "block",
                      height: "100%",
                      borderRadius: 99,
                      background: "linear-gradient(90deg, #923DFF, #6ADFFF)",
                    }}
                  />
                </div>
              </div>
            </Link>
          ) : (
            <div className="row-between" style={{ gap: 12 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontSize: 14.5, fontWeight: 800 }}>Твой аккаунт арены</div>
                <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
                  Открой в Telegram, чтобы копить XP, ранги и CX Coins
                </div>
              </div>
              <Link to="/profile" className="btn-ghost" style={{ minHeight: 38, padding: "0 14px", fontSize: 12.5, flexShrink: 0 }}>
                Войти
              </Link>
            </div>
          )}
        </section>

        {/* 4. Filterable Battles & Events */}
        <section style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div className="section-head">
            <div
              role="tablist"
              aria-label="Фильтр событий"
              style={{
                display: "inline-flex",
                padding: 3,
                borderRadius: 999,
                background: "rgba(18, 13, 28, 0.88)",
                border: "1px solid rgba(255,255,255,0.09)",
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
                    onClick={() => {
                      triggerHaptic("selection");
                      setFilter(f.key);
                    }}
                    style={{
                      position: "relative",
                      minHeight: 34,
                      padding: "0 14px",
                      borderRadius: 999,
                      fontSize: 12.5,
                      fontWeight: 700,
                      color: active ? "#FFFFFF" : "var(--text-secondary)",
                      zIndex: 1,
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
                          background: "linear-gradient(135deg, #A357FF, #7326DF)",
                          boxShadow: "0 4px 16px rgba(146,61,255,0.42)",
                          zIndex: -1,
                        }}
                      />
                    )}
                    {f.label}
                  </button>
                );
              })}
            </div>
            <Link to="/battles" className="section-link">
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
            >
              {eventsLoading && filteredEvents.length === 0 ? (
                <RowSkeleton count={3} />
              ) : filteredEvents.length === 0 ? (
                <div
                  className="liquid-glass"
                  style={{
                    borderRadius: 24,
                    padding: "24px 18px",
                    textAlign: "center",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <img
                    src="/art/cxrner-emblem.webp"
                    alt=""
                    width={54}
                    height={54}
                    style={{ borderRadius: 14, border: "1px solid rgba(255,255,255,0.16)" }}
                  />
                  <div style={{ fontSize: 16, fontWeight: 800 }}>
                    {filter === "now"
                      ? "Сейчас эфир готовится"
                      : filter === "soon"
                        ? "Анонсы появятся скоро"
                        : "Итогов пока нет"}
                  </div>
                  <div style={{ fontSize: 13, color: "var(--text-secondary)", maxWidth: 280 }}>
                    {filter === "now"
                      ? "Подай свою демку в следующий раунд или загляни на трон арены."
                      : "Как только ведущий откроет сезон или опубликует пары, они появятся здесь."}
                  </div>
                  <div className="row" style={{ gap: 8, marginTop: 4, flexWrap: "wrap", justifyContent: "center" }}>
                    <Link to="/submit" className="btn-milky" style={{ minHeight: 40, fontSize: 13, padding: "0 16px" }}>
                      <IconUpload size={14} />
                      Подать демо
                    </Link>
                    <Link to="/king" className="btn-ghost" style={{ minHeight: 40, fontSize: 13, padding: "0 16px" }}>
                      <IconCrown size={14} />
                      Открыть трон
                    </Link>
                  </div>
                </div>
              ) : (
                <div className="liquid-glass" style={{ borderRadius: 22, padding: 6 }}>
                  {filteredEvents.map((ev, idx) => {
                    const target =
                      ev.mode === "king_of_arena"
                        ? "/king"
                        : ev.mode === "producer_challenge"
                          ? "/challenge"
                          : ev.activeMatchId
                            ? `/match/${ev.activeMatchId}`
                            : `/bracket/${ev.id}`;
                    const thumb =
                      ev.mode === "king_of_arena"
                        ? "/art/medallion-king.webp"
                        : ev.mode === "producer_challenge"
                          ? "/art/medallion-challenge.webp"
                          : ev.mode === "blind_listening"
                            ? "/art/medallion-submit.webp"
                            : "/art/medallion-bracket.webp";
                    return (
                      <div key={ev.id}>
                        {idx > 0 && <div className="editorial-divider" />}
                        <Link to={target} className="editorial-row">
                          <img
                            src={thumb}
                            alt=""
                            width={48}
                            height={48}
                            style={{
                              borderRadius: 13,
                              objectFit: "cover",
                              flexShrink: 0,
                              border: "1px solid rgba(255,255,255,0.14)",
                            }}
                          />
                          <div style={{ flex: 1, minWidth: 0 }}>
                            <div className="row" style={{ gap: 6 }}>
                              <span className="truncate" style={{ fontSize: 14.5, fontWeight: 800 }}>
                                {ev.title}
                              </span>
                              {ev.status === "live" && (
                                <span className="pill pill--live" style={{ height: 20, padding: "0 7px", fontSize: 10 }}>
                                  Live
                                </span>
                              )}
                            </div>
                            <div className="truncate" style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
                              {ev.activePairLabel
                                ? `${ev.activePairLabel} · Слушай вслепую`
                                : ev.submissionsDeadlineAt
                                  ? `До ${formatBishkek(ev.submissionsDeadlineAt)} (Бишкек)`
                                  : ev.subtitle}
                            </div>
                          </div>
                          <IconChevronRight size={17} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
                        </Link>
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </section>

        {/* 5. Arena Champion Spotlight */}
        <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="section-head">
            <h2 className="section-title">Чемпион арены</h2>
            <Link to="/king" className="section-link">
              <span>К трону</span>
              <IconChevronRight size={14} />
            </Link>
          </div>
          <Link
            to="/king"
            className="liquid-glass liquid-glass--b"
            style={{
              borderRadius: 24,
              overflow: "hidden",
              position: "relative",
              minHeight: 132,
              padding: "16px 18px",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <img
              src="/art/hero-king.webp"
              alt=""
              aria-hidden="true"
              style={{
                position: "absolute",
                inset: 0,
                width: "100%",
                height: "100%",
                objectFit: "cover",
                objectPosition: "80% center",
                opacity: 0.62,
                pointerEvents: "none",
              }}
            />
            <div className="hero-slide-scrim" aria-hidden="true" />
            <div style={{ position: "relative", zIndex: 2, maxWidth: "66%" }}>
              <span className="pill pill--gold" style={{ height: 22, fontSize: 10, marginBottom: 6 }}>
                <IconCrown size={12} />
                {king?.throne ? `Защит: ${king.throne.defenses}` : "Трон свободен"}
              </span>
              <div style={{ fontSize: 20, fontWeight: 800, letterSpacing: "-0.025em", lineHeight: 1.1 }}>
                {king?.throne ? king.throne.championName : "Стань первым королём"}
              </div>
              <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 4 }}>
                {king?.throne ? king.throne.championTrack : "Брось вызов и удерживай трон"}
              </div>
            </div>
            {king?.throne?.coverUrl && (
              <img
                src={king.throne.coverUrl}
                alt={king.throne.championName}
                width={74}
                height={74}
                style={{
                  position: "relative",
                  zIndex: 2,
                  borderRadius: 18,
                  objectFit: "cover",
                  border: "1.5px solid rgba(245,206,117,0.65)",
                  boxShadow: "0 12px 28px rgba(0,0,0,0.6)",
                  flexShrink: 0,
                }}
              />
            )}
          </Link>
        </section>

        {/* 6. Weekly Missions */}
        <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="section-head">
            <h2 className="section-title">Еженедельные задания</h2>
            <span className="pill pill--chrome tabular" style={{ height: 24, fontSize: 11 }}>
              {completedMissions}/{missions.length}
            </span>
          </div>
          <div className="liquid-glass" style={{ borderRadius: 22, padding: 6 }}>
            {missions.map((m, idx) => (
              <div key={m.id}>
                {idx > 0 && <div className="editorial-divider" />}
                <Link to={m.to} className="editorial-row" style={{ padding: "11px 10px" }}>
                  <span
                    style={{
                      width: 28,
                      height: 28,
                      borderRadius: "50%",
                      display: "grid",
                      placeItems: "center",
                      flexShrink: 0,
                      background: m.done ? "rgba(90,240,181,0.18)" : "rgba(255,255,255,0.06)",
                      border: `1px solid ${m.done ? "rgba(90,240,181,0.48)" : "rgba(255,255,255,0.14)"}`,
                      color: m.done ? "var(--ok)" : "var(--text-muted)",
                    }}
                  >
                    {m.done ? <IconCheck size={14} /> : <IconSpark size={13} />}
                  </span>
                  <span
                    style={{
                      flex: 1,
                      fontSize: 13.5,
                      fontWeight: 600,
                      color: m.done ? "var(--text-secondary)" : "var(--text-primary)",
                      textDecoration: m.done ? "line-through" : "none",
                    }}
                  >
                    {m.title}
                  </span>
                  <span className={`pill ${m.done ? "pill--ok" : "pill--a"}`} style={{ height: 22, fontSize: 10 }}>
                    {m.done ? "Готово" : m.reward}
                  </span>
                </Link>
              </div>
            ))}
          </div>
        </section>

        {/* 7. Popular Artists Strip */}
        <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="section-head">
            <h2 className="section-title">Артисты арены</h2>
            <Link to="/ranking" className="section-link">
              <span>Рейтинг</span>
              <IconChevronRight size={14} />
            </Link>
          </div>

          {artists.length === 0 ? (
            <div className="liquid-glass" style={{ borderRadius: 20, padding: "16px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
              <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                Участники появятся после первых баттлов сезона.
              </div>
              <Link to="/submit" className="btn-ghost" style={{ minHeight: 36, fontSize: 12, padding: "0 12px", flexShrink: 0 }}>
                Стать первым
              </Link>
            </div>
          ) : (
            <div className="row no-scrollbar" style={{ overflowX: "auto", gap: 12, margin: "0 -16px", padding: "2px 16px" }}>
              {artists.map((a, idx) => (
                <Link
                  key={a.id}
                  to={`/u/${a.id}`}
                  className="liquid-glass"
                  style={{
                    flex: "0 0 112px",
                    borderRadius: 20,
                    padding: "12px 10px",
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    gap: 8,
                    textAlign: "center",
                  }}
                >
                  <div
                    className={`rank-frame ${idx === 0 ? "rank-frame--gold" : idx === 1 ? "rank-frame--silver" : idx === 2 ? "rank-frame--bronze" : ""}`}
                    style={{ width: 54, height: 54 }}
                  >
                    <SafeAvatar src={a.avatarUrl} alt={a.displayName} size="100%" fontSize={16} background="#0D0916" />
                  </div>
                  <div style={{ width: "100%" }}>
                    <div className="truncate" style={{ fontSize: 12.5, fontWeight: 800 }}>
                      {a.displayName}
                    </div>
                    <div style={{ fontSize: 10.5, color: "var(--text-secondary)" }}>
                      {a.wins > 0 ? `${a.wins} поб.` : `${a.xp} XP`}
                    </div>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* 8. Recent Revealed Results */}
        <section style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div className="section-head">
            <h2 className="section-title">Последние результаты</h2>
            <Link to="/battles" className="section-link">
              <span>Архив</span>
              <IconChevronRight size={14} />
            </Link>
          </div>
          {results.length === 0 ? (
            <div className="liquid-glass" style={{ borderRadius: 20, padding: "16px", display: "flex", alignItems: "center", gap: 12 }}>
              <IconTrophy size={20} style={{ color: "var(--text-muted)", flexShrink: 0 }} />
              <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
                Опубликованные итоги раундов появятся здесь сразу после раскрытия на сцене.
              </div>
            </div>
          ) : (
            <div className="liquid-glass" style={{ borderRadius: 22, padding: 6 }}>
              {results.map((r, idx) => (
                <div key={r.matchId}>
                  {idx > 0 && <div className="editorial-divider" />}
                  <Link to={`/match/${r.matchId}`} className="editorial-row">
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 700 }}>
                        {r.roundLabel} · Пара {String(r.pairNumber).padStart(2, "0")}
                      </div>
                      <div className="truncate" style={{ fontSize: 14, fontWeight: 800, marginTop: 2 }}>
                        {r.artistA} <span style={{ color: "var(--text-muted)", fontWeight: 600 }}>vs</span> {r.artistB}
                      </div>
                    </div>
                    <div style={{ textAlign: "right", flexShrink: 0 }}>
                      {r.scoreA !== null && r.scoreB !== null && (
                        <div className="tabular" style={{ fontSize: 15, fontWeight: 800 }}>
                          {r.scoreA} : {r.scoreB}
                        </div>
                      )}
                      <span
                        className={`pill ${r.winnerSide === "B" ? "pill--b" : r.winnerSide === "A" ? "pill--a" : "pill--chrome"}`}
                        style={{ height: 20, fontSize: 9.5, marginTop: 2 }}
                      >
                        {r.winnerSide === "TIE" ? "Ничья" : `Поб. ${r.winnerSide}`}
                      </span>
                    </div>
                  </Link>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </AppShell>
  );
}
