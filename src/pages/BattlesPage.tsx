import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { GAME_MODE_LABELS, GAME_MODE_SHORT_RU, type ArtistTrackDTO, type GameMode } from "../../shared/types";
import { AppShell } from "../components/AppShell";
import { IconBracket, IconCrown, IconFlame, IconPlay, IconSpark, IconSwords, IconTrophy } from "../components/Icons";
import { DemoPicker, playable } from "../components/DemoEditor";
import { MatchmakingModal } from "../components/MatchmakingModal";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { triggerHaptic } from "../lib/telegram";
import { formatBishkek, formatCountdown } from "../lib/time";

interface ActiveBattleItem {
  matchId: string;
  eventId: string;
  eventTitle: string;
  gameMode: GameMode;
  roundLabel: string;
  status: string;
  votingClosesAt: string | null;
  isBlind: boolean;
  winnerSide: "A" | "B" | "TIE" | null;
  votesCount: number;
  sideA: { name: string; title: string; genre: string };
  sideB: { name: string; title: string; genre: string };
}

type TabKey = "live" | "modes" | "tournaments" | "special";

const ALL_MODES: Array<{ mode: GameMode; desc: string; rules: string; accent: string; img: string; path?: string }> = [
  { mode: "quick_battle", desc: "Автоматические быстрые дуэли 24/7", rules: "Голосование 1–48 ч · Без админа", accent: "#923DFF", img: "/art/hero-blind.webp" },
  { mode: "ranked_battle", desc: "Соревновательный режим на MMR и дивизионы", rules: "ELO подбор по рейтингу и жанру", accent: "#F5CE75", img: "/art/hero-demo-battle.webp" },
  { mode: "blind_listening", desc: "Анонимное сравнение двух треков", rules: "Имена и обложки скрыты до финала", accent: "#6ADFFF", img: "/art/hero-blind.webp" },
  { mode: "king_of_arena", desc: "Удержание трона и автоматические защиты", rules: "Ничья сохраняет трон чемпиону", accent: "#FF7B54", img: "/art/hero-king.webp", path: "/king" },
  { mode: "producer_challenge", desc: "Музыкальное испытание недели с темой", rules: "1 трек · модерация · победитель недели", accent: "#5AF0B5", img: "/art/hero-challenge.webp", path: "/challenge" },
  { mode: "friend_battle", desc: "Персональный вызов артисту по ссылке", rules: "Отправь ссылку другу в Telegram", accent: "#C18AFF", img: "/art/medallion-submit.webp" },
  { mode: "tournament", desc: "Сетки на выбывание 4, 8, 16, 32+", rules: "Автоматический переход в финал", accent: "#6ADFFF", img: "/art/medallion-bracket.webp" },
  { mode: "special_event", desc: "Особые эфиры CXRNER MUSIC и DEMO BATTLE", rules: "Сцена OBS и живой пульт", accent: "#F5CE75", img: "/art/hero-drop.webp" },
];

export function BattlesPage() {
  const { events, user, triggerCelebration } = useApp();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();

  const initialTab = (params.get("tab") as TabKey) || "live";
  const [tab, setTab] = useState<TabKey>(initialTab);
  const [statusFilter, setStatusFilter] = useState<"live" | "revealed">("live");
  const [battles, setBattles] = useState<ActiveBattleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [mmOpen, setMmOpen] = useState(false);
  const [mmMode, setMmMode] = useState<GameMode>("quick_battle");
  const [tracks, setTracks] = useState<ArtistTrackDTO[]>([]);
  const [registering, setRegistering] = useState("");
  const [selectedDemo, setSelectedDemo] = useState("");
  const [rights, setRights] = useState(false);
  const [joined, setJoined] = useState<string[]>([]);
  const [regBusy, setRegBusy] = useState<string | null>(null);

  const loadBattles = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiFetch<{ battles: ActiveBattleItem[] }>(`/api/battles/active?status=${statusFilter}`);
      setBattles(res.battles);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [statusFilter]);

  useEffect(() => {
    void loadBattles();
  }, [loadBattles]);

  useEffect(() => {
    if (user && tab === "tournaments") {
      apiFetch<{ tracks: ArtistTrackDTO[] }>("/api/tracks").then((r) => setTracks(r.tracks)).catch(() => {});
    }
  }, [user, tab]);

  const setActiveTab = (t: TabKey) => {
    setTab(t);
    setParams({ tab: t }, { replace: true });
    triggerHaptic("selection");
  };

  const tournaments = events.filter((e) => e.mode === "tournament" && !e.isSpecial);
  const specials = events.filter((e) => e.isSpecial || e.gameMode === "special_event");

  const handleJoinTournament = async (eventId: string) => {
    if (!user) {
      navigate("/profile");
      return;
    }
    const trk = tracks.find(t => t.id === selectedDemo && playable(t));
    if (!trk || !rights || regBusy) return;
    setRegBusy(eventId);
    try {
      const res = await apiFetch<{ ok: true; started: boolean; registeredCount: number; maxSlots: number }>(`/api/tournaments/${eventId}/register`, {
        method: "POST",
        body: JSON.stringify({ trackId: trk.id, rightsConfirmed: rights }),
      });
      setJoined(prev => [...prev, eventId]);
      setRegistering("");
      triggerHaptic("success");
      triggerCelebration({
        kind: "reward",
        badge: "TOURNAMENT",
        title: res.started ? "Сетка сформирована!" : "Ты в турнире!",
        subtitle: `Участников: ${res.registeredCount}/${res.maxSlots}`,
      });
    } catch (err) {
      triggerHaptic("error");
      alert(err instanceof Error ? err.message : "Ошибка регистрации");
    } finally {
      setRegBusy(null);
    }
  };

  return (
    <AppShell title="Баттлы">
      <div className="col" style={{ gap: 16 }}>
        {/* Segmented Tabs */}
        <div className="no-scrollbar" style={{ display: "flex", gap: 6, overflowX: "auto" }}>
          {(
            [
              { id: "live", label: "Идут сейчас" },
              { id: "modes", label: "Режимы" },
              { id: "tournaments", label: "Турниры" },
              { id: "special", label: "Спецпроекты" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              className={`pill ${tab === t.id ? "pill--a" : ""}`}
              style={{ height: 34, padding: "0 14px", fontSize: 12.5, flexShrink: 0 }}
              onClick={() => setActiveTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* LIVE / RESULTS */}
        {tab === "live" && (
          <div className="col" style={{ gap: 12 }}>
            <div className="row-between">
              <div className="row" style={{ gap: 6 }}>
                <button
                  type="button"
                  className={`pill ${statusFilter === "live" ? "pill--chrome" : ""}`}
                  onClick={() => setStatusFilter("live")}
                >
                  Активные
                </button>
                <button
                  type="button"
                  className={`pill ${statusFilter === "revealed" ? "pill--chrome" : ""}`}
                  onClick={() => setStatusFilter("revealed")}
                >
                  Итоги
                </button>
              </div>
              <button
                type="button"
                className="cosmic-btn-radar"
                style={{ minHeight: 36, padding: "0 14px", fontSize: 12.5 }}
                onClick={() => {
                  setMmMode("quick_battle");
                  setMmOpen(true);
                }}
              >
                <IconSwords size={15} />
                В поиск
              </button>
            </div>

            {loading ? (
              <div className="col" style={{ gap: 10 }}>
                <div className="skeleton-shimmer" style={{ height: 84, borderRadius: 20 }} />
                <div className="skeleton-shimmer" style={{ height: 84, borderRadius: 20 }} />
              </div>
            ) : battles.length === 0 ? (
              <div className="cosmic-card-chamfer" style={{ padding: "26px 16px", textAlign: "center" }}>
                <div style={{ fontSize: 15, fontWeight: 800 }}>
                  {statusFilter === "live" ? "Сейчас нет активных голосований" : "Завершённых дуэлей пока нет"}
                </div>
                <p style={{ fontSize: 13, color: "var(--text-secondary)", margin: "6px 0 14px" }}>
                  Запусти поиск соперника или отправь ссылку другу.
                </p>
                <button
                  type="button"
                  className="btn-milky"
                  onClick={() => {
                    setMmMode("quick_battle");
                    setMmOpen(true);
                  }}
                >
                  Найти соперника
                </button>
              </div>
            ) : (
              battles.map((b) => (
                <Link
                  key={b.matchId}
                  to={`/match/${b.matchId}`}
                  className="cosmic-card-chamfer"
                  style={{ padding: 14, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}
                >
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div className="row" style={{ gap: 6, marginBottom: 4 }}>
                      <span className={`pill ${b.isBlind ? "pill--b" : "pill--a"}`} style={{ height: 20, fontSize: 10 }}>
                        {GAME_MODE_SHORT_RU[b.gameMode]}
                      </span>
                      <span className="tabular" style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                        {b.status === "revealed"
                          ? b.winnerSide === "TIE"
                            ? "Ничья"
                            : `Победил ${b.winnerSide}`
                          : b.votingClosesAt
                            ? formatCountdown(b.votingClosesAt)
                            : b.roundLabel}
                      </span>
                    </div>
                    <div className="truncate" style={{ fontSize: 15, fontWeight: 800 }}>
                      {b.sideA.name} vs {b.sideB.name}
                    </div>
                    <div className="truncate" style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>
                      {b.sideA.title} · {b.sideB.title}
                    </div>
                  </div>
                  <div style={{ width: 40, height: 40, borderRadius: 99, background: "rgba(255,255,255,0.1)", display: "grid", placeItems: "center", flexShrink: 0 }}>
                    {b.status === "revealed" ? <IconTrophy size={16} /> : <IconPlay size={16} />}
                  </div>
                </Link>
              ))
            )}
          </div>
        )}

        {/* ALL 8 MODES */}
        {tab === "modes" && (
          <div className="col" style={{ gap: 10 }}>
            {ALL_MODES.map((m) => (
              <button
                key={m.mode}
                type="button"
                onClick={() => {
                  triggerHaptic("light");
                  if (m.path) navigate(m.path);
                  else if (m.mode === "tournament") setActiveTab("tournaments");
                  else if (m.mode === "special_event") setActiveTab("special");
                  else {
                    setMmMode(m.mode);
                    setMmOpen(true);
                  }
                }}
                className="cosmic-card-chamfer"
                style={{ padding: 14, display: "flex", alignItems: "center", gap: 12, textAlign: "left" }}
              >
                <img src={m.img} alt={m.mode} style={{ width: 64, height: 64, borderRadius: 16, objectFit: "cover", flexShrink: 0 }} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 15, fontWeight: 900, color: m.accent }}>{GAME_MODE_LABELS[m.mode]}</div>
                  <div style={{ fontSize: 12.5, color: "var(--text-primary)", marginTop: 2 }}>{m.desc}</div>
                  <div style={{ fontSize: 11, color: "var(--text-secondary)", marginTop: 3 }}>{m.rules}</div>
                </div>
              </button>
            ))}
          </div>
        )}

        {/* TOURNAMENTS */}
        {tab === "tournaments" && (
          <div className="col" style={{ gap: 12 }}>
            {tournaments.length === 0 ? (
              <div className="cosmic-card-chamfer" style={{ padding: 24, textAlign: "center" }}>
                <IconBracket size={28} style={{ color: "var(--accent-b)", margin: "0 auto 8px" }} />
                <div style={{ fontSize: 15, fontWeight: 800 }}>Новые авто-турниры скоро откроются</div>
                <p style={{ fontSize: 13, color: "var(--text-secondary)", margin: "6px 0 0" }}>
                  Когда организатор откроет сетку на 4, 8, 16 или 32 участника — регистрация появится здесь.
                </p>
              </div>
            ) : (
              tournaments.map((ev) => (
                <div key={ev.id} className="cosmic-card-chamfer" style={{ padding: 16 }}>
                  <div className="row-between" style={{ marginBottom: 6 }}>
                    <span className="pill pill--b">{ev.maxSlots} слотов</span>
                    <span className="pill">{ev.status}</span>
                  </div>
                  <div style={{ fontSize: 17, fontWeight: 900 }}>{ev.title}</div>
                  <div style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 3 }}>{ev.subtitle}</div>
                  <div className="row" style={{ gap: 8, marginTop: 12 }}>
                    <Link to={`/bracket/${ev.id}`} className="btn-ghost" style={{ flex: 1 }}>
                      <IconBracket size={16} /> Сетка
                    </Link>
                    {ev.status === "submissions_open" && (
                      <button
                        type="button"
                        className="cosmic-btn-radar"
                        style={{ flex: 1.2, minHeight: 44, fontSize: 13 }}
                        disabled={!!regBusy || joined.includes(ev.id)}
                        onClick={() => {
                          if (!user) return navigate("/profile");
                          setRegistering(registering === ev.id ? "" : ev.id);
                          setSelectedDemo("");
                          setRights(false);
                        }}
                      >
                        {joined.includes(ev.id) ? "Ты в турнире" : registering === ev.id ? "Отмена" : "Войти с треком"}
                      </button>
                    )}
                  </div>
                  {registering === ev.id && ev.status === "submissions_open" && (
                    <div className="col" style={{ gap: 10, marginTop: 14 }}>
                      <div className="field-label">Выбери демку для турнира</div>
                      <DemoPicker tracks={tracks} value={selectedDemo}
                        onChange={id => { setSelectedDemo(id); setRights(false); }} />
                      <Link to="/profile?tab=arsenal" className="btn-ghost">+ Добавить демку в профиле</Link>
                      <label className="demo-rights"><input type="checkbox" checked={rights}
                        disabled={!selectedDemo || !!regBusy} onChange={e => setRights(e.target.checked)} />
                        Подтверждаю права на трек и разрешаю участие в турнире</label>
                      <button type="button" className="arena-action" disabled={!selectedDemo || !rights || !!regBusy}
                        onClick={() => handleJoinTournament(ev.id)}>{regBusy ? "Регистрируем…" : "Подтвердить участие"}</button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        )}

        {/* SPECIAL EVENTS (DEMO BATTLE 2027 & LIVE STUDIO isolated here) */}
        {tab === "special" && (
          <div className="col" style={{ gap: 12 }}>
            <div className="liquid-glass--gold" style={{ padding: 16, borderRadius: 22 }}>
              <div className="pill pill--gold" style={{ marginBottom: 8 }}>
                <IconSpark size={12} /> СПЕЦИАЛЬНЫЕ ЭФИРЫ CXRNER MUSIC
              </div>
              <div style={{ fontSize: 17, fontWeight: 900 }}>Живые турниры и LIVE STUDIO</div>
              <div style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 4 }}>
                Специальные события проходят отдельно от круглосуточной игры — с ведущим, жюри и экраном OBS.
              </div>
            </div>

            {specials.map((ev) => (
              <div key={ev.id} className="cosmic-card-chamfer" style={{ padding: 16 }}>
                <div className="row-between" style={{ marginBottom: 8 }}>
                  <span className="pill pill--gold">SPECIAL EVENT</span>
                  {ev.startsAt && <span style={{ fontSize: 11, color: "var(--text-secondary)" }}>{formatBishkek(ev.startsAt)}</span>}
                </div>
                <div style={{ fontSize: 20, fontWeight: 900 }}>{ev.title}</div>
                <div style={{ fontSize: 13, color: "var(--text-secondary)", marginTop: 4 }}>{ev.subtitle}</div>
                <div className="row" style={{ gap: 8, marginTop: 14, flexWrap: "wrap" }}>
                  <Link to={`/bracket/${ev.id}`} className="btn-ghost" style={{ flex: 1 }}>
                    <IconBracket size={16} /> Сетка
                  </Link>
                  {ev.status === "submissions_open" && (
                    <Link to={`/submit?eventId=${ev.id}`} className="btn-milky" style={{ flex: 1 }}>
                      <IconFlame size={15} /> Подать демо
                    </Link>
                  )}
                  {ev.activeMatchId && (
                    <Link to={`/match/${ev.activeMatchId}`} className="btn-violet" style={{ flex: 1 }}>
                      <IconCrown size={15} /> Открыть эфир
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <MatchmakingModal open={mmOpen} onClose={() => setMmOpen(false)} initialMode={mmMode} />
    </AppShell>
  );
}
