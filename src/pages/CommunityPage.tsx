import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import type { ActivityFeedDTO } from "../../shared/types";
import { AppShell } from "../components/AppShell";
import { Social4 } from "../components/Social4";
import {
  IconCrown,
  IconFlame,
  IconPause,
  IconPlay,
  IconSearch,
  IconSpark,
  IconSwords,
  IconTrophy,
} from "../components/Icons";
import { MatchmakingModal } from "../components/MatchmakingModal";
import { SafeAvatar } from "../components/SafeAvatar";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { triggerHaptic } from "../lib/telegram";

interface CommunityArtist {
  id: string;
  displayName: string;
  username: string | null;
  role: string;
  avatarUrl: string | null;
  bio: string;
  genres: string[];
  rolesList: string[];
  collabOpen: boolean;
  xp: number;
  wins: number;
  losses: number;
  mmr: number;
  division: { current: string; color: string };
  rank: { current: string };
  winStreak: number;
  equippedFrame: string;
  equippedTitle: string;
  followersCount: number;
  isFollowing: boolean;
  publicDemo: { id: string; title: string; previewUrl: string } | null;
}

interface RankRow {
  id: string;
  displayName: string;
  avatarUrl: string | null;
  wins: number;
  xp: number;
  mmr: number;
  equippedFrame?: string;
  rank: { current: string };
}

type TabKey = "feed" | "artists" | "ranking" | "collabs";
const GENRES = ["all", "Electronic", "Phonk", "Hip-Hop", "R&B", "House", "Hyperpop"];

export function CommunityPage() {
  const { user } = useApp();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();

  const [tab, setTab] = useState<TabKey>((params.get("tab") as TabKey) || "feed");
  const [feed, setFeed] = useState<ActivityFeedDTO[]>([]);
  const [artists, setArtists] = useState<CommunityArtist[]>([]);
  const [ranking, setRanking] = useState<{ mmrTop: RankRow[]; winTop: RankRow[]; xpTop: RankRow[] }>({
    mmrTop: [],
    winTop: [],
    xpTop: [],
  });
  const [rankMode, setRankMode] = useState<"mmr" | "wins" | "xp">("mmr");

  const [q, setQ] = useState("");
  const [genre, setGenre] = useState("all");
  const [playingTrackId, setPlayingTrackId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const [challengeTarget, setChallengeTarget] = useState<{ id: string; name: string } | null>(null);

  const loadAll = useCallback(async () => {
    const [fRes, aRes, rRes] = await Promise.allSettled([
      apiFetch<{ feed: ActivityFeedDTO[] }>("/api/community/feed"),
      apiFetch<{ artists: CommunityArtist[] }>(
        `/api/community/artists?q=${encodeURIComponent(q)}&genre=${encodeURIComponent(genre)}&collab=${tab === "collabs" ? "1" : "0"}`
      ),
      apiFetch<{ mmrTop: RankRow[]; winTop: RankRow[]; xpTop: RankRow[] }>("/api/ranking"),
    ]);
    if (fRes.status === "fulfilled") setFeed(fRes.value.feed);
    if (aRes.status === "fulfilled") setArtists(aRes.value.artists);
    if (rRes.status === "fulfilled") setRanking(rRes.value);
  }, [q, genre, tab]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  useEffect(() => {
    return () => {
      audioRef.current?.pause();
    };
  }, []);

  const setActiveTab = (t: TabKey) => {
    setTab(t);
    setParams({ tab: t }, { replace: true });
    triggerHaptic("selection");
  };

  const toggleDemo = (id: string, url: string) => {
    if (playingTrackId === id) {
      audioRef.current?.pause();
      setPlayingTrackId(null);
      return;
    }
    if (!audioRef.current) audioRef.current = new Audio();
    audioRef.current.src = url;
    audioRef.current.onended = () => setPlayingTrackId(null);
    void audioRef.current.play().catch(() => {});
    setPlayingTrackId(id);
  };

  const toggleFollow = async (targetId: string) => {
    if (!user) {
      navigate("/profile");
      return;
    }
    triggerHaptic("light");
    try {
      const res = await apiFetch<{ ok: true; following: boolean }>(`/api/follow/${targetId}`, { method: "POST" });
      setArtists((prev) =>
        prev.map((a) =>
          a.id === targetId
            ? { ...a, isFollowing: res.following, followersCount: a.followersCount + (res.following ? 1 : -1) }
            : a
        )
      );
    } catch {
      // ignore
    }
  };

  const board = rankMode === "mmr" ? ranking.mmrTop : rankMode === "wins" ? ranking.winTop : ranking.xpTop;
  const top3 = board.slice(0, 3);
  const rest = board.slice(3);

  return (
    <AppShell title="Сообщество">
      <div className="col" style={{ gap: 14 }}>
        <Social4 />
        {/* Tabs */}
        <div className="artist-tabs no-scrollbar">
          {(
            [
              { id: "feed", label: "Лента" },
              { id: "artists", label: "Артисты" },
              { id: "ranking", label: "Рейтинг" },
              { id: "collabs", label: "Коллабы" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={tab === t.id}
              onClick={() => setActiveTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* FEED */}
        {tab === "feed" && (
          <div className="col" style={{ gap: 9 }}>
            {feed.length === 0 ? (
              <div className="arena-empty">
                <img src="/art/medallion-submit.webp" width="134" height="134" alt="" />
                <div>Пока тихо</div>
                <p>Здесь появятся первые дуэли и победы.</p>
                <button type="button" className="arena-action" onClick={() => setActiveTab("artists")}>Найти артиста</button>
              </div>
            ) : (
              feed.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    if (item.matchId) navigate(`/match/${item.matchId}`);
                    else if (item.actorUserId) navigate(`/u/${item.actorUserId}`);
                  }}
                  className="cosmic-card-chamfer"
                  style={{ padding: "12px 14px", textAlign: "left", display: "flex", alignItems: "center", gap: 12 }}
                >
                  <span
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 12,
                      display: "grid",
                      placeItems: "center",
                      flexShrink: 0,
                      background: item.kind === "battle_win" ? "rgba(245,206,117,0.18)" : item.kind === "rank_up" ? "rgba(146,61,255,0.22)" : "rgba(106,223,255,0.18)",
                      color: item.kind === "battle_win" ? "var(--gold)" : item.kind === "rank_up" ? "var(--accent-a-bright)" : "var(--accent-b)",
                    }}
                  >
                    {item.kind === "battle_win" ? <IconTrophy size={18} /> : item.kind === "rank_up" ? <IconSpark size={18} /> : <IconFlame size={18} />}
                  </span>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 800 }}>{item.title}</div>
                    {item.subtitle && <div style={{ fontSize: 12, color: "var(--text-secondary)", marginTop: 2 }}>{item.subtitle}</div>}
                  </div>
                </button>
              ))
            )}
          </div>
        )}

        {/* ARTISTS & COLLABS */}
        {(tab === "artists" || tab === "collabs") && (
          <div className="col" style={{ gap: 12 }}>
            <div style={{ position: "relative" }}>
              <IconSearch size={16} style={{ position: "absolute", left: 14, top: "50%", transform: "translateY(-50%)", color: "var(--text-muted)" }} />
              <input
                className="input"
                placeholder="Поиск по нику или жанру..."
                value={q}
                onChange={(e) => setQ(e.target.value)}
                style={{ paddingLeft: 40 }}
              />
            </div>

            <div className="no-scrollbar" style={{ display: "flex", gap: 6, overflowX: "auto" }}>
              {GENRES.map((g) => (
                <button
                  key={g}
                  type="button"
                  className={`pill ${genre === g ? "pill--b" : ""}`}
                  style={{ height: 28, flexShrink: 0 }}
                  onClick={() => setGenre(g)}
                >
                  {g === "all" ? "Все жанры" : g}
                </button>
              ))}
            </div>

            {artists.length === 0 ? (
              <div className="cosmic-card-chamfer" style={{ padding: 24, textAlign: "center", color: "var(--text-secondary)", fontSize: 13 }}>
                Участников по выбранным фильтрам пока нет.
              </div>
            ) : (
              artists.map((a) => (
                <div key={a.id} className="cosmic-card-chamfer" style={{ padding: 14 }}>
                  <div className="row" style={{ gap: 12 }}>
                    <Link
                      to={`/u/${a.id}`}
                      className={a.equippedFrame && a.equippedFrame !== "default" ? `rank-frame rank-frame--${a.equippedFrame}` : ""}
                      style={{ width: 50, height: 50, borderRadius: "50%", flexShrink: 0 }}
                    >
                      <SafeAvatar src={a.avatarUrl} alt={a.displayName} size="100%" fontSize={18} />
                    </Link>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <Link to={`/u/${a.id}`} className="truncate" style={{ fontSize: 15, fontWeight: 900, display: "block" }}>
                        {a.displayName}
                      </Link>
                      <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                        <span style={{ color: a.division.color, fontWeight: 800 }}>{a.mmr} MMR</span> · {a.rank.current} · {a.followersCount} подп.
                      </div>
                      {a.genres.length > 0 && (
                        <div className="row" style={{ gap: 4, marginTop: 4, flexWrap: "wrap" }}>
                          {a.genres.slice(0, 3).map((g) => (
                            <span key={g} className="pill" style={{ height: 18, fontSize: 9.5, padding: "0 7px" }}>{g}</span>
                          ))}
                          {a.collabOpen && <span className="pill pill--ok" style={{ height: 18, fontSize: 9.5, padding: "0 7px" }}>Ищу коллаб</span>}
                        </div>
                      )}
                    </div>
                  </div>

                  {a.publicDemo && (
                    <button
                      type="button"
                      onClick={() => toggleDemo(a.publicDemo!.id, a.publicDemo!.previewUrl)}
                      className="liquid-glass"
                      style={{ width: "100%", marginTop: 10, padding: "8px 12px", borderRadius: 12, display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 }}
                    >
                      {playingTrackId === a.publicDemo.id ? <IconPause size={14} /> : <IconPlay size={14} />}
                      <span className="truncate">Демо: {a.publicDemo.title}</span>
                    </button>
                  )}

                  <div className="row" style={{ gap: 8, marginTop: 10 }}>
                    {user?.id !== a.id && (
                      <>
                        <button
                          type="button"
                          className={`btn-ghost ${a.isFollowing ? "" : "pill--b"}`}
                          style={{ flex: 1, minHeight: 36, fontSize: 12.5 }}
                          onClick={() => toggleFollow(a.id)}
                        >
                          {a.isFollowing ? "Вы подписаны" : "Подписаться"}
                        </button>
                        <button
                          type="button"
                          className="btn-violet"
                          style={{ flex: 1, minHeight: 36, fontSize: 12.5 }}
                          onClick={() => setChallengeTarget({ id: a.id, name: a.displayName })}
                        >
                          <IconSwords size={14} /> Вызвать
                        </button>
                      </>
                    )}
                    {user?.id === a.id && (
                      <Link to="/profile" className="btn-ghost" style={{ width: "100%", minHeight: 36, fontSize: 12.5 }}>
                        Это твой профиль
                      </Link>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        )}

        {/* RANKING WITH TOP-3 PODIUM */}
        {tab === "ranking" && (
          <div className="col" style={{ gap: 14 }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 6 }}>
              {(
                [
                  { id: "mmr", label: "MMR" },
                  { id: "wins", label: "Победы" },
                  { id: "xp", label: "Опыт XP" },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  className={`pill ${rankMode === m.id ? "pill--gold" : ""}`}
                  style={{ height: 34, justifyContent: "center" }}
                  onClick={() => setRankMode(m.id)}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {top3.length > 0 && (
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1.15fr 1fr", gap: 8, alignItems: "end", paddingTop: 10 }}>
                {[1, 0, 2].map((idx) => {
                  const p = top3[idx];
                  if (!p) return <div key={idx} />;
                  const place = idx + 1;
                  const val = rankMode === "mmr" ? `${p.mmr}` : rankMode === "wins" ? `${p.wins}` : `${p.xp}`;
                  const label = rankMode === "mmr" ? "MMR" : rankMode === "wins" ? "поб." : "XP";
                  const frame = place === 1 ? "gold" : place === 2 ? "silver" : "bronze";
                  return (
                    <Link
                      key={p.id}
                      to={`/u/${p.id}`}
                      className="cosmic-card-chamfer"
                      style={{
                        padding: place === 1 ? "16px 8px 14px" : "12px 6px",
                        textAlign: "center",
                        borderColor: place === 1 ? "rgba(245,206,117,0.5)" : "rgba(255,255,255,0.14)",
                      }}
                    >
                      {place === 1 && <IconCrown size={18} style={{ color: "var(--gold)", margin: "0 auto 4px" }} />}
                      <div className={`rank-frame rank-frame--${frame}`} style={{ width: place === 1 ? 62 : 48, height: place === 1 ? 62 : 48, margin: "0 auto 8px" }}>
                        <SafeAvatar src={p.avatarUrl} alt={p.displayName} size="100%" fontSize={18} />
                      </div>
                      <div className="truncate" style={{ fontSize: 12.5, fontWeight: 900 }}>{p.displayName}</div>
                      <div className="tabular" style={{ fontSize: 13, fontWeight: 800, color: place === 1 ? "var(--gold)" : "var(--accent-b)", marginTop: 2 }}>
                        {val} <span style={{ fontSize: 10, fontWeight: 600 }}>{label}</span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}

            <div className="col" style={{ gap: 6 }}>
              {rest.map((u, idx) => (
                <Link
                  key={u.id}
                  to={`/u/${u.id}`}
                  className="liquid-glass"
                  style={{ padding: "10px 14px", borderRadius: 16, display: "flex", alignItems: "center", gap: 12 }}
                >
                  <span className="tabular" style={{ width: 24, fontSize: 12.5, fontWeight: 800, color: "var(--text-secondary)" }}>
                    #{idx + 4}
                  </span>
                  <SafeAvatar src={u.avatarUrl} alt={u.displayName} size={36} fontSize={13} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="truncate" style={{ fontSize: 13.5, fontWeight: 800 }}>{u.displayName}</div>
                    <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>{u.rank.current}</div>
                  </div>
                  <span className="tabular" style={{ fontSize: 13.5, fontWeight: 900, color: "var(--accent-b)" }}>
                    {rankMode === "mmr" ? `${u.mmr} MMR` : rankMode === "wins" ? `${u.wins} поб.` : `${u.xp} XP`}
                  </span>
                </Link>
              ))}
            </div>
          </div>
        )}
      </div>

      <MatchmakingModal
        open={Boolean(challengeTarget)}
        onClose={() => setChallengeTarget(null)}
        initialMode="friend_battle"
        targetUserId={challengeTarget?.id ?? null}
        targetUserName={challengeTarget?.name ?? null}
      />
    </AppShell>
  );
}
