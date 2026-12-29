import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { AppShell } from "../components/AppShell";
import { IconBroadcast, IconSpark, IconStar } from "../components/Icons";
import { apiFetch } from "../lib/api";
import { useApp } from "../lib/appContext";
import { formatBishkek } from "../lib/time";

interface ProfileData {
  achievements: Array<{ id: string; title: string; description: string; seen_in_profile: number; earned_at: string }>;
  xpLedger: Array<{ id: string; delta: number; reason: string; created_at: string }>;
  favorites: Array<{ id: string; artistName: string; genre: string; trackTitle: string; coverUrl: string | null }>;
  voteHistory: Array<{ match_id: string; side: string; round_label: string; status: string; winner_side: string | null; created_at: string }>;
}

export function ProfilePage() {
  const { user, devImpersonation, switchDevRole, reducedMotion, toggleReducedMotion, refreshMe } = useApp();
  const [data, setData] = useState<ProfileData | null>(null);
  const [devRoles, setDevRoles] = useState<Array<{ id: string; displayName: string; role: string }>>([]);
  const [unseenIds, setUnseenIds] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    if (devImpersonation) {
      const dr = await apiFetch<{ roles: typeof devRoles }>("/api/dev/roles").catch(() => ({ roles: [] }));
      setDevRoles(dr.roles);
    }
    if (!user) return;
    const p = await apiFetch<ProfileData>("/api/profile").catch(() => null);
    if (p) {
      setData(p);
      const fresh = new Set(p.achievements.filter((a) => a.seen_in_profile === 0).map((a) => a.id));
      if (fresh.size > 0) {
        setUnseenIds(fresh);
        // Mark seen immediately so metallic sheen plays only once
        void apiFetch("/api/profile/achievements/mark-seen", { method: "POST" }).catch(() => {});
      }
    }
  }, [user, devImpersonation]);

  useEffect(() => {
    void load();
  }, [load]);

  const updateSetting = async (patch: Record<string, boolean>) => {
    await apiFetch("/api/profile/settings", { method: "POST", body: JSON.stringify(patch) }).catch(() => {});
    await refreshMe();
  };

  return (
    <AppShell title="Профиль">
      <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        {/* Dev-only role switcher (hidden in production) */}
        {devImpersonation && devRoles.length > 0 && (
          <div className="glass-panel" style={{ borderRadius: 20, padding: 14, borderColor: "rgba(255,176,32,0.45)" }}>
            <div style={{ fontSize: 11.5, fontWeight: 800, color: "#FFD078", letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 8 }}>
              DEV · Переключение тестовых ролей
            </div>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
              {devRoles.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => void switchDevRole(r.id)}
                  className={user?.id === r.id ? "btn-violet" : "btn-ghost"}
                  style={{ minHeight: 38, fontSize: 12, padding: "0 10px" }}
                >
                  {r.displayName}
                </button>
              ))}
            </div>
          </div>
        )}

        {!user ? (
          <div className="glass-panel" style={{ borderRadius: 24, padding: 24, textAlign: "center" }}>
            <h2 style={{ margin: "0 0 8px", fontSize: 22 }}>Вход через Telegram</h2>
            <p style={{ margin: 0, color: "var(--text-secondary)", fontSize: 14 }}>
              Откройте CXRNER ARENA внутри Telegram Mini App для автоматической авторизации.
            </p>
          </div>
        ) : (
          <>
            {/* Profile Summary & Rank */}
            <div className="glass-panel glass-panel-a" style={{ borderRadius: 24, padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
              <div className="row-between">
                <div>
                  <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>{user.displayName}</h2>
                  <div style={{ fontSize: 12.5, color: "var(--text-secondary)", marginTop: 2 }}>
                    Роль: {user.role} · {user.rank.current}
                  </div>
                </div>
                <span className="pill pill--b tabular">{user.coins} CX</span>
              </div>

              <div>
                <div className="row-between" style={{ fontSize: 12, color: "var(--text-secondary)", marginBottom: 6 }}>
                  <span className="tabular">{user.xp} XP</span>
                  <span className="tabular">
                    {user.rank.next ? `До ${user.rank.next}: ${user.rank.remaining} XP` : "Максимальный ранг"}
                  </span>
                </div>
                <div style={{ height: 6, borderRadius: 99, background: "rgba(248,247,252,0.12)", overflow: "hidden" }}>
                  <span
                    style={{
                      display: "block",
                      height: "100%",
                      width: `${Math.round(user.rank.progress * 100)}%`,
                      background: "linear-gradient(90deg, #923DFF, #6ADFFF)",
                    }}
                  />
                </div>
              </div>

              {(user.role === "host" || user.role === "admin") && (
                <Link to="/host" className="btn-milky">
                  <IconBroadcast size={16} />
                  Открыть пульт ведущего
                </Link>
              )}
              {user.role === "judge" && (
                <Link to="/judge" className="btn-violet">
                  <IconStar size={16} />
                  Открыть панель жюри
                </Link>
              )}
            </div>

            {/* Achievements (one-time metallic sheen when unseen) */}
            {data && data.achievements.length > 0 && (
              <section className="glass-panel" style={{ borderRadius: 20, padding: 14, display: "flex", flexDirection: "column", gap: 8 }}>
                <div style={{ fontSize: 14, fontWeight: 800 }}>Значки</div>
                {data.achievements.map((a) => (
                  <div
                    key={a.id}
                    className={unseenIds.has(a.id) ? "badge-sheen-once" : ""}
                    style={{
                      borderRadius: 14,
                      padding: "10px 12px",
                      background: "rgba(248,247,252,0.06)",
                      border: "1px solid rgba(248,247,252,0.16)",
                      display: "flex",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <IconSpark size={18} style={{ color: "var(--accent-b)" }} />
                    <div>
                      <div style={{ fontSize: 13.5, fontWeight: 700 }}>{a.title}</div>
                      <div style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>{a.description}</div>
                    </div>
                  </div>
                ))}
              </section>
            )}

            {/* Settings */}
            <section className="glass-panel" style={{ borderRadius: 20, padding: 14, display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ fontSize: 14, fontWeight: 800 }}>Настройки</div>
              <label className="row-between" style={{ fontSize: 13.5 }}>
                <span>Меньше эффектов</span>
                <input type="checkbox" checked={reducedMotion} onChange={toggleReducedMotion} />
              </label>
              <label className="row-between" style={{ fontSize: 13.5 }}>
                <span>Уведомления о заявках</span>
                <input type="checkbox" checked={user.notifySubmission} onChange={(e) => void updateSetting({ notifySubmission: e.target.checked })} />
              </label>
              <label className="row-between" style={{ fontSize: 13.5 }}>
                <span>Начало моей пары</span>
                <input type="checkbox" checked={user.notifyMatchStart} onChange={(e) => void updateSetting({ notifyMatchStart: e.target.checked })} />
              </label>
              <label className="row-between" style={{ fontSize: 13.5 }}>
                <span>Итоги моих дуэлей</span>
                <input type="checkbox" checked={user.notifyMatchResult} onChange={(e) => void updateSetting({ notifyMatchResult: e.target.checked })} />
              </label>
            </section>

            {/* Favorites */}
            {data && data.favorites.length > 0 && (
              <section className="glass-panel" style={{ borderRadius: 20, padding: 14 }}>
                <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 8 }}>Избранные артисты</div>
                {data.favorites.map((f) => (
                  <div key={f.id} className="row-between" style={{ fontSize: 13, padding: "4px 0" }}>
                    <span>{f.artistName}</span>
                    <span style={{ color: "var(--text-secondary)" }}>{f.genre}</span>
                  </div>
                ))}
              </section>
            )}

            {/* XP breakdown */}
            {data && data.xpLedger.length > 0 && (
              <section className="glass-panel" style={{ borderRadius: 20, padding: 14 }}>
                <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 8 }}>История XP</div>
                {data.xpLedger.map((x) => (
                  <div key={x.id} className="row-between" style={{ fontSize: 12.5, padding: "4px 0" }}>
                    <span className="truncate">{x.reason}</span>
                    <span className="tabular" style={{ color: "var(--ok)", fontWeight: 700 }}>+{x.delta} XP</span>
                  </div>
                ))}
              </section>
            )}

            {/* Vote history */}
            {data && data.voteHistory.length > 0 && (
              <section className="glass-panel" style={{ borderRadius: 20, padding: 14 }}>
                <div style={{ fontSize: 14, fontWeight: 800, marginBottom: 8 }}>Мои голоса</div>
                {data.voteHistory.map((v, i) => (
                  <div key={`${v.match_id}-${i}`} className="row-between" style={{ fontSize: 12.5, padding: "4px 0" }}>
                    <span>{v.round_label} · Выбор {v.side}</span>
                    <span style={{ color: "var(--text-muted)" }}>{formatBishkek(v.created_at)}</span>
                  </div>
                ))}
              </section>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
