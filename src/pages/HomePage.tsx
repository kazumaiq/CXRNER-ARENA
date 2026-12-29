import { QuestList } from "../components/QuestList";
import { ArenaHero } from "../components/ArenaHero";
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
  IconChevronRight,
  IconCrown,
  IconFlame,
  IconPlay,
  IconSpark,
  IconTrophy,
} from "../components/Icons";
import { MatchmakingModal } from "../components/MatchmakingModal";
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
  throne: { championName: string; championTrack: string; defenses: number; coverUrl: string | null } | null;
}

const MODE_CARDS: Array<{
  mode: GameMode | "tournaments" | "special";
  title: string;
  sub: string;
  img: string;
  to?: string;
}> = [
  { mode: "quick_battle", title: "Quick Battle", sub: "Быстрая дуэль 1 на 1", img: "/art/hero-drop.webp" },
  { mode: "ranked_battle", title: "Ranked MMR", sub: "Дивизионы и серии побед", img: "/art/hero-demo-battle.webp" },
  { mode: "blind_listening", title: "Blind Listening", sub: "Имена скрыты до финала", img: "/art/hero-blind.webp" },
  { mode: "king_of_arena", title: "King of Arena", sub: "Штурмуй трон чемпиона", img: "/art/hero-king.webp", to: "/king" },
  { mode: "producer_challenge", title: "Challenge", sub: "Тема недели и приз", img: "/art/hero-challenge.webp", to: "/challenge" },
  { mode: "friend_battle", title: "Friend Battle", sub: "Вызов другу по ссылке", img: "/art/medallion-submit.webp" },
  { mode: "tournaments", title: "Турниры", sub: "Сетки 4 / 8 / 16 / 32+", img: "/art/medallion-bracket.webp", to: "/battles?tab=tournaments" },
  { mode: "special", title: "Спецэфиры", sub: "DEMO BATTLE 2027", img: "/art/hero-drop.webp", to: "/battles?tab=special" },
];

export function HomePage() {
  const { user, authLoading, setAmbientMode, triggerCelebration, refreshMe } = useApp();
  const navigate = useNavigate();

  const [seasonInfo, setSeasonInfo] = useState<SeasonResp | null>(null);
  const [battles, setBattles] = useState<ActiveBattleItem[]>([]);
  const [battleState, setBattleState] = useState<"pending" | "ready" | "error">("pending");
  const [quests, setQuests] = useState<QuestDTO[]>([]);
  const [feed, setFeed] = useState<ActivityFeedDTO[]>([]);
  const [king, setKing] = useState<KingResp["throne"]>(null);
  const [queueCount, setQueueCount] = useState(0);

  const [mmOpen, setMmOpen] = useState(false);
  const [mmMode, setMmMode] = useState<GameMode>("quick_battle");
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [, setTick] = useState(0);

  const refreshBattles = useCallback(async () => {
    try {
      const result = await apiFetch<{ battles: ActiveBattleItem[] }>("/api/battles/active?status=live");
      setBattles(result.battles);
      setBattleState("ready");
    } catch {
      setBattleState("error");
    }
  }, []);

  const loadData = useCallback(async () => {
    const [sRes, qRes, fRes, kRes] = await Promise.allSettled([
      apiFetch<SeasonResp>("/api/seasons/current"),
      apiFetch<{ quests: QuestDTO[] }>("/api/quests"),
      apiFetch<{ feed: ActivityFeedDTO[] }>("/api/community/feed"),
      apiFetch<KingResp>("/api/king/latest"),
    ]);
    if (sRes.status === "fulfilled") setSeasonInfo(sRes.value);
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

  useEffect(() => {
    if (authLoading) return;
    const refresh = () => {
      if (!document.hidden) void refreshBattles();
    };
    refresh();
    const id = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [refreshBattles, user?.id, authLoading]);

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

  const featured = battles.find((b) => b.status === "voting" || b.status === "listening");
  const myBattles = battles.filter((b) => b.isMine);
  const dailyQuests = quests.filter((q) => q.scope === "daily").slice(0, 3);

  return (
    <AppShell>
      <div className="col" style={{ gap: 20, paddingBottom: 16 }}>
        <ArenaHero
          key={(featured?.matchId ?? "lobby") + ":" + (user?.id ?? "guest")}
          featured={featured}
          state={battleState}
          retry={refreshBattles}
          openMatchmaker={openMatchmaker}
          searching={queueCount > 0}
          stats={seasonInfo?.stats}
        />

        {/* Queue Radar & My Active Battles */}
        {(queueCount > 0 || myBattles.length > 0) && (
          <section id="arena-queue" className="col" style={{ gap: 10 }}>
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

        {battles.length > 0 && (
          <section className="col" style={{ gap: 10 }}>
            <div className="section-head">
              <h2 className="section-title">Баттлы арены</h2>
              <Link to="/battles" className="section-link">Все <IconChevronRight size={14} /></Link>
            </div>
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
          </section>
        )}

        {/* 8 Game Modes Carousel */}
        <section className="col" style={{ gap: 10 }}>
          <div className="section-head">
            <h2 className="section-title">Игровые режимы</h2>
            <Link to="/battles?tab=modes" className="section-link">
              Все 8 <IconChevronRight size={14} />
            </Link>
          </div>
          <div className="mode-strip no-scrollbar">
            {MODE_CARDS.map((card, index) => (
              <button key={card.mode} className="mode-poster" type="button" onClick={() => {
                if (card.to) { triggerHaptic("light"); navigate(card.to); }
                else openMatchmaker(card.mode as GameMode);
              }}>
                <img src={card.img} alt="" />
                <span className="mode-index">0{index + 1} <i/></span>
                <strong>{card.title}</strong>
                <span>{card.sub}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="season-cut">
          <img src="/art/medallion-bracket.webp" alt="" />
          <div className="season-label">Сезон {String(seasonInfo?.season?.number ?? 1).padStart(2, "0")}</div>
          <h2>{seasonInfo?.season?.title || "Nebula Genesis"}</h2>
          {user ? <>
            <Link to="/profile" className="season-rating">{user.division.current} · <AnimatedNumber value={user.mmr} /> MMR <IconChevronRight size={15}/></Link>
            <progress aria-label="Уровень дивизиона" max={1} value={user.division.progress}/>
            <div className="row-between">
              <span>Серия побед {user.winStreak}</span>
              <span>{user.division.next ? "До " + user.division.next + " · " + user.division.remaining + " MMR" : "Макс. дивизион"}</span>
            </div>
          </> : <Link to="/profile" className="season-rating">Войти через Telegram <IconChevronRight size={16}/></Link>}
        </section>

        {/* Daily Quests */}
        {dailyQuests.length > 0 && (
          <section className="col" style={{ gap: 10 }}>
            <div className="section-head">
              <h2 className="section-title">Ежедневные задания</h2>
              <Link to="/profile?tab=quests" className="section-link">
                Все <IconChevronRight size={14} />
              </Link>
            </div>
            <QuestList quests={dailyQuests} claimingId={claimingId} onClaim={handleClaimQuest}/>
          </section>
        )}

        {/* King of the Arena Spotlight */}
        <Link
          to="/king"
          className="throne-poster"
        >
          <img src="/art/king-throne-stage.webp" alt="" />
          <span><IconCrown size={15}/> KING OF THE ARENA</span>
          <strong>{king?.championName || "Трон свободен"}</strong>
          <p>{king ? king.championTrack + " · Защит " + king.defenses : "Займи трон и удержи корону"}</p>
          <IconChevronRight size={24} />
        </Link>

        {/* Recent Community Activity Feed */}
        <section className="col" style={{ gap: 10 }}>
          <div className="section-head">
            <h2 className="section-title">В сообществе</h2>
            <Link to="/community" className="section-link">
              Лента <IconChevronRight size={14} />
            </Link>
          </div>
          {feed.length === 0 ? (
            <Link className="artist-discover" to="/community?tab=artists">
              <IconSpark size={20}/> Найти артистов для баттла <IconChevronRight size={18}/>
            </Link>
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

      <MatchmakingModal open={mmOpen} onClose={() => { setMmOpen(false); void loadData(); }} initialMode={mmMode} />
    </AppShell>
  );
}
