import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { AppShell } from "../components/AppShell";
import { IconPause, IconPlay, IconSwords, IconTrophy } from "../components/Icons";
import { MatchmakingModal } from "../components/MatchmakingModal";
import { SafeAvatar } from "../components/SafeAvatar";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { triggerHaptic } from "../lib/telegram";

interface PublicUserResp {
  user: {
    id: string;
    displayName: string;
    username: string | null;
    role: string;
    avatarUrl: string | null;
    bio: string;
    genres: string[];
    roles: string[];
    collabOpen: boolean;
    wins: number;
    xp: number;
    rank: { current: string };
  };
  history: Array<{
    matchId: string;
    eventTitle: string;
    roundLabel: string;
    won: boolean;
    opponentName: string;
  }>;
}

interface PublicExtras {
  followersCount: number;
  followingCount: number;
  isFollowing: boolean;
  mmr: number;
  peakMmr: number;
  division: { current: string; color: string };
  losses: number;
  draws: number;
  winStreak: number;
  bestStreak: number;
  equippedFrame: string;
  equippedBanner: string;
  equippedTitle: string;
  publicDemos: Array<{
    coverUrl: string | null;
    id: string;
    title: string;
    genre: string;
    durationSec: number;
    previewUrl: string;
    winsCount: number;
    battlesCount: number;
  }>;
}

const BANNER_IMAGES: Record<string, string> = {
  nebula: "/art/profile-banner.webp",
  obsidian_throne: "/art/hero-king.webp",
  quantum_grid: "/art/hero-challenge.webp",
};

export function UserProfilePage() {
  const { userId = "" } = useParams();
  const { user: me } = useApp();

  const [data, setData] = useState<PublicUserResp | null>(null);
  const [extras, setExtras] = useState<PublicExtras | null>(null);
  const [challengeOpen, setChallengeOpen] = useState(false);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const load = useCallback(async () => {
    const [uRes, eRes] = await Promise.allSettled([
      apiFetch<PublicUserResp>(`/api/users/${encodeURIComponent(userId)}`),
      apiFetch<PublicExtras>(`/api/users/${encodeURIComponent(userId)}/public-extras`),
    ]);
    if (uRes.status === "fulfilled") setData(uRes.value);
    if (eRes.status === "fulfilled") setExtras(eRes.value);
  }, [userId]);

  useEffect(() => {
    void load();
    return () => {
      audioRef.current?.pause();
    };
  }, [load]);

  const toggleFollow = async () => {
    if (!me || !extras) return;
    triggerHaptic("light");
    const res = await apiFetch<{ ok: true; following: boolean }>(`/api/follow/${userId}`, { method: "POST" });
    setExtras({
      ...extras,
      isFollowing: res.following,
      followersCount: extras.followersCount + (res.following ? 1 : -1),
    });
  };

  const togglePlay = (id: string, url: string) => {
    if (playingId === id) {
      audioRef.current?.pause();
      setPlayingId(null);
      return;
    }
    if (!audioRef.current) audioRef.current = new Audio();
    audioRef.current.src = url;
    audioRef.current.onended = () => setPlayingId(null);
    void audioRef.current.play().catch(() => {});
    setPlayingId(id);
  };

  if (!data) {
    return (
      <AppShell title="Профиль" showBack>
        <div className="skeleton-shimmer" style={{ height: 220, borderRadius: 24 }} />
      </AppShell>
    );
  }

  const u = data.user;
  const bannerImg = BANNER_IMAGES[extras?.equippedBanner || "nebula"] || "/art/profile-banner.webp";
  const frameClass = extras?.equippedFrame && extras.equippedFrame !== "default" ? `rank-frame rank-frame--${extras.equippedFrame}` : "";

  return (
    <AppShell title={u.displayName} showBack>
      <div className="col" style={{ gap: 14 }}>
        {/* Custom Banner & Avatar Hero */}
        <section className="cosmic-card-chamfer" style={{ overflow: "hidden" }}>
          <div style={{ position: "relative", height: 118 }}>
            <img src={bannerImg} alt="" style={{ width: "100%", height: "100%", objectFit: "cover", opacity: 0.72 }} />
            <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(6,4,14,0.12) 0%, rgba(12,9,24,0.96) 100%)" }} />
          </div>
          <div style={{ padding: "0 16px 18px", marginTop: -38, position: "relative", zIndex: 2 }}>
            <div className="row-between" style={{ alignItems: "flex-end" }}>
              <div className={frameClass} style={{ width: 82, height: 82, borderRadius: "50%" }}>
                <SafeAvatar src={u.avatarUrl} alt={u.displayName} size="100%" fontSize={28} />
              </div>
              {me && me.id !== u.id && (
                <div className="row" style={{ gap: 8 }}>
                  <button type="button" className="btn-ghost" style={{ minHeight: 38, padding: "0 14px", fontSize: 12.5 }} onClick={toggleFollow}>
                    {extras?.isFollowing ? "Вы подписаны" : "Подписаться"}
                  </button>
                  <button type="button" className="cosmic-btn-radar" style={{ minHeight: 38, padding: "0 14px", fontSize: 12.5 }} onClick={() => setChallengeOpen(true)}>
                    <IconSwords size={14} /> Вызвать
                  </button>
                </div>
              )}
            </div>

            <div style={{ fontSize: 22, fontWeight: 900, marginTop: 10 }}>{u.displayName}</div>
            <div style={{ fontSize: 12, color: "var(--gold)", fontWeight: 800 }}>
              {extras?.equippedTitle || "Игрок арены"} {u.username ? `· @${u.username}` : ""}
            </div>
            {u.bio && <p style={{ fontSize: 13, color: "var(--text-secondary)", margin: "8px 0 0" }}>{u.bio}</p>}

            <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 6, marginTop: 14 }}>
              <div className="liquid-glass" style={{ padding: "8px 6px", borderRadius: 12, textAlign: "center" }}>
                <div className="tabular" style={{ fontSize: 15, fontWeight: 900, color: extras?.division.color }}>{extras?.mmr ?? 1000}</div>
                <div style={{ fontSize: 10, color: "var(--text-secondary)" }}>MMR</div>
              </div>
              <div className="liquid-glass" style={{ padding: "8px 6px", borderRadius: 12, textAlign: "center" }}>
                <div className="tabular" style={{ fontSize: 15, fontWeight: 900 }}>{u.wins}</div>
                <div style={{ fontSize: 10, color: "var(--text-secondary)" }}>Победы</div>
              </div>
              <div className="liquid-glass" style={{ padding: "8px 6px", borderRadius: 12, textAlign: "center" }}>
                <div className="tabular" style={{ fontSize: 15, fontWeight: 900 }}>{extras?.followersCount ?? 0}</div>
                <div style={{ fontSize: 10, color: "var(--text-secondary)" }}>Подписч.</div>
              </div>
              <div className="liquid-glass" style={{ padding: "8px 6px", borderRadius: 12, textAlign: "center" }}>
                <div className="tabular" style={{ fontSize: 15, fontWeight: 900 }}>{extras?.winStreak ?? 0}</div>
                <div style={{ fontSize: 10, color: "var(--text-secondary)" }}>Серия</div>
              </div>
            </div>
          </div>
        </section>

        {/* Public Demos */}
        {extras && extras.publicDemos.length > 0 && (
          <section className="col" style={{ gap: 8 }}>
            <h2 className="section-title">Публичные демо</h2>
            {extras.publicDemos.map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => togglePlay(d.id, d.previewUrl)}
                className="cosmic-card-chamfer"
                style={{ padding: "12px 14px", display: "flex", alignItems: "center", gap: 12, textAlign: "left" }}
              >
                {d.coverUrl && <SafeAvatar src={d.coverUrl} size={44} radius={9} alt={d.title} />}
                <div style={{ width: 38, height: 38, borderRadius: 99, background: "rgba(106,223,255,0.2)", display: "grid", placeItems: "center", flexShrink: 0 }}>
                  {playingId === d.id ? <IconPause size={15} /> : <IconPlay size={15} />}
                </div>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div className="truncate" style={{ fontSize: 14, fontWeight: 800 }}>{d.title}</div>
                  <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>{d.genre} · {d.winsCount} поб. / {d.battlesCount} дуэлей</div>
                </div>
              </button>
            ))}
          </section>
        )}

        {/* Revealed History */}
        <section className="col" style={{ gap: 8 }}>
          <h2 className="section-title">История баттлов</h2>
          {data.history.length === 0 ? (
            <div className="liquid-glass" style={{ padding: 16, borderRadius: 18, fontSize: 13, color: "var(--text-secondary)", textAlign: "center" }}>
              Завершённых баттлов пока нет.
            </div>
          ) : (
            data.history.map((h) => (
              <Link key={h.matchId} to={`/match/${h.matchId}`} className="liquid-glass" style={{ padding: "12px 14px", borderRadius: 16, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                <div style={{ minWidth: 0 }}>
                  <div className="truncate" style={{ fontSize: 13.5, fontWeight: 800 }}>vs {h.opponentName}</div>
                  <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>{h.eventTitle} · {h.roundLabel}</div>
                </div>
                <span className={`pill ${h.won ? "pill--gold" : ""}`}>
                  {h.won && <IconTrophy size={11} />}
                  {h.won ? "Победа" : "Матч"}
                </span>
              </Link>
            ))
          )}
        </section>
      </div>

      <MatchmakingModal
        open={challengeOpen}
        onClose={() => setChallengeOpen(false)}
        initialMode="friend_battle"
        targetUserId={u.id}
        targetUserName={u.displayName}
      />
    </AppShell>
  );
}
