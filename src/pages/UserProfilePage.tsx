import { motion } from "motion/react";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import type { UserRole } from "../../shared/types";
import { AnimatedNumber } from "../components/AnimatedNumber";
import { AppShell } from "../components/AppShell";
import { IconCheck, IconEdit, IconFlag, IconShield, IconSpark, IconTrophy } from "../components/Icons";
import { SafeAvatar } from "../components/SafeAvatar";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { MOTION_EASE } from "../lib/motion";
import { triggerHaptic } from "../lib/telegram";
import { formatBishkek } from "../lib/time";

interface PublicProfileResponse {
  profile: {
    id: string;
    displayName: string;
    username: string | null;
    role: UserRole;
    avatarUrl: string | null;
    bio: string;
    genres: string[];
    roles: string[];
    collabOpen: boolean;
    xp: number;
    wins: number;
    rank: { current: string; next: string | null; progress: number; remaining: number };
    createdAt: string;
    isMe: boolean;
    contactHandle: string | null;
    collabStatus: string | null;
    incomingRequestId: string | null;
    submissionsCount: number;
  };
  achievements: Array<{ id: string; title: string; description: string; icon_key: string; earned_at: string }>;
  recentMatches: Array<{
    matchId: string;
    eventId: string;
    eventTitle: string;
    roundLabel: string;
    pairNumber: number;
    artistA: string;
    artistB: string;
    winnerSide: "A" | "B" | "TIE" | null;
    scoreA: number | null;
    scoreB: number | null;
    userSide: "A" | "B";
    won: boolean;
    publishedAt: string | null;
  }>;
}

const RANK_TIERS = ["Rookie", "Underground", "Rising", "Pro", "Elite", "Legend"];
const ROLE_LABELS: Record<UserRole, string> = {
  listener: "Слушатель",
  artist: "Артист",
  judge: "Жюри",
  host: "Ведущий",
  admin: "Админ",
};

export function UserProfilePage() {
  const { userId = "" } = useParams();
  const { user: viewer, setAmbientMode } = useApp();
  const [data, setData] = useState<PublicProfileResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notFound, setNotFound] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    setAmbientMode("neutral");
  }, [setAmbientMode]);

  const load = useCallback(async () => {
    if (!userId) return;
    setLoading(true);
    setNotFound(false);
    try {
      const res = await apiFetch<PublicProfileResponse>(`/api/users/${encodeURIComponent(userId)}`);
      setData(res);
    } catch {
      setNotFound(true);
    } finally {
      setLoading(false);
    }
  }, [userId]);

  useEffect(() => {
    void load();
  }, [load]);

  const sendCollab = async () => {
    if (!data) return;
    try {
      await apiFetch("/api/network/request", {
        method: "POST",
        body: JSON.stringify({ toUserId: data.profile.id, message: "Хочу предложить коллаб" }),
      });
      triggerHaptic("success");
      setMsg("Запрос на коллаб отправлен. Контакт раскроется после взаимного согласия.");
      await load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Не удалось отправить запрос");
    }
  };

  const respondCollab = async (accept: boolean) => {
    const reqId = data?.profile.incomingRequestId;
    if (!reqId) return;
    try {
      await apiFetch(`/api/network/request/${reqId}/respond`, {
        method: "POST",
        body: JSON.stringify({ accept }),
      });
      triggerHaptic("success");
      setMsg(accept ? "Запрос принят! Контакты теперь открыты." : "Запрос отклонён.");
      await load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Ошибка ответа");
    }
  };

  const sendReport = async () => {
    if (!data) return;
    try {
      await apiFetch("/api/network/report", {
        method: "POST",
        body: JSON.stringify({ targetUserId: data.profile.id, kind: "report", reason: "Жалоба из профиля пользователя" }),
      });
      triggerHaptic("light");
      setMsg("Жалоба отправлена модераторам.");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Ошибка отправки жалобы");
    }
  };

  if (loading) {
    return (
      <AppShell title="Профиль участника" showBack>
        <div className="liquid-glass" style={{ borderRadius: 28, height: 320, opacity: 0.55 }} />
      </AppShell>
    );
  }

  if (notFound || !data) {
    return (
      <AppShell title="Профиль участника" showBack>
        <div className="liquid-glass liquid-glass--chrome" style={{ borderRadius: 26, padding: 28, textAlign: "center" }}>
          <h2 style={{ margin: "0 0 8px", fontSize: 20, fontWeight: 800 }}>Профиль не найден</h2>
          <p style={{ margin: "0 0 16px", fontSize: 13.5, color: "var(--text-secondary)" }}>
            Пользователь мог быть удалён или ссылка неверна.
          </p>
          <Link to="/ranking" className="btn-milky">Открыть рейтинг</Link>
        </div>
      </AppShell>
    );
  }

  const p = data.profile;
  const tierIndex = Math.max(0, RANK_TIERS.indexOf(p.rank.current));
  const frameClass = tierIndex >= 5 ? "rank-frame--gold" : tierIndex >= 3 ? "rank-frame--silver" : "";
  const viewerIsAdmin = Boolean(viewer && (viewer.role === "admin" || viewer.role === "host"));

  return (
    <AppShell title={p.displayName} showBack>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        {msg && (
          <div className="pill pill--ok" style={{ height: "auto", padding: "10px 14px", borderRadius: 14 }}>
            {msg}
          </div>
        )}

        {/* Hero Profile Card */}
        <motion.section
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: MOTION_EASE }}
          className="liquid-glass liquid-glass--a"
          style={{ borderRadius: 28, overflow: "hidden" }}
        >
          <div style={{ height: 124, position: "relative" }}>
            <img src="/art/profile-banner.webp" alt="" aria-hidden="true" style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            <div style={{ position: "absolute", inset: 0, background: "linear-gradient(180deg, rgba(4,3,8,0.16) 0%, rgba(12,9,22,0.92) 100%)" }} />
            <span className="pill pill--chrome" style={{ position: "absolute", top: 12, right: 12, height: 24, fontSize: 10.5 }}>
              Ур. {tierIndex + 1} · {p.rank.current}
            </span>
          </div>

          <div style={{ padding: "0 18px 18px", marginTop: -38, position: "relative", zIndex: 2 }}>
            <div className="row-between" style={{ alignItems: "flex-end" }}>
              <div className={`rank-frame ${frameClass}`} style={{ width: 78, height: 78 }}>
                <SafeAvatar src={p.avatarUrl} alt={p.displayName} size="100%" fontSize={28} background="#0B0814" />
              </div>
              <div className="row" style={{ gap: 6 }}>
                <span className={`pill ${p.role === "admin" ? "pill--gold" : p.role === "host" ? "pill--warn" : p.role === "judge" ? "pill--a" : "pill--chrome"}`}>
                  {ROLE_LABELS[p.role]}
                </span>
                {p.collabOpen && <span className="pill pill--b">Коллаб</span>}
              </div>
            </div>

            <div style={{ marginTop: 12 }}>
              <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, letterSpacing: "-0.03em" }}>{p.displayName}</h1>
              {p.username && (
                <div style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 2 }}>@{p.username}</div>
              )}
              {p.bio && (
                <p style={{ margin: "8px 0 0", fontSize: 13.5, color: "var(--text-secondary)", lineHeight: 1.45 }}>{p.bio}</p>
              )}
            </div>

            {(p.genres.length > 0 || p.roles.length > 0) && (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
                {p.genres.map((g) => (
                  <span key={`g-${g}`} className="pill pill--a" style={{ height: 22, fontSize: 10.5 }}>{g}</span>
                ))}
                {p.roles.map((r) => (
                  <span key={`r-${r}`} className="pill" style={{ height: 22, fontSize: 10.5 }}>{r}</span>
                ))}
              </div>
            )}

            {/* Animated XP Bar */}
            <div style={{ marginTop: 14 }}>
              <div className="row-between" style={{ fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>
                <AnimatedNumber value={p.xp} suffix=" XP" />
                <span className="tabular">{p.rank.next ? `До ${p.rank.next}: ${p.rank.remaining} XP` : "Макс. ранг"}</span>
              </div>
              <div style={{ height: 7, borderRadius: 99, background: "rgba(255,255,255,0.1)", overflow: "hidden" }}>
                <motion.span
                  initial={{ width: 0 }}
                  animate={{ width: `${Math.max(4, Math.round(p.rank.progress * 100))}%` }}
                  transition={{ duration: 0.72, ease: MOTION_EASE }}
                  style={{ display: "block", height: "100%", borderRadius: 99, background: "linear-gradient(90deg, #923DFF, #6ADFFF)" }}
                />
              </div>
            </div>

            {/* 3-stat strip */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 8, marginTop: 14 }}>
              <div style={{ borderRadius: 16, padding: "10px 8px", background: "rgba(255,255,255,0.045)", border: "1px solid rgba(255,255,255,0.08)", textAlign: "center" }}>
                <div style={{ fontSize: 20, fontWeight: 800 }}><AnimatedNumber value={p.wins} /></div>
                <div style={{ fontSize: 10.5, color: "var(--text-secondary)", fontWeight: 600 }}>Победы</div>
              </div>
              <div style={{ borderRadius: 16, padding: "10px 8px", background: "rgba(255,255,255,0.045)", border: "1px solid rgba(255,255,255,0.08)", textAlign: "center" }}>
                <div style={{ fontSize: 20, fontWeight: 800, color: "#D4B3FF" }}><AnimatedNumber value={p.xp} /></div>
                <div style={{ fontSize: 10.5, color: "var(--text-secondary)", fontWeight: 600 }}>Опыт XP</div>
              </div>
              <div style={{ borderRadius: 16, padding: "10px 8px", background: "rgba(255,255,255,0.045)", border: "1px solid rgba(255,255,255,0.08)", textAlign: "center" }}>
                <div style={{ fontSize: 20, fontWeight: 800, color: "var(--accent-b)" }}><AnimatedNumber value={p.submissionsCount} /></div>
                <div style={{ fontSize: 10.5, color: "var(--text-secondary)", fontWeight: 600 }}>Заявок</div>
              </div>
            </div>

            {/* Contact / Actions */}
            <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 14 }}>
              {p.contactHandle && (
                <div className="pill pill--ok" style={{ height: 34, padding: "0 14px", fontSize: 12.5, justifyContent: "center" }}>
                  <IconCheck size={14} />
                  Контакт: {p.contactHandle}
                </div>
              )}

              {p.isMe ? (
                <Link to="/profile" className="btn-milky" style={{ width: "100%" }}>
                  <IconEdit size={15} />
                  Редактировать профиль
                </Link>
              ) : p.incomingRequestId ? (
                <div className="row" style={{ gap: 8 }}>
                  <button type="button" className="btn-milky" style={{ flex: 1 }} onClick={() => void respondCollab(true)}>
                    Принять коллаб
                  </button>
                  <button type="button" className="btn-ghost" onClick={() => void respondCollab(false)}>
                    Отказ
                  </button>
                </div>
              ) : viewer ? (
                <div className="row" style={{ gap: 8 }}>
                  <button
                    type="button"
                    className={p.collabStatus === "pending" ? "btn-ghost" : "btn-milky"}
                    style={{ flex: 1 }}
                    disabled={p.collabStatus === "pending" || p.collabStatus === "accepted"}
                    onClick={() => void sendCollab()}
                  >
                    <IconSpark size={15} />
                    {p.collabStatus === "accepted"
                      ? "Коллаб активен"
                      : p.collabStatus === "pending"
                        ? "Запрос отправлен"
                        : "Запросить коллаб"}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    aria-label="Пожаловаться"
                    style={{ minWidth: 44, padding: "0 12px", color: "var(--text-muted)" }}
                    onClick={() => void sendReport()}
                  >
                    <IconFlag size={15} />
                  </button>
                </div>
              ) : null}

              {viewerIsAdmin && (
                <Link
                  to={`/admin?tab=users&q=${encodeURIComponent(p.username || p.displayName)}`}
                  className="btn-ghost"
                  style={{ width: "100%", minHeight: 38, fontSize: 12.5 }}
                >
                  <IconShield size={14} />
                  Управление в Админке
                </Link>
              )}
            </div>
          </div>
        </motion.section>

        {/* Achievements */}
        <section className="liquid-glass" style={{ borderRadius: 24, padding: 16 }}>
          <div className="section-head" style={{ marginBottom: 10 }}>
            <h2 style={{ margin: 0, fontSize: 16, fontWeight: 800 }}>Достижения</h2>
            <span className="pill tabular" style={{ height: 22, fontSize: 10.5 }}>{data.achievements.length}</span>
          </div>
          {data.achievements.length === 0 ? (
            <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>Пока нет открытых достижений.</div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: data.achievements.length === 1 ? "1fr" : "1fr 1fr", gap: 8 }}>
              {data.achievements.map((a) => (
                <div
                  key={a.id}
                  style={{
                    borderRadius: 16,
                    padding: 12,
                    background: "linear-gradient(145deg, rgba(146,61,255,0.14), rgba(106,223,255,0.08))",
                    border: "1px solid rgba(255,255,255,0.14)",
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                  }}
                >
                  <IconTrophy size={18} style={{ color: "var(--gold)", flexShrink: 0 }} />
                  <div style={{ minWidth: 0 }}>
                    <div className="truncate" style={{ fontSize: 13, fontWeight: 800 }}>{a.title}</div>
                    <div style={{ fontSize: 11, color: "var(--text-secondary)" }}>{a.description}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Revealed Battles History */}
        <section className="liquid-glass" style={{ borderRadius: 24, padding: 16 }}>
          <h2 style={{ margin: "0 0 10px", fontSize: 16, fontWeight: 800 }}>Открытые баттлы</h2>
          {data.recentMatches.length === 0 ? (
            <div style={{ fontSize: 13, color: "var(--text-secondary)" }}>
              Здесь появляются только уже раскрытые дуэли участника.
            </div>
          ) : (
            data.recentMatches.map((m, idx) => (
              <div key={m.matchId}>
                {idx > 0 && <div className="editorial-divider" />}
                <Link to={`/match/${m.matchId}`} className="editorial-row" style={{ padding: "10px 4px" }}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 11, color: "var(--text-muted)", fontWeight: 700 }}>
                      {m.eventTitle} · {m.roundLabel}
                    </div>
                    <div className="truncate" style={{ fontSize: 13.5, fontWeight: 800, marginTop: 2 }}>
                      {m.artistA} <span style={{ color: "var(--text-muted)" }}>vs</span> {m.artistB}
                    </div>
                  </div>
                  <div style={{ textAlign: "right", flexShrink: 0 }}>
                    {m.scoreA !== null && m.scoreB !== null && (
                      <div className="tabular" style={{ fontSize: 13.5, fontWeight: 800 }}>
                        {m.scoreA} : {m.scoreB}
                      </div>
                    )}
                    <span
                      className={`pill ${m.winnerSide === "TIE" ? "pill--chrome" : m.won ? "pill--ok" : "pill--a"}`}
                      style={{ height: 20, fontSize: 9.5, marginTop: 2 }}
                    >
                      {m.winnerSide === "TIE" ? "Ничья" : m.won ? "Победа" : "Участие"}
                    </span>
                  </div>
                </Link>
              </div>
            ))
          )}
        </section>

        <div style={{ fontSize: 11.5, color: "var(--text-muted)", textAlign: "center" }}>
          На арене с {formatBishkek(p.createdAt)}
        </div>
      </div>
    </AppShell>
  );
}
