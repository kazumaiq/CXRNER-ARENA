import { motion } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  GAME_MODE_SHORT_RU,
  type ActivityFeedDTO,
  type GameMode,
  type QuestDTO,
} from "../../shared/types";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { AppShell } from "../components/AppShell";
import {
  IconCheck,
  IconChevronRight,
  IconCrown,
  IconFlame,
  IconPlay,
  IconSpark,
  IconSwords,
  IconTrophy,
  IconUsers,
} from "../components/Icons";
import { MatchmakingModal } from "../components/MatchmakingModal";
import { SplitVinyl } from "../components/SplitVinyl";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { triggerHaptic } from "../lib/telegram";
import { formatCountdown } from "../lib/time";

interface ActiveBattleItem {
  matchId: string;
  eventId: string;
  eventTitle: string;
  gameMode: GameMode;
  roundLabel: string;
  status: string;
  votingClosesAt: string | null;
  isBlind: boolean;
  isMine: boolean;
  votesCount: number;
  pctA: number | null;
  pctB: number | null;
  sideA: { name: string; title: string; genre: string; coverUrl: string | null };
  sideB: { name: string; title: string; genre: string; coverUrl: string | null };
}

interface SeasonResp {
  season: { id: string; number: number; title: string; subtitle: string; endsAt: string } | null;
  stats: { searching: number; activeBattles: number; players: number };
}

interface KingResp {
  throne: { championName: string; championTrack: string; defenses: number; championCoverUrl: string | null } | null;
}

const MODE_CARDS: Array<{
  mode: GameMode | "tournaments" | "special";
  title: string;
  sub: string;
  img: string;
  accent: string;
  to?: string;
}> = [
  { mode: "quick_battle", title: "Quick Battle", sub: "Дуэль 24/7 за пару секунд", img: "/art/hero-blind.webp", accent: "#923DFF" },
  { mode: "ranked_battle", title: "Ranked MMR", sub: "Дивизионы и серии побед", img: "/art/hero-demo-battle.webp", accent: "#F5CE75" },
  { mode: "blind_listening", title: "Blind Listening", sub: "Имена скрыты до финала", img: "/art/hero-blind.webp", accent: "#6ADFFF" },
  { mode: "king_of_arena", title: "King of Arena", sub: "Штурмуй трон чемпиона", img: "/art/hero-king.webp", accent: "#FF7B54", to: "/king" },
  { mode: "producer_challenge", title: "Challenge", sub: "Тема недели и приз", img: "/art/hero-challenge.webp", accent: "#5AF0B5", to: "/challenge" },
  { mode: "friend_battle", title: "Friend Battle", sub: "Вызов другу по ссылке", img: "/art/medallion-submit.webp", accent: "#C18AFF" },
  { mode: "tournaments", title: "Турниры", sub: "Сетки 4 / 8 / 16 / 32+", img: "/art/medallion-bracket.webp", accent: "#6ADFFF", to: "/battles?tab=tournaments" },
  { mode: "special", title: "Спецэфиры", sub: "DEMO BATTLE 2027", img: "/art/hero-drop.webp", accent: "#F5CE75", to: "/battles?tab=special" },
];

export function HomePage() {
  const { user, setAmbientMode, triggerCelebration, refreshMe } = useApp();
  const navigate = useNavigate();

  const [seasonInfo, setSeasonInfo] = useState<SeasonResp | null>(null);
  const [battles, setBattles] = useState<ActiveBattleItem[]>([]);
  const [quests, setQuests] = useState<QuestDTO[]>([]);
  const [feed, setFeed] = useState<ActivityFeedDTO[]>([]);
  const [king, setKing] = useState<KingResp["throne"]>(null);
  const [queueCount, setQueueCount] = useState(0);

  const [mmOpen, setMmOpen] = useState(false);
  const [mmMode, setMmMode] = useState<GameMode>("quick_battle");
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [, setTick] = useState(0);

  const loadData = useCallback(async () => {
    const [sRes, bRes, qRes, fRes, kRes] = await Promise.allSettled([
      apiFetch<SeasonResp>("/api/seasons/current"),
      apiFetch<{ battles: ActiveBattleItem[] }>("/api/battles/active?status=live"),
      apiFetch<{ quests: QuestDTO[] }>("/api/quests"),
      apiFetch<{ feed: ActivityFeedDTO[] }>("/api/community/feed"),
      apiFetch<KingResp>("/api/king"),
    ]);
    if (sRes.status === "fulfilled") setSeasonInfo(sRes.value);
    if (bRes.status === "fulfilled") setBattles(bRes.value.battles);
    if (qRes.status === "fulfilled") setQuests(qRes.value.quests);
    if (fRes.status === "fulfilled") setFeed(fRes.value.feed);
    if (kRes.status === "fulfilled") setKing(kRes.value.throne);

    if (user) {
      apiFetch<{ entries: Array<{ status: string; matchedMatchId: string | null }> }>("/api/matchmaking/status")
        .then((r) => setQueueCount(r.entries.filter((e) => e.status === "searching").length))
        .catch(() => {});
    }
  }, [user]);

  useEffect(() => {
    setAmbientMode("neutral");
    void loadData();
    const timer = window.setInterval(() => setTick((t) => t + 1), 1000);
    return () => window.clearInterval(timer);
  }, [setAmbientMode, loadData]);

  const openMatchmaker = (mode: GameMode) => {
    triggerHaptic("light");
    setMmMode(mode);
    setMmOpen(true);
  };

  const handleClaimQuest = async (questId: string) => {
    setClaimingId(questId);
    try {
      const res = await apiFetch<{ ok: true; xp: number; coins: number }>(`/api/quests/${questId}/claim`, {
        method: "POST",
      });
      triggerHaptic("success");
      triggerCelebration({
        kind: "reward",
        badge: "QUEST COMPLETE",
        title: `+${res.xp} XP · +${res.coins} CX`,
        subtitle: "Награда зачислена на баланс",
      });
      await Promise.all([loadData(), refreshMe()]);
    } catch {
      // ignore
    } finally {
      setClaimingId(null);
    }
  };

  const myBattles = battles.filter((b) => b.isMine);
  const dailyQuests = quests.filter((q) => q.scope === "daily").slice(0, 3);

  return (
    <AppShell>
      <div className="col" style={{ gap: 20, paddingBottom: 16 }}>
        {/* HERO CENTERPIECE — Matchmaking first */}
        <motion.section
          initial={{ y: 14, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          transition={{ duration: 0.42, ease: [0.22, 1, 0.36, 1] }}
          className="cosmic-card-chamfer"
          style={{
            padding: "20px 18px 18px",
            minHeight: 238,
            background:
              "radial-gradient(85% 95% at 88% 44%, rgba(106, 223, 255, 0.24) 0%, rgba(146, 61, 255, 0.22) 38%, rgba(8, 5, 18, 0.85) 78%)",
          }}
        >
          {/* Floating split-vinyl centerpiece bleeding right */}
          <div
            aria-hidden="true"
            style={{
              position: "absolute",
              right: -48,
              top: "50%",
              transform: "translateY(-50%)",
              opacity: 0.92,
              pointerEvents: "none",
            }}
          >
            <SplitVinyl size={206} playing={true} activeSide="A" />
          </div>

          <div style={{ position: "relative", zIndex: 2, maxWidth: "70%" }}>
            <div className="row" style={{ gap: 6, marginBottom: 10, flexWrap: "wrap" }}>
              <span className="pill pill--chrome" style={{ height: 22, fontSize: 10 }}>
                <span className="live-dot" style={{ background: "var(--ok)", boxShadow: "0 0 8px var(--ok)" }} />
                24/7 ONLINE
              </span>
              {seasonInfo?.season && (
                <span className="pill pill--gold" style={{ height: 22, fontSize: 10 }}>
                  S{String(seasonInfo.season.number).padStart(2, "0")} · {seasonInfo.season.title}
                </span>
              )}
            </div>

            <h1
              className="chrome-text"
              style={{ margin: 0, fontSize: 28, fontWeight: 900, letterSpacing: "-0.035em", lineHeight: 1.04 }}
            >
              ТВОЙ ТРЕК ПРОТИВ ВСЕХ
            </h1>
            <p style={{ margin: "8px 0 14px", fontSize: 12.5, color: "var(--text-secondary)", lineHeight: 1.4 }}>
              Автоматические дуэли, MMR-дивизионы и живые постеры для Telegram.
            </p>

            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <button
                type="button"
                className="cosmic-btn-radar"
                onClick={() => openMatchmaker("quick_battle")}
                style={{ padding: "0 18px", minHeight: 46, fontSize: 14 }}
              >
                <IconSwords size={17} />
                Найти соперника
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={() => openMatchmaker("friend_battle")}
                style={{ minHeight: 46, padding: "0 14px", fontSize: 13 }}
              >
                <IconUsers size={15} />
                Друг
              </button>
            </div>
          </div>

          {/* Real live pulse counters */}
          <div className="row" style={{ position: "relative", zIndex: 2, gap: 14, marginTop: 14, fontSize: 11.5, color: "var(--text-secondary)" }}>
            <span className="tabular">
              <strong style={{ color: "#FFFFFF" }}>{seasonInfo?.stats.activeBattles ?? battles.length}</strong> активных дуэлей
            </span>
            <span className="tabular">
              <strong style={{ color: "var(--accent-b)" }}>{seasonInfo?.stats.searching ?? 0}</strong> в поиске
            </span>
            <span className="tabular">
              <strong style={{ color: "var(--gold)" }}>{seasonInfo?.stats.players ?? 0}</strong> артистов
            </span>
          </div>
        </motion.section>

        {/* Queue Radar & My Active Battles */}
        {(queueCount > 0 || myBattles.length > 0) && (
          <section className="col" style={{ gap: 10 }}>
            <div className="section-head">
              <h2 className="section-title">Твои баттлы</h2>
              <Link to="/battles" className="section-link">
                Все <IconChevronRight size={14} />
              </Link>
            </div>
            {queueCount > 0 && (
              <div
                className="liquid-glass--b"
                style={{ padding: "12px 14px", borderRadius: 18, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}
              >
                <div className="row" style={{ gap: 10 }}>
                  <span className="spin-ring" />
                  <div>
                    <div style={{ fontSize: 13.5, fontWeight: 800 }}>Поиск соперника активен</div>
                    <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                      Бот сообщит, как только пара будет создана
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  className="pill"
                  onClick={async () => {
                    await apiFetch("/api/matchmaking/cancel", { method: "POST", body: JSON.stringify({}) });
                    setQueueCount(0);
                  }}
                >
                  Отмена
                </button>
              </div>
            )}
            {myBattles.map((b) => (
              <Link
                key={b.matchId}
                to={`/match/${b.matchId}`}
                className="liquid-glass--a"
                style={{ padding: "13px 14px", borderRadius: 20, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}
              >
                <div style={{ minWidth: 0 }}>
                  <div className="row" style={{ gap: 6, marginBottom: 4 }}>
                    <span className="pill pill--live" style={{ height: 20, fontSize: 10 }}>ТВОЯ ДУЭЛЬ</span>
                    <span style={{ fontSize: 11, color: "var(--text-secondary)" }}>{GAME_MODE_SHORT_RU[b.gameMode]}</span>
                  </div>
                  <div className="truncate" style={{ fontSize: 14.5, fontWeight: 800 }}>
                    {b.sideA.name} vs {b.sideB.name}
                  </div>
                  <div className="tabular" style={{ fontSize: 11.5, color: "var(--accent-b)", marginTop: 2 }}>
                    {b.votingClosesAt ? `Осталось ${formatCountdown(b.votingClosesAt)}` : b.status}
                  </div>
                </div>
                <span className="btn-milky" style={{ minHeight: 38, padding: "0 14px", fontSize: 12.5, flexShrink: 0 }}>
                  Открыть
                </span>
              </Link>
            ))}
          </section>
        )}

        {/* Active Community Votings */}
        <section className="col" style={{ gap: 10 }}>
          <div className="section-head">
            <h2 className="section-title">Активные голосования</h2>
            <Link to="/battles" className="section-link">
              Смотреть все <IconChevronRight size={14} />
            </Link>
          </div>
          {battles.length === 0 ? (
            <div className="cosmic-card-chamfer" style={{ padding: "22px 16px", textAlign: "center" }}>
              <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 6 }}>Арена ждёт следующую пару</div>
              <p style={{ margin: "0 0 14px", fontSize: 13, color: "var(--text-secondary)" }}>
                Загрузи свой трек и открой первую дуэль прямо сейчас — или позови друга по персональной ссылке.
              </p>
              <button
                type="button"
                className="cosmic-btn-radar"
                onClick={() => openMatchmaker("quick_battle")}
                style={{ minHeight: 44, fontSize: 13.5 }}
              >
                <IconSwords size={16} />
                Начать баттл
              </button>
            </div>
          ) : (
            <div className="col" style={{ gap: 10 }}>
              {battles.slice(0, 4).map((b) => (
                <Link
                  key={b.matchId}
                  to={`/match/${b.matchId}`}
                  className="cosmic-card-chamfer"
                  style={{ padding: "14px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="row" style={{ gap: 6, marginBottom: 5 }}>
                      <span className={`pill ${b.isBlind ? "pill--b" : "pill--a"}`} style={{ height: 20, fontSize: 10 }}>
                        {GAME_MODE_SHORT_RU[b.gameMode]}
                      </span>
                      <span className="tabular" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                        {b.votingClosesAt ? formatCountdown(b.votingClosesAt) : b.roundLabel}
                      </span>
                    </div>
                    <div className="truncate" style={{ fontSize: 14.5, fontWeight: 800 }}>
                      {b.sideA.name} <span style={{ color: "var(--text-muted)", fontWeight: 700 }}>vs</span> {b.sideB.name}
                    </div>
                    <div className="truncate" style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
                      {b.sideA.title} · {b.sideB.title}
                    </div>
                  </div>
                  <div
                    style={{
                      width: 42,
                      height: 42,
                      borderRadius: "50%",
                      background: "rgba(246,245,251,0.12)",
                      border: "1px solid rgba(255,255,255,0.22)",
                      display: "grid",
                      placeItems: "center",
                      flexShrink: 0,
                    }}
                  >
                    <IconPlay size={16} />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </section>

        {/* 8 Game Modes Carousel */}
        <section className="col" style={{ gap: 10 }}>
          <div className="section-head">
            <h2 className="section-title">Игровые режимы</h2>
            <Link to="/battles?tab=modes" className="section-link">
              Все 8 <IconChevronRight size={14} />
            </Link>
          </div>
          <div className="no-scrollbar" style={{ display: "flex", gap: 10, overflowX: "auto", margin: "0 -16px", padding: "2px 16px" }}>
            {MODE_CARDS.map((card) => (
              <button
                key={card.mode}
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  if (card.to) navigate(card.to);
                  else openMatchmaker(card.mode as GameMode);
                }}
                className="cosmic-card-chamfer"
                style={{
                  flex: "0 0 156px",
                  height: 128,
                  padding: 12,
                  textAlign: "left",
                  display: "flex",
                  flexDirection: "column",
                  justifyContent: "flex-end",
                  position: "relative",
                }}
              >
                <img
                  src={card.img}
                  alt={card.title}
                  style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", opacity: 0.48 }}
                />
                <div
                  style={{
                    position: "absolute",
                    inset: 0,
                    background: `linear-gradient(180deg, rgba(6,4,14,0.2) 0%, rgba(6,4,14,0.92) 88%)`,
                  }}
                />
                <div style={{ position: "relative", zIndex: 2 }}>
                  <div style={{ width: 22, height: 3, borderRadius: 99, background: card.accent, marginBottom: 6 }} />
                  <div style={{ fontSize: 13.5, fontWeight: 900, lineHeight: 1.15 }}>{card.title}</div>
                  <div style={{ fontSize: 10.5, color: "var(--text-secondary)", marginTop: 2 }}>{card.sub}</div>
                </div>
              </button>
            ))}
          </div>
        </section>

        {/* Season 01 & Personal Progress Card */}
        <section className="cosmic-card-chamfer" style={{ padding: 16 }}>
          <div className="row-between" style={{ marginBottom: 10 }}>
            <div>
              <div style={{ fontSize: 10.5, fontWeight: 900, letterSpacing: "0.14em", color: "var(--gold)" }}>
                СЕЗОН {String(seasonInfo?.season?.number ?? 1).padStart(2, "0")} · {seasonInfo?.season?.title || "NEBULA GENESIS"}
              </div>
              <div style={{ fontSize: 18, fontWeight: 900, marginTop: 2 }}>
                {user ? `${user.division.current} · ${user.rank.current}` : "Войди, чтобы копить MMR"}
              </div>
            </div>
            <Link to="/profile" className="pill pill--chrome" style={{ height: 30 }}>
              <AnimatedNumber value={user?.mmr ?? 1000} /> MMR
            </Link>
          </div>
          {user ? (
            <>
              <div style={{ height: 8, borderRadius: 99, background: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
                <div
                  style={{
                    height: "100%",
                    width: `${Math.round(user.division.progress * 100)}%`,
                    background: `linear-gradient(90deg, ${user.division.color}, #6ADFFF)`,
                    borderRadius: 99,
                    transition: "width 500ms ease",
                  }}
                />
              </div>
              <div className="row-between" style={{ marginTop: 8, fontSize: 11.5, color: "var(--text-secondary)" }}>
                <span>Серия побед: <strong style={{ color: "#FFFFFF" }}>{user.winStreak}</strong></span>
                <span>{user.division.next ? `До ${user.division.next}: ${user.division.remaining} MMR` : "Макс. дивизион"}</span>
              </div>
            </>
          ) : (
            <Link to="/profile" className="btn-milky" style={{ width: "100%", marginTop: 6 }}>
              Открыть игровой профиль
            </Link>
          )}
        </section>

        {/* Daily Quests */}
        {dailyQuests.length > 0 && (
          <section className="col" style={{ gap: 10 }}>
            <div className="section-head">
              <h2 className="section-title">Ежедневные задания</h2>
              <Link to="/profile?tab=quests" className="section-link">
                Все задания <IconChevronRight size={14} />
              </Link>
            </div>
            <div className="col" style={{ gap: 8 }}>
              {dailyQuests.map((q) => {
                const pct = Math.min(100, Math.round((q.progress / Math.max(1, q.targetCount)) * 100));
                return (
                  <div key={q.id} className="liquid-glass" style={{ padding: "12px 14px", borderRadius: 18 }}>
                    <div className="row-between" style={{ gap: 8 }}>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ fontSize: 13.5, fontWeight: 800 }}>{q.title}</div>
                        <div style={{ fontSize: 11.5, color: "var(--text-secondary)", marginTop: 2 }}>{q.description}</div>
                      </div>
                      {q.claimed ? (
                        <span className="pill pill--ok"><IconCheck size={12} /> Забрано</span>
                      ) : q.completed ? (
                        <button
                          type="button"
                          className="btn-milky"
                          disabled={claimingId === q.id}
                          onClick={() => handleClaimQuest(q.id)}
                          style={{ minHeight: 34, padding: "0 12px", fontSize: 12 }}
                        >
                          Забрать
                        </button>
                      ) : (
                        <span className="pill tabular" style={{ fontSize: 11 }}>
                          {q.progress}/{q.targetCount}
                        </span>
                      )}
                    </div>
                    <div style={{ marginTop: 8, height: 5, borderRadius: 99, background: "rgba(255,255,255,0.08)", overflow: "hidden" }}>
                      <div style={{ height: "100%", width: `${pct}%`, background: "linear-gradient(90deg, #923DFF, #6ADFFF)" }} />
                    </div>
                    <div style={{ fontSize: 10.5, color: "var(--gold)", marginTop: 5, fontWeight: 700 }}>
                      Награда: +{q.rewardXp} XP · +{q.rewardCoins} CX
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}

        {/* King of the Arena Spotlight */}
        <Link
          to="/king"
          className="cosmic-card-chamfer"
          style={{ position: "relative", padding: 18, minHeight: 148, display: "flex", alignItems: "flex-end" }}
        >
          <img
            src="/art/king-throne-stage.webp"
            alt="Король Арены"
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "cover", opacity: 0.56 }}
          />
          <div style={{ position: "absolute", inset: 0, background: "linear-gradient(90deg, rgba(6,4,14,0.94) 0%, rgba(6,4,14,0.6) 55%, rgba(6,4,14,0.22) 100%)" }} />
          <div style={{ position: "relative", zIndex: 2, width: "100%" }} className="row-between">
            <div>
              <div className="pill pill--gold" style={{ height: 22, fontSize: 10, marginBottom: 6 }}>
                <IconCrown size={12} /> KING OF THE ARENA
              </div>
              <div style={{ fontSize: 19, fontWeight: 900 }}>
                {king ? king.championName : "Трон свободен"}
              </div>
              <div style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 2 }}>
                {king ? `${king.championTrack} · Защит: ${king.defenses}` : "Стань первым чемпионом и удержи корону"}
              </div>
            </div>
            <IconChevronRight size={20} style={{ color: "var(--gold)", flexShrink: 0 }} />
          </div>
        </Link>

        {/* Recent Community Activity Feed */}
        <section className="col" style={{ gap: 10 }}>
          <div className="section-head">
            <h2 className="section-title">События сообщества</h2>
            <Link to="/community" className="section-link">
              Сообщество <IconChevronRight size={14} />
            </Link>
          </div>
          {feed.length === 0 ? (
            <div className="liquid-glass" style={{ padding: 16, borderRadius: 20, textAlign: "center", fontSize: 13, color: "var(--text-secondary)" }}>
              Здесь появятся свежие победы, новые ранги и запуски дуэлей.
            </div>
          ) : (
            <div className="col" style={{ gap: 8 }}>
              {feed.slice(0, 5).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.matchId) navigate(`/match/${item.matchId}`);
                    else if (item.actorUserId) navigate(`/u/${item.actorUserId}`);
                  }}
                  className="liquid-glass"
                  style={{ padding: "11px 14px", borderRadius: 16, textAlign: "left", display: "flex", alignItems: "center", gap: 10 }}
                >
                  <span
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: 12,
                      background: item.kind === "battle_win" ? "rgba(245,206,117,0.18)" : item.kind === "rank_up" ? "rgba(146,61,255,0.22)" : "rgba(106,223,255,0.16)",
                      color: item.kind === "battle_win" ? "var(--gold)" : item.kind === "rank_up" ? "var(--accent-a-bright)" : "var(--accent-b)",
                      display: "grid",
                      placeItems: "center",
                      flexShrink: 0,
                    }}
                  >
                    {item.kind === "battle_win" ? <IconTrophy size={16} /> : item.kind === "rank_up" ? <IconSpark size={16} /> : <IconFlame size={16} />}
                  </span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="truncate" style={{ fontSize: 13, fontWeight: 700 }}>{item.title}</div>
                    {item.subtitle && (
                      <div className="truncate" style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>{item.subtitle}</div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      <MatchmakingModal open={mmOpen} onClose={() => setMmOpen(false)} initialMode={mmMode} />
    </AppShell>
  );
}
